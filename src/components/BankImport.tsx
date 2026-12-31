// Finances : import d'un relevé CSV (BoursoBank, LCL, Revolut ou autre) avec aperçu. Rien n'est enregistré avant la validation.
import { useRef, useState } from 'react'
import { FileUp } from 'lucide-react'
import type { BankProfile, Transaction } from '../types'
import { useDb } from '../lib/store'
import { fmtFull } from '../lib/dates'
import { fmt, uid } from '../lib/calc'
import { decodeText } from '../lib/csv'
import { ALL_CATEGORIES, SAVINGS, importRows, markTransfers, parseStatement, positionsOf, profilesOf } from '../lib/finances'
import { Btn, Field, Modal, inputCls } from './ui'

const COLUMNS: [keyof BankProfile, string][] = [
  ['date', 'Date'], ['libelle', 'Libellé'], ['montant', 'Montant'], ['debit', 'Débit'], ['credit', 'Crédit'], ['frais', 'Frais'], ['solde', 'Solde'], ['etat', 'État'], ['devise', 'Devise'],
]

function Preview({ name, text, categories, onClose, onImported }: { name: string; text: string; categories: string[]; onClose: () => void; onImported: (month: string) => void }) {
  const { db, update } = useDb()
  const f = db.finances
  const profiles = profilesOf(f)
  const [profileId, setProfileId] = useState(() => profiles.find((p) => name.toLowerCase().includes(p.id))?.id ?? 'generique')
  const profile = profiles.find((p) => p.id === profileId)!
  const [account, setAccount] = useState('')
  const [newName, setNewName] = useState('')
  const [newKind, setNewKind] = useState<'courant' | 'epargne'>('courant')
  const [checked, setChecked] = useState<Record<number, boolean>>({})
  const [edits, setEdits] = useState<Record<number, string>>({})
  const [useBalance, setUseBalance] = useState(false)

  const parsed = parseStatement(text, profile)
  const list = importRows(f, parsed.rows, account === 'new' ? '' : account).map((r) => ({ ...r, category: edits[r.line] ?? r.category, on: !r.error && (checked[r.line] ?? (!r.duplicate && !r.ambiguous && !!r.label)) }))
  const selected = list.filter((r) => r.on)
  const withBalance = list.filter((r) => r.solde !== null && !r.error)
  const newest = withBalance.reduce((d, r) => (r.date > d ? r.date : d), '')
  // Certaines banques listent du plus récent au plus ancien, d’autres l’inverse.
  const descending = withBalance.length > 1 && withBalance[0].date > withBalance[withBalance.length - 1].date
  const onNewest = withBalance.filter((r) => r.date === newest)
  const balance = onNewest.length ? onNewest[descending ? 0 : onNewest.length - 1].solde : null
  const ready = !!account && (account !== 'new' || !!newName.trim())
  const sum = (credit: boolean) => selected.filter((r) => r.amount > 0 === credit).reduce((s, r) => s + Math.abs(r.amount), 0)

  const setColumn = (key: keyof BankProfile, value: string | boolean) => {
    update((d) => ({ ...d, finances: { ...d.finances, profiles: { ...d.finances.profiles, [profile.id]: { ...d.finances.profiles?.[profile.id], [key]: value } } } }))
    setChecked({})
    setEdits({})
  }

  const confirm = () => {
    const accountId = account === 'new' ? uid() : account
    const added: Transaction[] = selected.map((r) => {
      const credit = r.amount > 0
      return { id: uid(), date: r.date, label: r.label, amount: Math.abs(r.amount), credit, account: accountId, category: r.category, ...(edits[r.line] ? { manual: true } : {}), type: r.category === SAVINGS && !credit ? 'epargne' : credit ? 'revenu' : 'depense' }
    })
    update((d) => {
      let accounts = account === 'new' ? [...d.finances.accounts, { id: accountId, name: newName.trim(), amount: 0, risky: false, ...(newKind === 'courant' ? { kind: 'courant' as const } : {}) }] : d.finances.accounts
      if (useBalance && balance !== null) accounts = accounts.map((a) => (a.id !== accountId ? a : positionsOf(d.finances, a.id).length ? { ...a, cash: balance } : { ...a, amount: balance }))
      return { ...d, finances: { ...d.finances, accounts, transactions: markTransfers([...d.finances.transactions, ...added], accounts) } }
    })
    if (added.length) onImported(added.map((r) => r.date.slice(0, 7)).sort().pop()!)
    onClose()
  }

  return (
    <Modal open wide title="Importer un relevé" onClose={onClose}>
      <p className="muted text-sm">
        {name} · {list.length} ligne(s) · {list.filter((r) => r.duplicate).length} déjà présente(s), décochée(s) · {list.filter((r) => r.error).length} écartée(s)
        <br />Sélection : {fmt(sum(false), 2)} € de sorties, {fmt(sum(true), 2)} € d’entrées.
      </p>
      <div className="my-3 flex flex-wrap items-end gap-3">
        <Field label="Banque"><select className={inputCls} value={profileId} onChange={(e) => { setProfileId(e.target.value); setChecked({}); setEdits({}) }}>{profiles.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}</select></Field>
        <Field label="Compte concerné">
          <select className={inputCls} value={account} onChange={(e) => { setAccount(e.target.value); setChecked({}) }}>
            <option value="">Choisir…</option>
            {f.accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
            <option value="new">Nouveau compte…</option>
          </select>
        </Field>
        {account === 'new' && <Field label="Nom du compte"><input className={inputCls} value={newName} onChange={(e) => setNewName(e.target.value)} maxLength={60} /></Field>}
        {account === 'new' && <Field label="Type"><select className={inputCls} value={newKind} onChange={(e) => setNewKind(e.target.value as 'courant' | 'epargne')}><option value="courant">Compte courant</option><option value="epargne">Épargne / livret</option></select></Field>}
      </div>
      <details className="mb-3 rounded-2xl border border-[color:var(--border-soft)] p-3 text-sm">
        <summary className="cursor-pointer font-medium">Colonnes du profil {profile.label}</summary>
        <p className="muted my-1 text-xs">Nom de colonne (variantes séparées par |) ou numéro. En-têtes lus : {parsed.headers.filter(Boolean).join(', ') || 'aucun'}.</p>
        <label className="my-1 flex items-center gap-2"><input type="checkbox" checked={profile.header} onChange={(e) => setColumn('header', e.target.checked)} /> Le fichier a une ligne d’en-têtes</label>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {COLUMNS.map(([key, label]) => <Field key={key} label={label}><input className={inputCls} value={String(profile[key])} onChange={(e) => setColumn(key, e.target.value)} /></Field>)}
        </div>
      </details>
      {balance !== null && (
        <label className="mb-2 flex items-center gap-2 text-sm"><input type="checkbox" checked={useBalance} onChange={(e) => setUseBalance(e.target.checked)} /> Mettre le solde du compte à {fmt(balance, 2)} € (au {fmtFull(newest)})</label>
      )}
      <div className="overflow-x-auto">
        <table className="w-full min-w-[38rem] text-sm">
          <thead className="muted text-left text-xs"><tr><th /><th>Date</th><th>Libellé</th><th className="text-right">Montant</th><th className="pl-2">Catégorie</th></tr></thead>
          <tbody>
            {list.map((r) => (
              <tr key={r.line} className={`border-t border-[color:var(--border-soft)] align-top ${r.on ? '' : 'opacity-60'}`}>
                <td className="pt-2 pr-2"><input type="checkbox" aria-label={`Importer la ligne ${r.line}`} checked={r.on} disabled={!!r.error} onChange={(e) => setChecked({ ...checked, [r.line]: e.target.checked })} /></td>
                <td className="py-1.5 pr-2 whitespace-nowrap">{r.error ? r.date || '—' : fmtFull(r.date)}</td>
                <td className="py-1.5 pr-2 break-words">
                  {r.label || <span className="muted">Sans libellé : coche la ligne seulement si c’est bien une opération.</span>}
                  {r.duplicate && <span className="block text-xs text-amber-600">Déjà présente</span>}
                  {!r.error && r.ambiguous && <span className="block text-xs text-amber-600">Montant ambigu : coche la ligne s’il est juste.</span>}
                  {r.error && <span className="block text-xs text-rose-600">{r.error}</span>}
                </td>
                <td className="py-1.5 text-right font-medium whitespace-nowrap">{r.error ? '—' : `${fmt(r.amount, 2)} €`}</td>
                <td className="py-1 pl-2"><select className={inputCls} aria-label={`Catégorie de la ligne ${r.line}`} value={r.category} disabled={!!r.error} onChange={(e) => setEdits({ ...edits, [r.line]: e.target.value })}>{[...new Set([...categories, ...ALL_CATEGORIES])].map((c) => <option key={c}>{c}</option>)}</select></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!ready && <p className="mt-2 text-sm text-amber-600">Choisis le compte : il sert à repérer les doublons et les virements entre tes comptes.</p>}
      <div className="mt-4 flex justify-end gap-2">
        <Btn onClick={onClose}>Annuler</Btn>
        <Btn variant="primary" disabled={!ready || (!selected.length && !useBalance)} onClick={confirm}>Importer {selected.length} opération{selected.length > 1 ? 's' : ''}</Btn>
      </div>
    </Modal>
  )
}

export default function BankImport({ categories, onImported }: { categories: string[]; onImported: (month: string) => void }) {
  const input = useRef<HTMLInputElement>(null)
  const [file, setFile] = useState<{ name: string; text: string } | null>(null)
  const [error, setError] = useState('')
  const read = async (chosen?: File) => {
    if (!chosen) return
    setError('')
    if (chosen.size > 2_000_000) return setError('Fichier trop volumineux (2 Mo maximum).')
    const text = decodeText(await chosen.arrayBuffer())
    const lines = text.split(/\r?\n/).filter((l) => l.trim()).length
    if (!lines) return setError('Aucune ligne trouvée dans ce fichier.')
    if (lines > 3000) return setError('Plus de 3 000 lignes : découpe le fichier.')
    setFile({ name: chosen.name, text })
  }
  return (
    <>
      <Btn onClick={() => input.current?.click()}><FileUp size={14} /> Relevé CSV</Btn>
      <input ref={input} type="file" accept=".csv,.tsv,.txt,text/csv" className="hidden" onChange={(e) => { void read(e.target.files?.[0]); e.target.value = '' }} />
      {error && <span role="alert" className="ml-2 text-xs text-rose-600">{error}</span>}
      {file && <Preview name={file.name} text={file.text} categories={categories} onClose={() => setFile(null)} onImported={onImported} />}
    </>
  )
}
