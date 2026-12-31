// Garde-robe : tenue du jour, dressing et wishlist. Aucune photo obligatoire, aucun essayage par IA.
import { useEffect, useMemo, useState } from 'react'
import { Download, RefreshCw, Shirt, Upload, X } from 'lucide-react'
import type { Piece, Wardrobe as WardrobeData, WardrobeContext, WardrobeDay, WearFeedback, WearGroup, WeatherData } from '../types'
import { useDb } from '../lib/store'
import { diffDays, fmtShort, todayStr } from '../lib/dates'
import { fetchInventory, fetchStyle, fetchWeather, uploadImage } from '../lib/api'
import { COUPES, REGISTRES, ROLES, SAISONS, applyStyle, parseStyle, styleOf, type StyleFile } from '../lib/wardrobeStyle'
import { uid } from '../lib/calc'
import {
  CATEGORIES, CONTEXTS, FEEDBACKS, GROUPS, REJECT_REASONS, STATUSES, rejectOutfit, dayOf, emptyPiece, feedbackFix, loggedDays, logWear, mergeInventory, parseInventory, propose, slug, sortedWishlist,
  summarizeWeather, toYaml, type InventoryImport, type Outfit,
} from '../lib/wardrobe'
import { Alert, Badge, Bar, Btn, Card, Empty, Field, Modal, NumField, inputCls } from './ui'

type View = 'jour' | 'dressing' | 'wishlist'
const chip = (on: boolean) => `rounded-full border px-3 py-1 text-xs font-medium ${on ? 'border-sky-500 bg-sky-500/15' : 'border-[color:var(--border-soft)]'}`
const toggle = <T,>(list: T[], v: T) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v])

function useWardrobe() {
  const { db, update } = useDb()
  const save = (fn: (w: WardrobeData) => WardrobeData) => update((d) => ({ ...d, wardrobe: fn(d.wardrobe) }))
  const patch = (id: string, p: Partial<Piece>) => save((w) => ({ ...w, pieces: w.pieces.map((x) => (x.id === id ? { ...x, ...p } : x)) }))
  return { db, w: db.wardrobe, save, patch }
}

