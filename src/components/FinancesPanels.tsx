// Finances › Cash-flow, Patrimoine, Revenus & projections. Tout se calcule sur la machine (src/lib/finances.ts).
import { useRef, useState } from 'react'
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { Trash2 } from 'lucide-react'
import type { Account, Finances, IncomeEntry, Position } from '../types'
import { useDb } from '../lib/store'
import { addDays, fmtFull, fmtShort, todayStr } from '../lib/dates'
import { fmt, uid } from '../lib/calc'
import { decodeText } from '../lib/csv'
import {
  ALL_CATEGORIES, DEFAULT_RULES, LEVERS, accountValue, applyRules, cashFlow, futureValue, holdingsValue, isInvest, lastMonths, leaks, leverStats, parsePositions, payFirstDone, positionsOf, rulesOf, setPayFirst, wardrobeSpend, wealth,
} from '../lib/finances'
import { Alert, Bar, Btn, Card, Empty, Field, NumField, inputCls } from './ui'

const eur = (n: number) => `${fmt(n, 2)} €`
function useFinances() {
  const { db, update } = useDb()
  const set = (patch: (f: Finances) => Partial<Finances>) => update((d) => ({ ...d, finances: { ...d.finances, ...patch(d.finances) } }))
  return { db, update, f: db.finances, set, today: todayStr() }
}
const Del = ({ label, onClick }: { label: string; onClick: () => void }) => (
  <button aria-label={label} className="rounded-lg p-1.5 hover:text-rose-600" onClick={onClick}><Trash2 size={14} /></button>
)

