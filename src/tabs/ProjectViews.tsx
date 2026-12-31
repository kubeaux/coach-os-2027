// Projets & Finances : Acting Lab, Pipeline Contenu, Études / Alternance, Finances.
import { useState } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import type { Casting, ContentItem, Finances, Scene, Study, Transaction } from '../types'
import { CashFlowView, IncomeView, WealthView } from '../components/FinancesPanels'
import { ALL_CATEGORIES, accountValue, cashFlow, flowOf, isRisky, positionsOf, recategorize } from '../lib/finances'
import VoiceBody from '../components/VoiceBody'
import Dossier from '../components/Dossier'
import BankImport from '../components/BankImport'
import { mondayOfDay } from '../lib/habits'
import { classeLibreFunds } from '../lib/classeLibre'
import { useDb } from '../lib/store'
import { MONTHS, daysInMonth, fmtFull, todayStr } from '../lib/dates'
import { fmt, uid } from '../lib/calc'
import { Badge, Bar, Btn, Card, Empty, Field, NumField, PageTitle, inputCls } from '../components/ui'

const Del = ({ label, onClick }: { label: string; onClick: () => void }) => (
  <button aria-label={label} className="rounded-lg p-1.5 hover:bg-black/5 dark:hover:bg-white/10" onClick={() => window.confirm(`${label} ?`) && onClick()}><Trash2 size={14} /></button>
)

/** Champ texte enregistré en quittant le champ (chaque enregistrement envoie toute la base). */
function Text({ value, onSave, label, rows, placeholder, type = 'text' }: { value: string; onSave: (v: string) => void; label: string; rows?: number; placeholder?: string; type?: string }) {
  const props = { className: inputCls, defaultValue: value, 'aria-label': label, placeholder, onBlur: (e: { target: { value: string } }) => e.target.value !== value && onSave(e.target.value) }
  return rows ? <textarea {...props} rows={rows} key={value} /> : <input {...props} type={type} key={value} />
}

// ---------- Acting Lab ----------
const LAWS: [string, string, string][] = [
  ['homework', 'Faits du script', 'Qui, où, quand ? Que dit le texte, sans interprétation ? Que veut le personnage ?'],
  ['inner', 'Voix intérieure', 'Que pense-t-il pendant qu’il parle ou écoute ?'],
  ['secret', 'Secret', 'Qu’est-ce que personne dans la scène ne doit savoir ?'],
  ['contradiction', 'Contradiction', 'Quelles deux choses opposées sont vraies en même temps ?'],
  ['status', 'Statut', 'Haut ou bas face à l’autre ? Quand cela change-t-il ?'],
  ['walk', 'Démarche empruntée', 'À qui ou à quoi empruntes-tu sa façon de marcher ?'],
  ['breath', 'Respiration', 'Où respire-t-il ? Court, bloqué, ample ?'],
  ['private', 'Moment privé', 'Que fait-il quand il se croit seul ?'],
  ['straight', 'Jeu sérieux', 'Où jouer la situation au premier degré, sans commenter ?'],
  ['turn', 'Bascule de scène', 'À quelle réplique tout change ?'],
  ['commitment', 'Engagement total', 'Quel choix fort oses-tu jusqu’au bout ?'],
]
const CASTING: Record<Casting['status'], string> = { preparer: 'À préparer', tournee: 'Tournée', envoyee: 'Envoyée', callback: 'Callback', clos: 'Close' }