// ---------- Aujourd'hui ----------
function Today() {
  const { db, w, save, patch } = useWardrobe()
  const today = todayStr()
  const day = dayOf(db, today)
  const [weather, setWeather] = useState<WeatherData | null>(null)
  const [error, setError] = useState('')
  const [open, setOpen] = useState<string | null>(null)
  const [groups, setGroups] = useState<WearGroup[]>([])
  const [feedback, setFeedback] = useState<WearFeedback[]>([])
  const [photo, setPhoto] = useState<string | undefined>()
  const [rejecting, setRejecting] = useState<string | null>(null)
  const rejected = w.rejectedCombos ?? []
  // Le calcul parcourt toutes les combinaisons : il n'est refait que si la base change.
  const { outfits, bloquePluie, alertes } = useMemo(() => propose(db, today), [db, today])
  const setDay = (p: Partial<WardrobeDay>) => save((x) => ({ ...x, jour: { ...day, ...p, date: today } }))

  const load = () => fetchWeather().then((d) => { setWeather(d); setError('') }).catch((e: Error) => setError(e.message))
  useEffect(() => { void load() }, [])
  // La météo du service remplit la journée ; une saisie manuelle n'est jamais écrasée.
  const summary = weather ? summarizeWeather(w, weather, day.contextes) : null
  useEffect(() => {
    if (!summary || day.source === 'manuel' || weather!.date !== today) return
    if (day.pluie === summary.pluie && day.ressentieMin === summary.ressentieMin) return
    setDay({ pluie: summary.pluie, ressentieMin: summary.ressentieMin, source: 'open-meteo' })
  })
  // Un jour sans tenue pour la pluie est compté une seule fois.
  useEffect(() => {
    // Pluie annulée (erreur de saisie, prévision revue) : le jour n'est plus compté.
    if (day.pluie === false && w.settings.joursBloquesPluie.includes(today)) {
      save((x) => ({ ...x, settings: { ...x.settings, joursBloquesPluie: x.settings.joursBloquesPluie.filter((d) => d !== today) } }))
    } else if (bloquePluie && !w.settings.joursBloquesPluie.includes(today)) {
      save((x) => ({ ...x, settings: { ...x.settings, joursBloquesPluie: [...new Set([...x.settings.joursBloquesPluie, today])] } }))
    }
  })

  const logs = w.wearLogs.filter((l) => l.date === today)
  const start = (o: Outfit) => {
    const existing = logs.find((l) => l.outfitId === o.id)
    setOpen(open === o.id ? null : o.id)
    setGroups(existing?.groupes ?? [...new Set(day.contextes.flatMap((c): WearGroup[] => (c === 'sortie' ? ['amis'] : c === 'salle' ? [] : [c])))])
    setFeedback(existing?.retours ?? [])
    setPhoto(existing?.photoUrl)
  }
  const record = (o: Outfit) => {
    save((x) => logWear(x, { date: today, outfitId: o.id, pieceIds: o.pieces.map((p) => p.id), groupes: groups, retours: feedback, ...(photo ? { photoUrl: photo } : {}), note: '' }))
    setOpen(null)
  }
  const done = loggedDays(w, today)
  const worn = logs.map((l) => ({ log: l, pieces: l.pieceIds.map((id) => w.pieces.find((p) => p.id === id)).filter((p): p is Piece => !!p) }))

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Contexte du jour">
        {CONTEXTS.map((c) => <button key={c.id} aria-pressed={day.contextes.includes(c.id)} className={chip(day.contextes.includes(c.id))} onClick={() => setDay({ contextes: toggle(day.contextes, c.id) })}>{c.label}</button>)}
      </div>
      <div className="flex flex-wrap items-end gap-3 text-sm">
        <Field label="Ressenti le plus froid (°C)"><NumField value={day.ressentieMin ?? undefined} onCommit={(v) => setDay({ ressentieMin: v ?? null, source: 'manuel' })} /></Field>
        <Field label="Pluie sur les trajets">
          <select className={inputCls} value={day.pluie === true ? 'oui' : day.pluie === false ? 'non' : ''} onChange={(e) => setDay({ pluie: e.target.value === '' ? null : e.target.value === 'oui', source: 'manuel' })}>
            <option value="">Inconnue</option><option value="non">Non</option><option value="oui">Oui</option>
          </select>
        </Field>
        <Btn onClick={() => { setDay({ source: undefined }); void load() }}><RefreshCw size={14} /> Météo auto</Btn>
      </div>
      <p className="muted text-xs">
        {day.source === 'manuel' ? 'Saisie à la main.' : summary ? `Trajets : pluie au plus ${summary.pluieMaxPct ?? '?'} % (seuil ${w.settings.seuilPluiePct} %).` : error || 'Météo en cours de chargement…'}
      </p>
      {day.source !== 'manuel' && summary?.averse && (
        <p className="text-xs text-amber-700 dark:text-amber-300">Météo-France prévoit {String(summary.averse.mm).replace('.', ',')} mm vers {Number(summary.averse.heure.slice(0, 2))} h : passe « Pluie » sur Oui si besoin.</p>
      )}
      {alertes.map((a) => <Alert key={a} tone={/pluie|sac/i.test(a) ? 'amber' : 'blue'}>{a}</Alert>)}

      <ul className="grid gap-3 lg:grid-cols-3">
        {outfits.map((o, i) => (
          <li key={o.id} className="rounded-2xl border border-[color:var(--border-soft)] p-3">
            <div className="flex items-center justify-between"><span className="font-editorial text-2xl">{'ABC'[i]}</span>{logs.some((l) => l.outfitId === o.id) && <Badge tone="green">Portée</Badge>}</div>
            <ul className="mt-1 text-sm">{o.pieces.map((p) => <li key={p.id}>{p.nom}</li>)}</ul>
            <p className="muted mt-1 text-xs">{o.raison}</p>
            <div className="mt-2 flex flex-wrap gap-2">
              <Btn variant="soft" onClick={() => start(o)}>Portée</Btn>
              <Btn variant="ghost" aria-expanded={rejecting === o.id} onClick={() => setRejecting(rejecting === o.id ? null : o.id)}>Pas mon style</Btn>
            </div>
            {rejecting === o.id && (
              <div className="mt-2 flex flex-wrap gap-1.5" role="group" aria-label="Pourquoi">
                {REJECT_REASONS.map(([id, label]) => <button key={id} className={chip(false)} onClick={() => { save((x) => rejectOutfit(x, o, today, id)); setRejecting(null); setOpen(null) }}>{label}</button>)}
              </div>
            )}
            {open === o.id && (
              <div className="mt-2 space-y-2">
                <div className="flex flex-wrap gap-1.5" role="group" aria-label="Devant qui">{GROUPS.map((g) => <button key={g} aria-pressed={groups.includes(g)} className={chip(groups.includes(g))} onClick={() => setGroups(toggle(groups, g))}>{g}</button>)}</div>
                <div className="flex flex-wrap gap-1.5" role="group" aria-label="Retours">{FEEDBACKS.map((f) => <button key={f.id} aria-pressed={feedback.includes(f.id)} className={chip(feedback.includes(f.id))} onClick={() => setFeedback(toggle(feedback, f.id))}>{f.label}</button>)}</div>
                <label className="muted block text-xs">Photo (facultative)
                  <input type="file" accept="image/*" className="mt-1 block text-xs" onChange={(e) => { const f = e.target.files?.[0]; if (f) void uploadImage('photo', f).then(setPhoto).catch((x: Error) => setError(x.message)) }} />
                </label>
                <Btn variant="primary" onClick={() => record(o)}>Enregistrer</Btn>
              </div>
            )}
          </li>
        ))}
      </ul>

      {rejected.length > 0 && (
        <p className="muted flex flex-wrap items-center gap-2 text-xs">
          {rejected.length} silhouette{rejected.length > 1 ? 's' : ''} écartée{rejected.length > 1 ? 's' : ''}.
          <Btn variant="ghost" onClick={() => save((x) => ({ ...x, rejectedCombos: (x.rejectedCombos ?? []).slice(0, -1) }))}>Annuler le dernier rejet</Btn>
          <Btn variant="ghost" onClick={() => save((x) => ({ ...x, rejectedCombos: [] }))}>Tout réautoriser</Btn>
        </p>
      )}

      {worn.map(({ log, pieces }) => {
        const fixes = log.retours.flatMap((r) => pieces.map((p) => ({ p, fix: feedbackFix(p, r), r }))).filter((x) => x.fix && Object.entries(x.fix.patch).some(([k, v]) => x.p[k as keyof Piece] !== v))
        if (!fixes.length) return null
        return (
          <details key={log.outfitId} className="text-sm">
            <summary className="cursor-pointer font-semibold">Ajuster une pièce d’après tes retours</summary>
            <div className="mt-1 flex flex-wrap gap-1.5">
              {fixes.map(({ p, fix, r }) => <Btn key={`${p.id}-${r}`} onClick={() => patch(p.id, fix!.patch)}>{p.nom} : {fix!.label}</Btn>)}
            </div>
          </details>
        )
      })}

      <div>
        <p className="muted mb-1 text-xs">Suivi sur 4 semaines : {done} jour{done > 1 ? 's' : ''} sur 28.</p>
        <Bar value={done} max={28} tone="blue" />
      </div>
      {weather && <p className="muted text-[11px]">Données météo : <a className="underline" href="https://open-meteo.com/" target="_blank" rel="noreferrer">Open-Meteo.com</a> (CC BY 4.0). Température et pluie : Météo-France ; probabilité de pluie : modèle par défaut.</p>}
    </div>
  )
}