// ---------- Cash-flow ----------
export function CashFlowView() {
  const { db, update, f, set, today } = useFinances()
  const [motif, setMotif] = useState('')
  const [category, setCategory] = useState('Alimentation')
  const months = lastMonths(today, 6).map((m) => cashFlow(f, m))
  const l = leaks(f, today)
  const robe = wardrobeSpend(db, today.slice(0, 7))
  const done = payFirstDone(f, today)
  const rows: [string, (c: (typeof months)[number]) => string][] = [
    ['Revenus actifs', (c) => eur(c.actif)], ['Revenus annexes et revente', (c) => eur(c.annexe)], ['Dépenses fixes', (c) => eur(c.fixe)],
    ['Dépenses variables', (c) => eur(c.variable)], ['Cash-flow net', (c) => eur(c.net)], ['Taux d’épargne', (c) => (c.taux === null ? '—' : `${c.taux} %`)], ['Mis de côté', (c) => eur(c.epargne)],
  ]
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-2">
      <div className="min-w-0 lg:col-span-2">
        <Card title="Cash-flow mois par mois">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[34rem] text-sm">
              <thead className="muted text-xs"><tr><th />{months.map((c) => <th key={c.month} className="text-right font-medium">{c.month.slice(5)}/{c.month.slice(2, 4)}</th>)}</tr></thead>
              <tbody>
                {rows.map(([label, value]) => (
                  <tr key={label} className="border-t border-[color:var(--border-soft)]">
                    <th className="py-1.5 text-left font-medium">{label}</th>
                    {months.map((c) => <td key={c.month} className="text-right tabular-nums">{c.operations ? value(c) : '—'}</td>)}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="muted mt-2 text-xs">Taux d’épargne = cash-flow net / revenus. Les virements entre tes comptes sont exclus, un remboursement diminue sa catégorie.</p>
        </Card>
      </div>

      <Card title="Se payer en premier">
        <Field label="Montant à mettre de côté chaque mois (€)"><NumField value={f.payFirst?.amount ?? undefined} onCommit={(v) => set((x) => ({ payFirst: { done: x.payFirst?.done ?? {}, amount: v && v > 0 ? v : null } }))} /></Field>
        {f.payFirst?.amount ? (
          <label className="mt-3 flex items-center gap-2 text-sm font-semibold">
            <input type="checkbox" className="h-4 w-4 accent-emerald-600" checked={done} onChange={(e) => { const on = e.target.checked; update((d) => setPayFirst(d, today, on)) }} />
            {done ? 'Fait ce mois-ci' : 'À faire ce mois-ci'}
          </label>
        ) : <p className="muted mt-2 text-sm">Indique un montant : une quête apparaîtra le 1er de chaque mois.</p>}
      </Card>

      <Card title="Enveloppe garde-robe">
        <div className="flex flex-wrap items-baseline gap-2"><span className="font-editorial text-4xl">{eur(robe.depense)}</span><span className="muted text-sm">ce mois{robe.enveloppe ? ` sur ${eur(robe.enveloppe)}` : ''}</span></div>
        {robe.enveloppe ? <div className="mt-2"><Bar value={robe.depense} max={robe.enveloppe} tone={robe.depense > robe.enveloppe ? 'red' : 'green'} /></div> : null}
        <div className="mt-3"><Field label="Enveloppe mensuelle (€), par exemple 100 à 200"><NumField value={robe.enveloppe ?? undefined} onCommit={(v) => update((d) => ({ ...d, wardrobe: { ...d.wardrobe, settings: { ...d.wardrobe.settings, budgetMensuelEur: v && v > 0 ? v : null } } }))} /></Field></div>
        <p className="muted mt-2 text-xs">{db.wardrobe.wishlist.filter((w) => w.statut === 'ouvert').length} envie(s) ouverte(s) dans la wishlist (Look & Image).</p>
      </Card>

      <Card title="Détecteur de fuites">
        <p className="text-sm">Restaurants et loisirs : <b>{eur(l.impulsif30)}</b> sur 30 jours, <b>{eur(l.impulsif90)}</b> sur 90 jours.</p>
        <p className="mt-3 text-sm font-semibold">Paiements qui reviennent ({eur(l.abonnementsTotal)} par mois)</p>
        {!l.abonnements.length && <Empty>Aucun détecté : il faut au moins deux mois de relevés.</Empty>}
        <ul className="text-sm">{l.abonnements.map((a) => <li key={a.label} className="flex justify-between gap-2 py-0.5"><span className="min-w-0 truncate">{a.label}</span><span className="tabular-nums">{eur(a.amount)}</span></li>)}</ul>
      </Card>

      <Card title="Règles de catégorie">
        <form className="flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); const m = motif.trim(); if (m) set((x) => ({ rules: [{ id: uid(), motif: m, category }, ...rulesOf(x)] })); setMotif('') }}>
          <input className={`${inputCls} !w-40`} value={motif} onChange={(e) => setMotif(e.target.value)} placeholder="Mot du libellé" aria-label="Mot du libellé" maxLength={40} />
          <select className={`${inputCls} !w-52`} value={category} onChange={(e) => setCategory(e.target.value)} aria-label="Catégorie de la règle">{ALL_CATEGORIES.map((c) => <option key={c}>{c}</option>)}</select>
          <Btn type="submit">Ajouter</Btn>
        </form>
        <ul className="mt-2 max-h-56 overflow-y-auto text-sm">
          {rulesOf(f).map((r) => (
            <li key={r.id} className="flex items-center gap-2">
              <span className="min-w-0 flex-1 truncate">{r.motif} → {r.category}{r.sens && <span className="muted text-xs"> · {r.sens === 'credit' ? 'entrées' : 'sorties'}</span>}</span>
              <Del label={`Supprimer la règle ${r.motif}`} onClick={() => set((x) => ({ rules: rulesOf(x).filter((y) => y.id !== r.id) }))} />
            </li>
          ))}
        </ul>
        <Btn onClick={() => set((x) => ({ transactions: applyRules(x) }))}>Appliquer aux opérations déjà importées</Btn>
        <p className="muted text-xs">Les catégories corrigées à la main sont conservées.</p>
        {f.rules && <Btn variant="ghost" onClick={() => set(() => ({ rules: DEFAULT_RULES }))}>Revenir aux règles de départ</Btn>}
      </Card>
    </div>
  )
}

// ---------- Patrimoine ----------
const KINDS: [NonNullable<Account['kind']> | '', string][] = [['', 'Épargne / précaution'], ['courant', 'Compte courant'], ['invest', 'Investissement']]
const ENVELOPES = ['PEA Jeune', 'PEA', 'CTO', 'Crypto', 'Autre']

function Holdings({ account }: { account: Account }) {
  const { f, set, today } = useFinances()
  const file = useRef<HTMLInputElement>(null)
  const [msg, setMsg] = useState('')
  const lines = positionsOf(f, account.id)
  const value = holdingsValue(lines)
  const cost = holdingsValue(lines.map((p) => ({ quantity: p.quantity, price: p.pru })))
  const cap = account.cap ?? (account.envelope === 'PEA Jeune' ? 20000 : undefined)
  const patchAccount = (patch: Partial<Account>) => set((x) => ({ accounts: x.accounts.map((a) => (a.id === account.id ? { ...a, ...patch } : a)) }))
  const patch = (id: string, p: Partial<Position>) => set((x) => ({ positions: (x.positions ?? []).map((l) => (l.id === id ? { ...l, ...p } : l)) }))
  const add = (list: { name: string; quantity: number; pru: number; price: number }[]) =>
    set((x) => {
      const out = [...(x.positions ?? [])]
      for (const l of list) {
        const i = out.findIndex((p) => p.accountId === account.id && p.name.toLowerCase() === l.name.toLowerCase())
        if (i >= 0) out[i] = { ...out[i], ...l, priceDate: today }
        else out.push({ id: uid(), accountId: account.id, classe: 'ETF', priceDate: today, ...l })
      }
      return { positions: out }
    })
  const read = async (chosen?: File) => {
    if (!chosen) return
    const list = parsePositions(decodeText(await chosen.arrayBuffer()))
    if (list.length) add(list)
    const kept = new Set(list.map((l) => l.name.toLowerCase()))
    const absent = lines.filter((p) => !kept.has(p.name.toLowerCase())).map((p) => p.name)
    setMsg(list.length ? `${list.length} ligne(s) mise(s) à jour.${absent.length ? ` Absentes du fichier, à supprimer si vendues : ${absent.join(', ')}.` : ''}` : 'Colonnes attendues : nom, quantité, PRU, cours.')
  }
  const byClass = (['ETF', 'Action', 'Autre'] as const).map((c) => [c, holdingsValue(lines.filter((p) => p.classe === c))] as const).filter(([, v]) => v > 0)
  return (
    <div className="mt-2 space-y-2 rounded-2xl border border-[color:var(--border-soft)] p-3 text-sm">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Field label="Enveloppe"><select className={inputCls} value={account.envelope ?? ''} onChange={(e) => patchAccount({ envelope: e.target.value || undefined })}><option value="">—</option>{ENVELOPES.map((v) => <option key={v}>{v}</option>)}</select></Field>
        <Field label="Versements cumulés (€)"><NumField value={account.deposits} onCommit={(v) => patchAccount({ deposits: v })} /></Field>
        <Field label="Plafond (€)"><NumField value={cap} onCommit={(v) => patchAccount({ cap: v })} /></Field>
        {lines.length > 0 && <Field label="Espèces non investies (€)"><NumField value={account.cash} onCommit={(v) => patchAccount({ cash: v })} /></Field>}
      </div>
      {cap !== undefined && account.deposits !== undefined && (
        <>
          <Bar value={account.deposits} max={cap} tone={account.deposits > cap ? 'red' : 'blue'} />
          <p className="muted text-xs">{eur(account.deposits)} versés sur {eur(cap)} : reste {eur(Math.max(0, cap - account.deposits))}. Le plafond porte sur les versements, pas sur la valeur.</p>
        </>
      )}
      {lines.length > 0 && <p className="muted text-xs">Avec des lignes suivies, la valeur du compte est « lignes + espèces non investies » : le solde saisi avant n’est plus compté.</p>}
      {lines.length > 0 && <p>Lignes : <b>{eur(value)}</b> · plus-value latente <b className={value >= cost ? 'text-emerald-600' : 'text-rose-600'}>{eur(value - cost)}</b>{byClass.length > 0 && <span className="muted"> · {byClass.map(([c, v]) => `${c} ${Math.round((v / value) * 100)} %`).join(' · ')}</span>}</p>}
      {lines.map((p) => (
        <div key={p.id} className="grid grid-cols-2 items-end gap-2 border-t border-[color:var(--border-soft)] pt-2 sm:grid-cols-6">
          <div className="col-span-2 flex items-center gap-1 sm:col-span-1"><b className="min-w-0 flex-1 truncate">{p.name}</b><Del label={`Supprimer ${p.name}`} onClick={() => set((x) => ({ positions: (x.positions ?? []).filter((l) => l.id !== p.id) }))} /></div>
          <Field label="Classe"><select className={inputCls} value={p.classe} onChange={(e) => patch(p.id, { classe: e.target.value as Position['classe'] })}><option>ETF</option><option>Action</option><option>Autre</option></select></Field>
          <Field label="Quantité"><NumField value={p.quantity} onCommit={(v) => patch(p.id, { quantity: v ?? 0 })} /></Field>
          <Field label="PRU (€)"><NumField value={p.pru} onCommit={(v) => patch(p.id, { pru: v ?? 0 })} /></Field>
          <Field label={`Cours au ${fmtShort(p.priceDate)}`}><NumField value={p.price} onCommit={(v) => patch(p.id, { price: v ?? 0, priceDate: today })} /></Field>
          <p className="tabular-nums">{eur(p.quantity * p.price)}</p>
        </div>
      ))}
      <form className="flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); const input = e.currentTarget.elements.namedItem('line') as HTMLInputElement; const name = input.value.trim(); if (name) add([{ name, quantity: 0, pru: 0, price: 0 }]); input.value = '' }}>
        <input name="line" className={`${inputCls} !w-44`} placeholder="Nom ou code de la ligne" aria-label="Nouvelle ligne" maxLength={60} />
        <Btn type="submit">Ajouter la ligne</Btn>
        <Btn onClick={() => file.current?.click()}>Importer un CSV du courtier</Btn>
        <input ref={file} type="file" accept=".csv,.txt" className="hidden" onChange={(e) => { void read(e.target.files?.[0]); e.target.value = '' }} />
        {msg && <span className="muted text-xs">{msg}</span>}
      </form>
    </div>
  )
}

export function WealthView() {
  const { db, update, f, set, today } = useFinances()
  const [name, setName] = useState('')
  const [debt, setDebt] = useState('')
  const w = wealth(db)
  const month = today.slice(0, 7)
  const history = Object.entries(f.netWorth ?? {}).sort(([a], [b]) => a.localeCompare(b)).map(([m, v]) => ({ label: `${m.slice(5)}/${m.slice(2, 4)}`, net: Math.round((v.actifs - v.passifs) * 100) / 100 }))
  const forSale = db.wardrobe.pieces.filter((p) => p.statut === 'a_vendre')
  const candidates = db.wardrobe.pieces.filter((p) => p.statut === 'n_aime_pas')
  const patch = (id: string, p: Partial<Account>) => set((x) => ({ accounts: x.accounts.map((a) => (a.id === id ? { ...a, ...p } : a)) }))
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-2">
      <div className="min-w-0 lg:col-span-2">
        <Card title="Patrimoine net">
          <div className="flex flex-wrap items-baseline gap-x-4"><span className="font-editorial text-5xl">{eur(w.net)}</span><span className="muted text-sm">actifs {eur(w.actifs)} − passifs {eur(w.passifs)}</span></div>
          <p className="muted text-sm">Liquidités {eur(w.liquidites)} · investissements {eur(w.investissements)} · à revendre (estimé) {eur(w.aRevendre)}</p>
          <Btn className="mt-2" onClick={() => set((x) => ({ netWorth: { ...x.netWorth, [month]: { actifs: w.actifs, passifs: w.passifs } } }))}>{f.netWorth?.[month] ? 'Mettre à jour le point du mois' : 'Enregistrer le point du mois'}</Btn>
          {history.length > 1 ? (
            <div className="mt-3 h-44">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={history} margin={{ left: 0, right: 8, top: 8 }}>
                  <CartesianGrid stroke="#64748B33" vertical={false} />
                  <XAxis dataKey="label" tick={{ fontSize: 11, fill: 'var(--muted)' }} />
                  <YAxis tick={{ fontSize: 11, fill: 'var(--muted)' }} width={56} />
                  <Tooltip formatter={(v) => [eur(Number(v)), 'Patrimoine net']} />
                  <Line dataKey="net" stroke="#10B981" strokeWidth={2.5} dot={{ r: 3 }} isAnimationActive={false} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          ) : <p className="muted mt-2 text-xs">La courbe apparaît à partir de deux mois enregistrés.</p>}
        </Card>
      </div>

      <div className="min-w-0 lg:col-span-2">
        <Card title="Actifs : comptes et portefeuille">
          {!f.accounts.length && <Empty>Ajoute tes comptes et livrets.</Empty>}
          {f.accounts.map((a) => (
            <div key={a.id} className="border-t border-[color:var(--border-soft)] py-2">
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <b className="min-w-0 flex-1 truncate">{a.name}</b>
                <select className={`${inputCls} !w-48`} aria-label={`Type du compte ${a.name}`} value={a.kind ?? ''} onChange={(e) => { const kind = (e.target.value || undefined) as Account['kind']; patch(a.id, { kind }) }}>{KINDS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
                {positionsOf(f, a.id).length ? <span className="w-32 text-right tabular-nums">{eur(accountValue(f, a))}</span> : <div className="w-32"><NumField value={a.amount} onCommit={(v) => patch(a.id, { amount: v ?? 0 })} /></div>}
              </div>
              {isInvest(f, a) && <Holdings account={a} />}
            </div>
          ))}
          <form className="mt-2 flex gap-2" onSubmit={(e) => { e.preventDefault(); const n = name.trim(); if (n) set((x) => ({ accounts: [...x.accounts, { id: uid(), name: n, amount: 0, risky: false }] })); setName('') }}>
            <input className={inputCls} value={name} onChange={(e) => setName(e.target.value)} placeholder="Nouveau compte ou livret" aria-label="Nouveau compte ou livret" maxLength={60} />
            <Btn type="submit">Ajouter</Btn>
          </form>
        </Card>
      </div>

      <Card title="Actifs dormants à revendre">
        {!forSale.length && <Empty>Aucune pièce « À vendre » dans le Dressing.</Empty>}
        <ul className="space-y-1.5 text-sm">
          {forSale.map((p) => (
            <li key={p.id} className="flex items-center gap-2"><span className="min-w-0 flex-1 truncate">{p.nom}</span>
              <div className="w-24"><NumField value={f.resale?.[p.id]} placeholder="€ estimé" onCommit={(v) => set((x) => ({ resale: { ...x.resale, [p.id]: v ?? 0 } }))} /></div>
            </li>
          ))}
        </ul>
        {candidates.length > 0 && (
          <div className="mt-3">
            <p className="muted text-xs">Pièces que tu n’aimes pas, à vendre ?</p>
            <ul className="text-sm">
              {candidates.map((p) => (
                <li key={p.id} className="flex items-center gap-2"><span className="min-w-0 flex-1 truncate">{p.nom}</span>
                  <Btn variant="ghost" onClick={() => update((d) => ({ ...d, wardrobe: { ...d.wardrobe, pieces: d.wardrobe.pieces.map((x) => (x.id === p.id ? { ...x, statut: 'a_vendre' as const } : x)) } }))}>À vendre</Btn>
                </li>
              ))}
            </ul>
          </div>
        )}
      </Card>

      <Card title="Passifs">
        {!(f.liabilities ?? []).length && <Empty>Aucun crédit ni paiement en plusieurs fois.</Empty>}
        <ul className="space-y-2 text-sm">
          {(f.liabilities ?? []).map((l) => (
            <li key={l.id} className="flex items-center gap-2"><span className="min-w-0 flex-1 truncate">{l.name}</span>
              <div className="w-28"><NumField value={l.remaining} placeholder="Reste dû" onCommit={(v) => set((x) => ({ liabilities: (x.liabilities ?? []).map((y) => (y.id === l.id ? { ...y, remaining: v ?? 0 } : y)) }))} /></div>
              <Del label={`Supprimer ${l.name}`} onClick={() => set((x) => ({ liabilities: (x.liabilities ?? []).filter((y) => y.id !== l.id) }))} />
            </li>
          ))}
        </ul>
        <form className="mt-2 flex gap-2" onSubmit={(e) => { e.preventDefault(); const n = debt.trim(); if (n) set((x) => ({ liabilities: [...(x.liabilities ?? []), { id: uid(), name: n, remaining: 0 }] })); setDebt('') }}>
          <input className={inputCls} value={debt} onChange={(e) => setDebt(e.target.value)} placeholder="Crédit, paiement en 4 fois…" aria-label="Nouveau passif" maxLength={60} />
          <Btn type="submit">Ajouter</Btn>
        </form>
      </Card>
    </div>
  )
}

// ---------- Revenus & projections ----------
export function IncomeView() {
  const { db, f, set, today } = useFinances()
  const [lever, setLever] = useState<IncomeEntry['lever']>('mission')
  const [revenue, setRevenue] = useState<number>()
  const [hours, setHours] = useState<number>()
  const [date, setDate] = useState(today)
  const [monthly, setMonthly] = useState(f.payFirst?.amount ?? 100)
  const [start, setStart] = useState(() => wealth(db).investissements)
  const [rates, setRates] = useState([2, 5, 8])
  const stats = leverStats(f, addDays(today, -365))
  const log = [...(f.incomeLog ?? [])].sort((a, b) => b.date.localeCompare(a.date))
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-2">
      <Card title="Ce qui rapporte vraiment (12 mois)">
        {!stats.length && <Empty>Note un revenu et les heures passées.</Empty>}
        <ul className="space-y-1 text-sm">
          {stats.map((s) => <li key={s.lever} className="flex flex-wrap justify-between gap-2"><b>{s.label}</b><span className="tabular-nums">{eur(s.revenus)} · {fmt(s.heures, 1)} h · {s.tauxHoraire === null ? '—' : `${eur(s.tauxHoraire)}/h`}</span></li>)}
        </ul>
        <form className="mt-3 grid grid-cols-2 gap-2" onSubmit={(e) => { e.preventDefault(); if (revenue === undefined && hours === undefined) return; set((x) => ({ incomeLog: [...(x.incomeLog ?? []), { id: uid(), date, lever, revenue: revenue ?? 0, hours: hours ?? 0 }] })); setRevenue(undefined); setHours(undefined) }}>
          <select className={inputCls} value={lever} onChange={(e) => setLever(e.target.value as IncomeEntry['lever'])} aria-label="Levier">{Object.entries(LEVERS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
          <input type="date" className={inputCls} value={date} max={today} onChange={(e) => setDate(e.target.value)} aria-label="Date" />
          <NumField value={revenue} onCommit={setRevenue} placeholder="Revenu (€)" />
          <NumField value={hours} onCommit={setHours} placeholder="Heures" />
          <Btn type="submit" variant="primary">Ajouter</Btn>
        </form>
        <ul className="mt-2 max-h-48 overflow-y-auto text-sm">
          {log.map((x) => <li key={x.id} className="flex items-center gap-2"><span className="min-w-0 flex-1 truncate">{fmtFull(x.date)} · {LEVERS[x.lever]} · {eur(x.revenue)} · {fmt(x.hours, 1)} h</span><Del label="Supprimer l’entrée" onClick={() => set((y) => ({ incomeLog: (y.incomeLog ?? []).filter((z) => z.id !== x.id) }))} /></li>)}
        </ul>
        <p className="muted mt-2 text-xs">Ce journal mesure ton taux horaire. Il ne s’ajoute pas au cash-flow, qui vient de tes opérations.</p>
      </Card>

      <Card title="Intérêts composés">
        <div className="grid grid-cols-2 gap-2">
          <Field label="Capital de départ (€)"><NumField value={start} onCommit={(v) => setStart(v ?? 0)} /></Field>
          <Field label="Versement par mois (€)"><NumField value={monthly} onCommit={(v) => setMonthly(v ?? 0)} /></Field>
        </div>
        <p className="muted mt-3 text-xs">Rendement annuel supposé (%), modifiable :</p>
        <div className="grid grid-cols-3 gap-2">
          {['Prudent', 'Médian', 'Dynamique'].map((l, i) => <Field key={l} label={l}><NumField value={rates[i]} onCommit={(v) => setRates(rates.map((r, k) => (k === i ? v ?? 0 : r)))} /></Field>)}
        </div>
        <table className="mt-3 w-full text-sm">
          <tbody>
            {[1, 3, 5, 10].map((y) => (
              <tr key={y} className="border-t border-[color:var(--border-soft)]"><th className="py-1 text-left font-medium">{y} an{y > 1 ? 's' : ''}</th>{rates.map((r, i) => <td key={i} className="text-right tabular-nums">{fmt(futureValue(start, monthly, r, y), 0)} €</td>)}</tr>
            ))}
          </tbody>
        </table>
        <p className="muted mt-2 text-xs">Somme réellement versée en 10 ans : {eur(start + monthly * 120)}.</p>
        <Alert tone="amber" className="mt-2">Outil de suivi et de projection pédagogique, pas un conseil financier. Les rendements sont des hypothèses : un placement peut perdre de la valeur.</Alert>
      </Card>
    </div>
  )
}
