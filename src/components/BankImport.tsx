// Finances : import d'un relevé bancaire CSV avec aperçu. Rien n'est enregistré avant la validation.
import { useRef, useState } from 'react'
import { FileUp } from 'lucide-react'
import type { Transaction } from '../types'
import { useDb } from '../lib/store'
import { fmtFull } from '../lib/dates'
import { fmt, uid } from '../lib/calc'
import { bankRows, decodeText, guessBankMapping, parseBankCsv, type BankMapping, type ParsedCsv } from '../lib/csv'
import { Btn, Field, Modal, inputCls } from './ui'

const COLUMNS: [keyof BankMapping, string][] = [['date', 'Date'], ['label', 'Libellé'], ['amount', 'Montant'], ['category', 'Catégorie']]
const TYPES: [Transaction['type'], string][] = [['depense', 'Dépense'], ['revenu', 'Revenu'], ['epargne', 'Épargne']]

function Preview({ name, csv, categories, onClose, onImported }: { name: string; csv: ParsedCsv; categories: string[]; onClose: () => void; onImported: (month: string) => void }) {
  const { db, update } = useDb()
  const [map, setMap] = useState(() => guessBankMapping(csv.headers))
  const [positiveIs, setPositiveIs] = useState<'depense' | 'revenu'>('depense')
  const [checked, setChecked] = useState<Record<number, boolean>>({})
  const [edits, setEdits] = useState<Record<number, { type?: Transaction['type']; category?: string }>>({})

  const ready = map.date >= 0 && map.label >= 0 && (map.amount >= 0 || map.debit >= 0 || map.credit >= 0)
  const { rows, hasNegative } = bankRows(csv, map, positiveIs, db.finances.transactions, categories)
  const list = ready ? rows.map((r) => ({ ...r, ...edits[r.line], on: !r.error && (checked[r.line] ?? (!r.duplicate && !r.ambiguous)) })) : []
  const selected = list.filter((r) => r.on)
  const total = (type: Transaction['type']) => selected.filter((r) => r.type === type).reduce((s, r) => s + r.amount, 0)

  const confirm = () => {
    const added: Transaction[] = selected.map((r) => ({ id: uid(), date: r.date, label: r.label, amount: r.amount, type: r.type, category: r.category }))
    update((d) => ({ ...d, finances: { ...d.finances, transactions: [...d.finances.transactions, ...added] } }))
    onImported(added.map((r) => r.date.slice(0, 7)).sort().pop()!)
    onClose()
  }

  return (
    <Modal open wide title="Importer un relevé" onClose={onClose}>
      <p className="muted text-sm">
        {name} · {csv.rows.length} ligne(s) · {list.filter((r) => r.duplicate).length} déjà présente(s), décochée(s) · {list.filter((r) => r.error).length} illisible(s)
        <br />Sélection : {fmt(total('depense'), 2)} € de dépenses, {fmt(total('revenu'), 2)} € de revenus. Les soldes de tes comptes ne changent pas.
      </p>
      <div className="my-3 flex flex-wrap items-end gap-3">
        {COLUMNS.map(([key, label]) => (
          <Field key={key} label={`Colonne ${label}`}>
            <select className={inputCls} value={map[key]} onChange={(e) => { setMap({ ...map, [key]: Number(e.target.value) }); setChecked({}); setEdits({}) }}>
              <option value={-1}>{key === 'amount' && (map.debit >= 0 || map.credit >= 0) ? 'Débit / Crédit' : '—'}</option>
              {csv.headers.map((h, i) => <option key={i} value={i}>{h || `Colonne ${i + 1}`}</option>)}
            </select>
          </Field>
        ))}
        {ready && !hasNegative && (
          <Field label="Aucun montant négatif : ce sont des">
            <select className={inputCls} value={positiveIs} onChange={(e) => { setPositiveIs(e.target.value as 'depense' | 'revenu'); setEdits({}) }}><option value="depense">Dépenses</option><option value="revenu">Revenus</option></select>
          </Field>
        )}
      </div>
      {!ready ? <p className="py-4 text-center text-sm text-amber-600">Choisis les colonnes Date, Libellé et Montant.</p> : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[42rem] text-sm">
            <thead className="muted text-left text-xs"><tr><th /><th>Date</th><th>Libellé</th><th className="text-right">Montant</th><th className="pl-3">Type</th><th className="pl-2">Catégorie</th></tr></thead>
            <tbody>
              {list.map((r) => (
                <tr key={r.line} className={`border-t border-[color:var(--border-soft)] align-top ${r.on ? '' : 'opacity-60'}`}>
                  <td className="pt-2 pr-2"><input type="checkbox" aria-label={`Importer la ligne ${r.line}`} checked={r.on} disabled={!!r.error} onChange={(e) => setChecked({ ...checked, [r.line]: e.target.checked })} /></td>
                  <td className="py-1.5 pr-2 whitespace-nowrap">{r.error ? r.date || '—' : fmtFull(r.date)}</td>
                  <td className="py-1.5 pr-2 break-words">
                    {r.label || <span className="muted">Sans libellé</span>}
                    {r.duplicate && <span className="block text-xs text-amber-600">Déjà présente</span>}
                    {!r.error && r.ambiguous && <span className="block text-xs text-amber-600">Montant ambigu, lu comme {fmt(r.amount, 2)} €. Coche la ligne si c’est juste.</span>}
                    {r.error && <span className="block text-xs text-rose-600">{r.error}</span>}
                    {!r.error && r.unknownCategory && <span className="muted block text-xs">Catégorie inconnue : « {r.unknownCategory} »</span>}
                  </td>
                  <td className="py-1.5 text-right font-medium whitespace-nowrap">{r.error ? '—' : `${fmt(r.amount, 2)} €`}</td>
                  <td className="py-1 pl-3"><select className={inputCls} aria-label={`Type de la ligne ${r.line}`} value={r.type} disabled={!!r.error} onChange={(e) => setEdits({ ...edits, [r.line]: { ...edits[r.line], type: e.target.value as Transaction['type'] } })}>{TYPES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></td>
                  <td className="py-1 pl-2"><select className={inputCls} aria-label={`Catégorie de la ligne ${r.line}`} value={r.category} disabled={!!r.error} onChange={(e) => setEdits({ ...edits, [r.line]: { ...edits[r.line], category: e.target.value } })}>{categories.map((c) => <option key={c}>{c}</option>)}</select></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <div className="mt-4 flex justify-end gap-2">
        <Btn onClick={onClose}>Annuler</Btn>
        <Btn variant="primary" disabled={!selected.length} onClick={confirm}>Importer {selected.length} opération{selected.length > 1 ? 's' : ''}</Btn>
      </div>
    </Modal>
  )
}

export default function BankImport({ categories, onImported }: { categories: string[]; onImported: (month: string) => void }) {
  const input = useRef<HTMLInputElement>(null)
  const [file, setFile] = useState<{ name: string; csv: ParsedCsv } | null>(null)
  const [error, setError] = useState('')
  const read = async (f?: File) => {
    if (!f) return
    setError('')
    if (f.size > 2_000_000) return setError('Fichier trop volumineux (2 Mo maximum).')
    const csv = parseBankCsv(decodeText(await f.arrayBuffer()))
    if (!csv.rows.length) return setError('Aucune ligne trouvée dans ce fichier.')
    if (csv.rows.length > 3000) return setError('Plus de 3 000 lignes : découpe le fichier.')
    setFile({ name: f.name, csv })
  }
  return (
    <>
      <Btn onClick={() => input.current?.click()}><FileUp size={14} /> Relevé CSV</Btn>
      <input ref={input} type="file" accept=".csv,.tsv,.txt,text/csv" className="hidden" onChange={(e) => { void read(e.target.files?.[0]); e.target.value = '' }} />
      {error && <span role="alert" className="ml-2 text-xs text-rose-600">{error}</span>}
      {file && <Preview name={file.name} csv={file.csv} categories={categories} onClose={() => setFile(null)} onImported={onImported} />}
    </>
  )
}