// ---------- Dressing ----------
function ImportModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { w, save } = useWardrobe()
  const [text, setText] = useState('')
  const [parsed, setParsed] = useState<InventoryImport | null>(null)
  const [error, setError] = useState('')
  const close = () => { setText(''); setParsed(null); setError(''); onClose() }
  const preview = parsed ? mergeInventory(w, parsed) : null
  return (
    <Modal open={open} title="Importer un inventaire Markdown" onClose={close} wide>
      <textarea className={`${inputCls} font-mono !text-xs`} rows={8} aria-label="Inventaire Markdown" placeholder={'## Hauts\n- T-shirt exemple bleu (x2)\n## Chaussures\n- Baskets exemple blanches'} value={text} onChange={(e) => { setText(e.target.value); setParsed(null) }} />
      <div className="mt-2 flex flex-wrap gap-2">
        <Btn variant="primary" disabled={!text.trim()} onClick={() => setParsed(parseInventory(text))}>Aperçu</Btn>
        <Btn onClick={() => fetchInventory().then((t) => { setText(t); setParsed(parseInventory(t)); setError('') }).catch((e: Error) => setError(e.message))}>Lire le fichier de ce Mac</Btn>
      </div>
      {error && <Alert tone="red" className="mt-2">{error}</Alert>}
      {parsed && preview && (
        <div className="mt-3 space-y-2 text-sm">
          <p>{parsed.pieces.length} pièce(s) lue(s), dont <b>{preview.added} nouvelle(s)</b> ; {parsed.wishlist.length} manque(s). Les pièces déjà là gardent tes modifications.</p>
          {!!preview.missing.length && <Alert tone="amber">Absentes du fichier, conservées : {preview.missing.join(', ')}.</Alert>}
          {!!parsed.ignored.length && <Alert tone="amber">Lignes non reconnues ({parsed.ignored.length}) : {parsed.ignored.join(' · ')}</Alert>}
          <ul className="max-h-48 overflow-auto text-xs">{parsed.pieces.map((p) => <li key={p.id}>{p.nom} <span className="muted">· {p.categorie}{p.aVerifier.length ? ` · ${p.aVerifier.join(', ')}` : ''}</span></li>)}</ul>
          <Btn variant="primary" onClick={() => { save((x) => mergeInventory(x, parsed).wardrobe); close() }}>Importer</Btn>
        </div>
      )}
    </Modal>
  )
}

function StyleModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { w, save } = useWardrobe()
  const [style, setStyle] = useState<StyleFile | null>(null)
  const [error, setError] = useState('')
  const close = () => { setStyle(null); setError(''); onClose() }
  const preview = style ? applyStyle(w, style) : null
  return (
    <Modal open={open} title="Formules et style" onClose={close} wide>
      <p className="muted text-sm">Lit data/wardrobe-style.yaml sur ce Mac : corrections de pièces, formules et favoris. Les corrections remplacent les champs de style des pièces visées ; tes retouches faites ensuite dans le Dressing restent.</p>
      <Btn variant="primary" className="mt-2" onClick={() => fetchStyle().then((d) => { setStyle(parseStyle(d)); setError('') }).catch((e: Error) => setError(e.message))}>Lire le fichier de ce Mac</Btn>
      {error && <Alert tone="red" className="mt-2">{error}</Alert>}
      {style && preview && (
        <div className="mt-3 space-y-2 text-sm">
          <p>{style.overrides.length} correction(s), {style.templates.length} formule(s), {style.favorites.length} favori(s).</p>
          {!!style.errors.length && <Alert tone="amber">{style.errors.join(' · ')}</Alert>}
          {preview.matches.some((m) => !m.noms.length) && <Alert tone="amber">Aucune pièce pour : {preview.matches.filter((m) => !m.noms.length).map((m) => m.piece).join(', ')}.</Alert>}
          <ul className="max-h-48 overflow-auto text-xs">{preview.matches.filter((m) => m.noms.length).map((m, i) => <li key={i}>« {m.piece} » <span className="muted">→ {m.noms.length} : {m.noms.join(', ')}</span></li>)}</ul>
          <Btn variant="primary" onClick={() => { save((x) => applyStyle(x, style).wardrobe); close() }}>Appliquer</Btn>
        </div>
      )}
    </Modal>
  )
}