export function ActingView() {
  const { db, update } = useDb()
  const today = todayStr()
  const lab = db.actingLab
  const [sceneId, setSceneId] = useState('')
  const scene = lab.scenes.find((s) => s.id === sceneId) ?? lab.scenes[0]
  const setLab = (patch: (a: typeof lab) => Partial<typeof lab>) => update((d) => ({ ...d, actingLab: { ...d.actingLab, ...patch(d.actingLab) } }))
  const setCasting = (id: string, patch: Partial<Casting>) => setLab((a) => ({ castings: a.castings.map((c) => (c.id === id ? { ...c, ...patch } : c)) }))
  const setScene = (id: string, patch: (s: Scene) => Partial<Scene>) => setLab((a) => ({ scenes: a.scenes.map((s) => (s.id === id ? { ...s, ...patch(s), updated: today } : s)) }))

  return (
    <div className="space-y-4">
      <PageTitle title="Acting Lab" />
      <VoiceBody />
      <Card title="Auditions" action={<Btn onClick={() => setLab((a) => ({ castings: [{ id: uid(), project: '', date: today, type: 'Self-tape', status: 'preparer', note: '' }, ...a.castings] }))}><Plus size={14} /> Audition</Btn>}>
        {!lab.castings.length && <Empty>Aucune audition enregistrée.</Empty>}
        <ul className="space-y-2">
          {lab.castings.map((c) => (
            <li key={c.id} className="grid items-center gap-2 sm:grid-cols-[1.4fr_10rem_1fr_9rem_1.6fr_auto]">
              <Text label="Projet" placeholder="Projet" value={c.project} onSave={(v) => setCasting(c.id, { project: v })} />
              <Text type="date" label="Date" value={c.date} onSave={(v) => setCasting(c.id, { date: v })} />
              <Text label="Type" value={c.type} onSave={(v) => setCasting(c.id, { type: v })} />
              <select className={inputCls} aria-label="Statut" value={c.status} onChange={(e) => setCasting(c.id, { status: e.target.value as Casting['status'] })}>{Object.entries(CASTING).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
              <Text label="Note" placeholder="Ce que j’apprends, ce que je lâche…" value={c.note} onSave={(v) => setCasting(c.id, { note: v })} />
              <Del label="Supprimer l’audition" onClick={() => setLab((a) => ({ castings: a.castings.filter((x) => x.id !== c.id) }))} />
            </li>
          ))}
        </ul>
      </Card>

      <Card title="Fiche des 11 lois" action={<Btn onClick={() => { const id = uid(); setLab((a) => ({ scenes: [{ id, title: 'Nouvelle scène', character: '', updated: today, fields: {} }, ...a.scenes] })); setSceneId(id) }}><Plus size={14} /> Scène</Btn>}>
        {!scene ? <Empty>Crée une scène pour remplir sa fiche.</Empty> : (
          <>
            <div className="mb-3 flex flex-wrap gap-1.5">
              {lab.scenes.map((s) => <Btn key={s.id} variant={s.id === scene.id ? 'primary' : 'soft'} onClick={() => setSceneId(s.id)}>{s.title || 'Sans titre'}</Btn>)}
            </div>
            <div key={scene.id}>
              <div className="grid gap-2 sm:grid-cols-[1fr_1fr_auto]">
                <Field label="Scène / pièce"><Text label="Scène" value={scene.title} onSave={(v) => setScene(scene.id, () => ({ title: v }))} /></Field>
                <Field label="Personnage"><Text label="Personnage" value={scene.character} onSave={(v) => setScene(scene.id, () => ({ character: v }))} /></Field>
                <Del label="Supprimer la scène" onClick={() => setLab((a) => ({ scenes: a.scenes.filter((x) => x.id !== scene.id) }))} />
              </div>
              <ol className="mt-3 grid gap-3 lg:grid-cols-2">
                {LAWS.map(([k, label, hint], i) => (
                  <li key={k}>
                    <div className="mb-1 text-sm font-semibold">{i + 1}. {label}</div>
                    <Text rows={3} label={label} placeholder={hint} value={scene.fields[k] ?? ''} onSave={(v) => setScene(scene.id, (s) => ({ fields: { ...s.fields, [k]: v } }))} />
                  </li>
                ))}
              </ol>
            </div>
          </>
        )}
      </Card>

      <Dossier />
    </div>
  )
}

// ---------- Pipeline contenu ----------
const STAGES: [ContentItem['stage'], string][] = [['idee', 'Idée'], ['script', 'Script'], ['tourne', 'Tourné'], ['monte', 'Monté'], ['publie', 'Publié']]

export function ContentView() {
  const { db, update } = useDb()
  const today = todayStr()
  const [title, setTitle] = useState('')
  const items = db.contentPipeline.items
  const week = mondayOfDay(today)
  const balance = db.contentPipeline.balance[week] ?? { create: 0, consume: 0 }
  const bump = (key: 'create' | 'consume', n: number) =>
    update((d) => {
      const b = d.contentPipeline.balance[week] ?? { create: 0, consume: 0 }
      return { ...d, contentPipeline: { ...d.contentPipeline, balance: { ...d.contentPipeline.balance, [week]: { ...b, [key]: Math.max(0, b[key] + n) } } } }
    })
  const setItems = (fn: (l: ContentItem[]) => ContentItem[]) => update((d) => ({ ...d, contentPipeline: { ...d.contentPipeline, items: fn(d.contentPipeline.items) } }))
  return (
    <div className="space-y-4">
      <PageTitle title="Pipeline Contenu" />
      <Card title="Créer vs Consommer, cette semaine">
        <div className="grid gap-4 md:grid-cols-2">
          {([['create', 'Créer', 'blue'], ['consume', 'Consommer', 'amber']] as const).map(([k, label, tone]) => (
            <div key={k}>
              <div className="mb-1 flex items-center justify-between gap-2">
                <span className="text-sm">{label} <b className="font-editorial text-2xl">{fmt(balance[k] / 60, 2)} h</b></span>
                <span className="flex gap-1"><Btn disabled={!balance[k]} onClick={() => bump(k, -15)}>−15 min</Btn><Btn onClick={() => bump(k, 15)}>+15 min</Btn></span>
              </div>
              <Bar value={balance[k]} max={Math.max(balance.create, balance.consume, 60)} tone={tone} />
            </div>
          ))}
        </div>
      </Card>
      <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); const t = title.trim(); if (t) setItems((l) => [...l, { id: uid(), title: t, stage: 'idee', format: '', platform: '', date: '' }]); setTitle('') }}>
        <input className={inputCls} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Nouvelle idée de vidéo" aria-label="Nouvelle idée" maxLength={160} />
        <Btn type="submit" variant="primary">Ajouter</Btn>
      </form>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
        {STAGES.map(([stage, label]) => (
          <Card key={stage} title={`${label} · ${items.filter((i) => i.stage === stage).length}`}>
            <ul className="space-y-2">
              {items.filter((i) => i.stage === stage).map((i) => (
                <li key={i.id} className="space-y-1 rounded-xl border border-[color:var(--border-soft)] p-2">
                  <div className="text-sm font-medium">{i.title}</div>
                  <Text type="date" label={`Date de ${i.title}`} value={i.date} onSave={(v) => setItems((l) => l.map((x) => (x.id === i.id ? { ...x, date: v } : x)))} />
                  <div className="flex gap-1">
                    <select
                      className={inputCls} aria-label={`Étape de ${i.title}`} value={i.stage}
                      onChange={(e) => { const next = e.target.value as ContentItem['stage']; setItems((l) => l.map((x) => (x.id === i.id ? { ...x, stage: next, publishedAt: next === 'publie' ? (x.publishedAt ?? today) : undefined } : x))) }}
                    >{STAGES.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select>
                    <Del label="Supprimer ce contenu" onClick={() => setItems((l) => l.filter((x) => x.id !== i.id))} />
                  </div>
                </li>
              ))}
            </ul>
          </Card>
        ))}
      </div>
    </div>
  )
}