function PieceRow({ p }: { p: Piece }) {
  const { w, save, patch } = useWardrobe()
  const select = <K extends keyof Piece>(label: string, key: K, options: [string, string, Piece[K]][]) => (
    <Field label={label}>
      <select className={inputCls} value={options.find((o) => o[2] === p[key])?.[0] ?? ''} onChange={(e) => patch(p.id, { [key]: options.find((o) => o[0] === e.target.value)![2] })}>
        {options.map(([v, text]) => <option key={v} value={v}>{text}</option>)}
      </select>
    </Field>
  )
  const yesNo: [string, string, boolean | 'inconnu'][] = [['inconnu', 'Inconnu', 'inconnu'], ['oui', 'Oui', true], ['non', 'Non', false]]
  const link = (other: string) => save((x) => ({ ...x, pieces: x.pieces.map((y) => (y.id === p.id ? { ...y, incompatibilites: toggle(y.incompatibilites, other) } : y.id === other ? { ...y, incompatibilites: y.incompatibilites.filter((i) => i !== p.id) } : y)) }))
  const auto = styleOf({ ...p, role: undefined, registre: undefined, coupe: undefined, saison: undefined, estAccent: undefined })
  const styled = <K extends 'role' | 'registre' | 'coupe' | 'saison'>(label: string, key: K, options: [NonNullable<Piece[K]>, string][]) => (
    <Field label={label}>
      <select className={inputCls} value={p[key] ?? ''} onChange={(e) => patch(p.id, { [key]: e.target.value || undefined })}>
        <option value="">Auto ({options.find((o) => o[0] === auto[key])?.[1] ?? 'inconnu'})</option>
        {options.map(([v, text]) => <option key={v} value={v}>{text}</option>)}
      </select>
    </Field>
  )
  return (
    <li className="rounded-2xl border border-[color:var(--border-soft)] p-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className={`min-w-0 flex-1 text-sm font-medium ${p.statut === 'actif' ? '' : 'opacity-60'}`}>{p.nom}{p.quantite > 1 ? ` ×${p.quantite}` : ''}</span>
        {p.statut !== 'actif' && <Badge>{STATUSES.find((s) => s.id === p.statut)!.label}</Badge>}
        {p.aVerifier.map((flag) => (
          <button key={flag} title="Confirmé : retirer ce badge" className="flex items-center gap-1 rounded-full border border-amber-500 bg-amber-500/15 px-2 py-0.5 text-[11px]" onClick={() => patch(p.id, { aVerifier: p.aVerifier.filter((x) => x !== flag) })}>
            {flag} <X size={10} />
          </button>
        ))}
      </div>
      <details className="mt-1">
        <summary className="muted cursor-pointer text-xs">Modifier</summary>
        <div className="mt-2 grid gap-2 sm:grid-cols-3">
          {select('Statut', 'statut', STATUSES.map((s) => [s.id, s.label, s.id]))}
          {select('Pluie', 'pluieOk', [['inconnu', 'Inconnu', 'inconnu'], ['oui', 'Résiste', 'oui'], ['non', 'Craint la pluie', 'non']])}
          {select('Bras levés sans gêne', 'brasLevesOk', yesNo)}
          {select('Longueur correcte', 'longueurOk', yesNo)}
          {select('Confort', 'confort', [['ok', 'Correct', 'ok'], ['douloureux', 'Douloureux', 'douloureux']])}
          {select('Catégorie', 'categorie', CATEGORIES.map((c) => [c.id, c.label, c.id]))}
          {styled('Rôle', 'role', ROLES)}
          {styled('Registre', 'registre', REGISTRES)}
          {styled('Coupe', 'coupe', COUPES)}
          {styled('Saison', 'saison', SAISONS)}
          <Field label="Pièce accent (couleur ou motif fort)">
            <select className={inputCls} value={p.estAccent === undefined ? '' : p.estAccent ? 'oui' : 'non'} onChange={(e) => patch(p.id, { estAccent: e.target.value ? e.target.value === 'oui' : undefined })}>
              <option value="">Auto ({auto.accent ? 'oui' : 'non'})</option><option value="oui">Oui</option><option value="non">Non</option>
            </select>
          </Field>
          <Field label="Chaleur (1 à 5)"><NumField value={p.chaleur} onCommit={(v) => { if (v && v >= 1 && v <= 5) patch(p.id, { chaleur: Math.round(v) }) }} /></Field>
          <Field label="Niveau de couche (1 à 4)"><NumField value={p.niveauCouche} onCommit={(v) => { if (v && v >= 1 && v <= 4) patch(p.id, { niveauCouche: Math.round(v) }) }} /></Field>
          <Field label="Quantité"><NumField value={p.quantite} onCommit={(v) => { if (v !== undefined && v >= 0) patch(p.id, { quantite: Math.round(v) }) }} /></Field>
          <Field label="Couleur dominante"><input key={p.couleurDominante} className={inputCls} defaultValue={p.couleurDominante} onBlur={(e) => patch(p.id, { couleurDominante: e.target.value.trim().toLowerCase() })} /></Field>
          <Field label="Ensemble (même nom = portés ensemble)"><input key={p.lieA} className={inputCls} defaultValue={p.lieA} onBlur={(e) => patch(p.id, { lieA: e.target.value.trim() ? slug(e.target.value) : '' })} /></Field>
          <Field label="Jamais avec">
            <select className={inputCls} value="" onChange={(e) => { if (e.target.value) link(e.target.value) }}>
              <option value="">Ajouter…</option>
              {w.pieces.filter((x) => x.id !== p.id && !p.incompatibilites.includes(x.id)).map((x) => <option key={x.id} value={x.id}>{x.nom}</option>)}
            </select>
          </Field>
        </div>
        <div className="mt-2 flex flex-wrap gap-1.5">
          {p.incompatibilites.map((id) => <button key={id} className={chip(true)} onClick={() => link(id)}>Jamais avec {w.pieces.find((x) => x.id === id)?.nom ?? id} ×</button>)}
        </div>
        <div className="mt-2 flex flex-wrap gap-1.5" role="group" aria-label={`Contextes de ${p.nom}`}>
          {CONTEXTS.map((c) => <button key={c.id} aria-pressed={p.contextesAutorises.includes(c.id)} className={chip(p.contextesAutorises.includes(c.id))} onClick={() => patch(p.id, { contextesAutorises: toggle<WardrobeContext>(p.contextesAutorises, c.id) })}>{c.label}</button>)}
        </div>
        <textarea key={p.notes} aria-label={`Notes ${p.nom}`} placeholder="Notes" className={`${inputCls} mt-2`} rows={2} defaultValue={p.notes} onBlur={(e) => e.target.value !== p.notes && patch(p.id, { notes: e.target.value })} />
        <Btn variant="ghost" className="mt-1" onClick={() => window.confirm(`Supprimer « ${p.nom} » de la garde-robe ?`) && save((x) => ({ ...x, pieces: x.pieces.filter((y) => y.id !== p.id) }))}>Supprimer</Btn>
      </details>
    </li>
  )
}