// ---------- Études / alternance ----------
const KINDS: Record<Study['kind'], string> = { cours: 'Cours', alternance: 'Alternance', examen: 'Examen', rendu: 'Rendu', echeance: 'Échéance' }

export function StudiesView() {
  const { db, update } = useDb()
  const today = todayStr()
  const [title, setTitle] = useState('')
  const [kind, setKind] = useState<Study['kind']>('rendu')
  const [due, setDue] = useState(today)
  const list = [...db.studies].sort((a, b) => Number(a.done) - Number(b.done) || a.due.localeCompare(b.due))
  const set = (id: string, patch: Partial<Study>) => update((d) => ({ ...d, studies: d.studies.map((s) => (s.id === id ? { ...s, ...patch } : s)) }))
  return (
    <div className="space-y-4">
      <PageTitle title="Études / Alternance" subtitle="Cours, examens, rendus et grandes échéances." />
      <form className="flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); const t = title.trim(); if (t && due) update((d) => ({ ...d, studies: [...d.studies, { id: uid(), title: t, kind, due, done: false, note: '' }] })); setTitle('') }}>
        <input className={`${inputCls} min-w-[14rem] flex-1`} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Nouvelle échéance" aria-label="Nouvelle échéance" maxLength={160} />
        <select className={`${inputCls} !w-auto`} value={kind} onChange={(e) => setKind(e.target.value as Study['kind'])} aria-label="Type">{Object.entries(KINDS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
        <input type="date" className={`${inputCls} !w-auto`} value={due} onChange={(e) => setDue(e.target.value)} aria-label="Date limite" />
        <Btn type="submit" variant="primary">Ajouter</Btn>
      </form>
      <Card>
        {!list.length && <Empty>Aucune échéance.</Empty>}
        <ul className="divide-y divide-[color:var(--border-soft)]">
          {list.map((s) => (
            <li key={s.id} className="flex flex-wrap items-center gap-3 py-2 text-sm">
              <input type="checkbox" className="h-4 w-4 accent-sky-500" checked={s.done} aria-label={`Terminé : ${s.title}`} onChange={(e) => set(s.id, { done: e.target.checked })} />
              <span className={`min-w-0 flex-1 ${s.done ? 'line-through opacity-60' : ''}`}>{s.title}{s.note && <span className="muted block text-xs">{s.note}</span>}</span>
              <Badge>{KINDS[s.kind]}</Badge>
              <span className={`text-xs ${!s.done && s.due < today ? 'text-rose-600' : 'muted'}`}>{s.start && s.start !== s.due ? `${fmtFull(s.start)} → ` : ''}{fmtFull(s.due)}</span>
              <Del label="Supprimer l’échéance" onClick={() => update((d) => ({ ...d, studies: d.studies.filter((x) => x.id !== s.id) }))} />
            </li>
          ))}
        </ul>
      </Card>
    </div>
  )
}

// ---------- Finances ----------
const CATEGORIES = ['Loyer', 'Alimentation', 'Transport', 'Frais pro / cours / tournages', 'Moto & permis', 'Loisirs', 'Autre']
const TYPES: Record<Transaction['type'], string> = { depense: 'Dépense', revenu: 'Revenu', epargne: 'Épargne' }
const euros = (n: number) => `${fmt(n, 2)} €`

const VIEWS = [['suivi', 'Suivi'], ['cashflow', 'Cash-flow'], ['patrimoine', 'Patrimoine'], ['revenus', 'Revenus']] as const

export function FinancesView() {
  const [view, setView] = useState<(typeof VIEWS)[number][0]>('suivi')
  return (
    <div className="space-y-4">
      <PageTitle title="Finances" />
      <div className="flex flex-wrap gap-2" role="group" aria-label="Vue des finances">
        {VIEWS.map(([id, label]) => <Btn key={id} variant={view === id ? 'primary' : undefined} aria-pressed={view === id} onClick={() => setView(id)}>{label}</Btn>)}
      </div>
      {view === 'suivi' && <Tracking />}
      {view === 'cashflow' && <CashFlowView />}
      {view === 'patrimoine' && <WealthView />}
      {view === 'revenus' && <IncomeView />}
    </div>
  )
}

function Tracking() {
  const { db, update } = useDb()
  const today = todayStr()
  const f = db.finances
  const [month, setMonth] = useState(today.slice(0, 7))
  const [form, setForm] = useState<{ type: Transaction['type']; category: string; label: string; date: string }>({ type: 'depense', category: 'Alimentation', label: '', date: today })
  const [amount, setAmount] = useState<number>()
  const [account, setAccount] = useState('')
  const set = (patch: (x: Finances) => Partial<Finances>) => update((d) => ({ ...d, finances: { ...d.finances, ...patch(d.finances) } }))

  const used = f.transactions.map((t) => t.category)
  const categories = [...new Set([...CATEGORIES, ...ALL_CATEGORIES, ...Object.keys(f.budgets), ...used])]
  const tx = f.transactions.filter((t) => t.date.startsWith(month)).sort((a, b) => b.date.localeCompare(a.date))
  const flow = cashFlow(f, month)
  const spentOn = (c: string) => tx.filter((t) => t.category === c).map(flowOf).filter((x) => x.flow === 'fixe' || x.flow === 'variable').reduce((a, x) => a + x.value, 0)
  const budgetRows = categories.filter((c) => f.budgets[c] !== undefined || CATEGORIES.includes(c) || spentOn(c))
  const savings = f.accounts.filter((x) => x.kind !== 'courant')
  const total = savings.reduce((a, x) => a + accountValue(f, x), 0)
  const safe = savings.filter((x) => !isRisky(f, x)).reduce((a, x) => a + accountValue(f, x), 0)
  const funds = classeLibreFunds(db)
  const [y, m] = month.split('-').map(Number)
  const days = Array.from({ length: daysInMonth(y, m - 1) }, (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`)

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2"><span className="muted text-sm">Mois</span><input type="month" className={`${inputCls} !w-auto`} value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} aria-label="Mois" /></div>
      <div className="grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-2">
        <Card title="Objectif Classe Libre">
          <div className="flex flex-wrap items-baseline gap-2">
            <span className="font-editorial text-4xl">{euros(funds.amount)}</span>
            <span className="muted text-sm">{funds.unknown ? 'sans risque, avant achat de la moto' : f.motoPaid ? 'disponibles sans risque' : 'disponibles, moto déduite'}{f.savingsGoal ? `, sur ${euros(f.savingsGoal)}` : ''}</span>
          </div>
          {funds.unknown ? (
            <p className="mt-2 rounded-xl bg-amber-500/10 px-3 py-2 text-sm">Renseigne le budget moto pour connaître ton vrai avancement.</p>
          ) : f.savingsGoal ? (
            <div className="mt-2">
              <Bar value={funds.amount} max={f.savingsGoal} tone="blue" />
              <p className="muted mt-1 text-xs">{funds.amount >= f.savingsGoal ? 'Objectif atteint.' : `${Math.floor((funds.amount / f.savingsGoal) * 100)} % · il manque ${euros(f.savingsGoal - funds.amount)}.`}</p>
            </div>
          ) : null}
          <label className="mt-3 flex items-center gap-2 text-sm"><input type="checkbox" className="h-4 w-4 accent-sky-500" checked={!!f.motoPaid} onChange={(e) => { const motoPaid = e.target.checked; set(() => ({ motoPaid })) }} /> Moto payée</label>
          <div className="mt-2 flex flex-wrap items-end gap-3">
            {!f.motoPaid && <Field label="Budget moto : achat, assurance, permis (€)"><NumField value={f.motoBudget} onCommit={(v) => set(() => ({ motoBudget: v }))} /></Field>}
            <Field label="Objectif d’épargne (€)"><NumField value={f.savingsGoal} onCommit={(v) => set(() => ({ savingsGoal: v }))} /></Field>
          </div>
          <p className="muted mt-2 text-xs">Les comptes à risque (PEA) ne sont pas comptés.</p>
        </Card>
        <Card title="Épargne">
          <div className="flex items-baseline gap-2"><span className="font-editorial text-4xl">{euros(total)}</span><span className="muted text-sm">dont {euros(safe)} sans risque</span></div>
          <ul className="mt-3 space-y-2">
            {savings.map((a) => (
              <li key={a.id} className="flex items-center gap-2 text-sm">
                <span className="flex-1">{a.name}{isRisky(f, a) && <span className="muted text-xs"> · à risque</span>}</span>
                {positionsOf(f, a.id).length ? <span className="w-32 text-right tabular-nums">{euros(accountValue(f, a))}</span> : <div className="w-32"><NumField value={a.amount} onCommit={(v) => set((x) => ({ accounts: x.accounts.map((c) => (c.id === a.id ? { ...c, amount: v ?? 0 } : c)) }))} /></div>}
                <Del label="Supprimer le compte" onClick={() => set((x) => ({ accounts: x.accounts.filter((c) => c.id !== a.id), positions: (x.positions ?? []).filter((l) => l.accountId !== a.id) }))} />
              </li>
            ))}
          </ul>
          <form className="mt-2 flex gap-2" onSubmit={(e) => { e.preventDefault(); const name = account.trim(); if (name) set((x) => ({ accounts: [...x.accounts, { id: uid(), name, amount: 0, risky: false }] })); setAccount('') }}>
            <input className={inputCls} value={account} onChange={(e) => setAccount(e.target.value)} placeholder="Nouveau compte" aria-label="Nouveau compte" maxLength={60} />
            <Btn type="submit">Ajouter</Btn>
          </form>
        </Card>

        <Card title={`Budget · ${MONTHS[m - 1]}`}>
          <p className="muted mb-2 text-sm">Revenus {euros(flow.actif + flow.annexe)} · Dépenses {euros(flow.fixe + flow.variable)} · Mis de côté {euros(flow.epargne)}</p>
          <ul className="space-y-2">
            {budgetRows.map((c) => {
              const spent = spentOn(c)
              const budget = f.budgets[c]
              return (
                <li key={c}>
                  <div className="flex items-center gap-2 text-sm">
                    <span className="flex-1">{c}</span><span className="muted">{euros(spent)} /</span>
                    <div className="w-24"><NumField value={budget} onCommit={(v) => set((x) => ({ budgets: { ...x.budgets, [c]: v ?? 0 } }))} /></div>
                  </div>
                  {budget ? <Bar value={spent} max={budget} tone={spent > budget ? 'red' : 'green'} /> : null}
                </li>
              )
            })}
          </ul>
        </Card>

        <Card title="Opérations" action={<BankImport categories={categories} onImported={setMonth} />}>
          <form className="grid grid-cols-2 gap-2" onSubmit={(e) => { e.preventDefault(); if (!amount || amount <= 0 || !form.date) return; set((x) => ({ transactions: [...x.transactions, { id: uid(), ...form, amount, manual: true }] })); setMonth(form.date.slice(0, 7)); setForm({ ...form, label: '' }); setAmount(undefined) }}>
            <select className={inputCls} value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value as Transaction['type'] })} aria-label="Type">{Object.entries(TYPES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
            <select className={inputCls} value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} aria-label="Catégorie">{categories.map((c) => <option key={c}>{c}</option>)}</select>
            <input className={inputCls} value={form.label} onChange={(e) => setForm({ ...form, label: e.target.value })} placeholder="Libellé" aria-label="Libellé" maxLength={80} />
            <NumField value={amount} onCommit={setAmount} placeholder="Montant (€)" />
            <input type="date" className={inputCls} value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} aria-label="Date" />
            <Btn type="submit" variant="primary">Ajouter</Btn>
          </form>
          {!tx.length && <p className="muted mt-3 text-sm">Aucune opération ce mois-ci.</p>}
          <ul className="mt-3 divide-y divide-[color:var(--border-soft)]">
            {tx.map((t) => (
              <li key={t.id} className="flex items-center gap-2 py-1.5 text-sm">
                <span className="min-w-0 flex-1 truncate">{t.label || t.category}<span className="muted text-xs"> · {flowOf(t).flow === 'interne' ? 'Virement interne' : TYPES[t.type]} · {fmtFull(t.date)}</span></span>
                <b className="whitespace-nowrap">{t.type === 'depense' || t.credit === false ? '−' : '+'}{euros(t.amount)}</b>
                <select className={`${inputCls} !w-28 !py-1 text-xs`} aria-label={`Catégorie de ${t.label || t.category}`} value={t.category} onChange={(e) => { const category = e.target.value; set((x) => ({ transactions: x.transactions.map((c) => (c.id === t.id ? recategorize(c, category) : c)) })) }}>{categories.map((c) => <option key={c}>{c}</option>)}</select>
                <Del label="Supprimer l’opération" onClick={() => set((x) => ({ transactions: x.transactions.filter((c) => c.id !== t.id) }))} />
              </li>
            ))}
          </ul>
        </Card>

        <Card title="Jours sans dépense inutile">
          <p className="muted mb-2 text-sm">{days.filter((d) => f.noSpendDays[d]).length} jour(s) validé(s). Clique pour valider un jour.</p>
          <div className="grid grid-cols-7 gap-1">
            {days.map((d) => (
              <button
                key={d} disabled={d > today} aria-pressed={!!f.noSpendDays[d]} aria-label={fmtFull(d)}
                onClick={() => set((x) => { const next = { ...x.noSpendDays }; if (next[d]) delete next[d]; else next[d] = true; return { noSpendDays: next } })}
                className={`rounded-lg py-2 text-sm disabled:opacity-30 ${f.noSpendDays[d] ? 'bg-teal-600 text-white' : 'border border-[color:var(--border-soft)]'}`}
              >{Number(d.slice(8))}</button>
            ))}
          </div>
        </Card>
      </div>
    </div>
  )
}