function Dressing() {
  const { w, save } = useWardrobe()
  const today = todayStr()
  const [importing, setImporting] = useState(false)
  const [styling, setStyling] = useState(false)
  const [cat, setCat] = useState('')
  const [status, setStatus] = useState('')
  const [sleeping, setSleeping] = useState(false)
  const [name, setName] = useState('')
  const last = new Map<string, string>()
  for (const l of [...w.wearLogs].sort((a, b) => a.date.localeCompare(b.date))) for (const id of l.pieceIds) last.set(id, l.date)
  const sleeps = (id: string) => !last.has(id) || diffDays(last.get(id)!, today) > 30
  const list = w.pieces.filter((p) => (!cat || p.categorie === cat) && (!status || (status === 'verifier' ? p.aVerifier.length > 0 : p.statut === status)) && (!sleeping || sleeps(p.id)))

  const exportYaml = () => {
    const url = URL.createObjectURL(new Blob([toYaml(w)], { type: 'text/yaml' }))
    const a = document.createElement('a')
    a.href = url
    a.download = 'wardrobe.yaml'
    a.click()
    URL.revokeObjectURL(url)
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        <Btn variant="primary" onClick={() => setImporting(true)}><Upload size={14} /> Importer Markdown</Btn>
        <Btn onClick={() => setStyling(true)} disabled={!w.pieces.length}><Upload size={14} /> Formules et style</Btn>
        <Btn onClick={exportYaml} disabled={!w.pieces.length}><Download size={14} /> Exporter YAML</Btn>
      </div>
      <ImportModal open={importing} onClose={() => setImporting(false)} />
      <StyleModal open={styling} onClose={() => setStyling(false)} />
      <div className="flex flex-wrap items-center gap-2">
        <select aria-label="Catégorie" className={`${inputCls} !w-auto`} value={cat} onChange={(e) => setCat(e.target.value)}>
          <option value="">Toutes les catégories</option>{CATEGORIES.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
        </select>
        <select aria-label="Statut" className={`${inputCls} !w-auto`} value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">Tous les statuts</option><option value="verifier">À vérifier</option>{STATUSES.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
        </select>
        <button aria-pressed={sleeping} className={chip(sleeping)} onClick={() => setSleeping(!sleeping)}>Dort depuis plus de 30 j</button>
        <span className="muted text-xs">{list.length} / {w.pieces.length}</span>
      </div>
      {!w.pieces.length && <Empty>Aucune pièce. Importe ton inventaire ou ajoute une pièce ci-dessous.</Empty>}
      <ul className="space-y-2">{list.map((p) => <PieceRow key={p.id} p={p} />)}</ul>
      <form className="flex gap-2" onSubmit={(e) => {
        e.preventDefault()
        if (!name.trim()) return
        const piece = emptyPiece(name.trim(), (cat || 'haut') as Piece['categorie'])
        save((x) => ({ ...x, pieces: [...x.pieces, x.pieces.some((y) => y.id === piece.id) ? { ...piece, id: `${piece.id}-${uid()}` } : piece] }))
        setName('')
      }}>
        <input className={inputCls} placeholder="Ajouter une pièce (dans la catégorie filtrée)" value={name} onChange={(e) => setName(e.target.value)} />
        <Btn type="submit">Ajouter</Btn>
      </form>
    </div>
  )
}

// ---------- Wishlist & retouches ----------
function Wishlist() {
  const { w, save, patch } = useWardrobe()
  const [name, setName] = useState('')
  const { items, suggestions } = sortedWishlist(w)
  const blocked = w.settings.joursBloquesPluie
  const retouch = w.pieces.filter((p) => p.statut === 'a_retoucher')
  const resale = w.pieces.filter((p) => p.statut === 'a_vendre' || p.statut === 'n_aime_pas')
  const care = w.pieces.filter((p) => p.statut === 'a_entretenir')
  const add = (nom: string, categorieManque = '') =>
    save((x) => ({ ...x, wishlist: [...x.wishlist, { id: `${slug(nom)}-${uid()}`, nom, type: 'achat', priorite: x.wishlist.length + 1, categorieManque, statut: 'ouvert', note: '' }] }))
  const pieces = (title: string, list: Piece[], action: string) => (
    <div>
      <h3 className="muted text-xs font-semibold tracking-widest uppercase">{title} ({list.length})</h3>
      <ul>{list.map((p) => <li key={p.id} className="flex items-center gap-2 py-1 text-sm"><span className="min-w-0 flex-1">{p.nom}</span><Btn variant="ghost" onClick={() => patch(p.id, { statut: 'actif', ...(p.statut === 'a_retoucher' ? { longueurOk: true } : {}) })}>{action}</Btn></li>)}</ul>
    </div>
  )
  return (
    <div className="space-y-4">
      {!!blocked.length && <Alert tone="amber">{blocked.length} jour{blocked.length > 1 ? 's' : ''} bloqué{blocked.length > 1 ? 's' : ''} par la pluie (dernier : {fmtShort(blocked[blocked.length - 1])}).</Alert>}
      <ul className="space-y-1">
        {suggestions.map((s) => <li key={s} className="flex items-center gap-2 text-sm"><span className="flex-1">{s} <span className="muted text-xs">· suggéré par les jours de pluie</span></span><Btn onClick={() => add(s, 'pluie')}>Ajouter</Btn></li>)}
        {items.map((x) => (
          <li key={x.id} className="flex flex-wrap items-center gap-2 text-sm">
            <span className="min-w-0 flex-1">{x.nom}{x.note && <span className="muted block text-xs">{x.note}</span>}</span>
            <Badge>{x.type}</Badge>
            <Btn variant="ghost" onClick={() => save((v) => ({ ...v, wishlist: v.wishlist.map((y) => (y.id === x.id ? { ...y, statut: 'fait' } : y)) }))}>Fait</Btn>
          </li>
        ))}
      </ul>
      <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (name.trim()) { add(name.trim(), /pluie|imperm/i.test(name) ? 'pluie' : ''); setName('') } }}>
        <input className={inputCls} placeholder="Ajouter un manque" value={name} onChange={(e) => setName(e.target.value)} />
        <Btn type="submit">Ajouter</Btn>
      </form>
      <Field label="Budget vêtements mensuel (€, facultatif)"><NumField value={w.settings.budgetMensuelEur ?? undefined} onCommit={(v) => save((x) => ({ ...x, settings: { ...x.settings, budgetMensuelEur: v ?? null } }))} /></Field>
      {pieces('À retoucher', retouch, 'Retouché')}
      {pieces('À entretenir', care, 'Fait')}
      {pieces('Revente possible', resale, 'Je la garde')}
    </div>
  )
}

export default function Wardrobe() {
  const [view, setView] = useState<View>('jour')
  return (
    <Card title="Garde-robe" icon={<Shirt size={20} />}>
      <div className="mb-3 flex flex-wrap gap-1.5" role="group" aria-label="Vue de la garde-robe">
        {([['jour', 'Aujourd’hui'], ['dressing', 'Dressing'], ['wishlist', 'Wishlist & Retouches']] as const).map(([id, label]) => <button key={id} aria-pressed={view === id} className={chip(view === id)} onClick={() => setView(id)}>{label}</button>)}
      </div>
      {view === 'jour' ? <Today /> : view === 'dressing' ? <Dressing /> : <Wishlist />}
    </Card>
  )
}
