// Dossier Classe Libre : pièces exigées à chaque tour, dates, prochaine action, fonds disponibles.
import { isRisky } from './finances'
import type { Db, PieceData } from '../types'
import { diffDays } from './dates'

export interface Piece {
  id: string
  round: 1 | 2 | 3
  name: string
  rule: string
  max: number
  dialogue: boolean
}

export const PIECES: Piece[] = [
  { id: 'scene1', round: 1, name: 'Scène dialoguée', rule: 'Théâtre du 20e ou 21e siècle', max: 180, dialogue: true },
  { id: 'mono1', round: 1, name: 'Monologue', rule: 'Théâtre du 16e à la fin du 19e siècle', max: 120, dialogue: false },
  { id: 'scene2a', round: 2, name: 'Scène classique', rule: 'Scène dialoguée, 16e à la fin du 19e siècle', max: 180, dialogue: true },
  { id: 'scene2b', round: 2, name: 'Scène moderne', rule: 'Théâtre des 20e et 21e siècles ou cinéma français du 20e', max: 180, dialogue: true },
  { id: 'crea', round: 2, name: 'Création personnelle', rule: 'Hors texte théâtral', max: 120, dialogue: false },
  { id: 'mono3', round: 3, name: 'Monologue imposé', rule: 'Transmis après les résultats du 2e tour', max: 180, dialogue: false },
  { id: 'scene3', round: 3, name: 'Scène dialoguée', rule: 'Écrite entre 1564 et 1991, pas de monologue', max: 180, dialogue: true },
]

export const ROUNDS = [
  { n: 1, event: 'p27-e1', title: '1er tour' },
  { n: 2, event: 'p27-e3', title: '2e tour' },
  { n: 3, event: 'p27-e5', title: '3e tour' },
] as const

export const emptyPiece = (): PieceData => ({ text: '', author: '', partner: '', known: false, takes: [] })
export const piece = (db: Db, id: string): PieceData => ({ ...emptyPiece(), ...db.actingLab.dossier[id] })
export const duration = (s: number) => `${Math.floor(s / 60)} min ${String(s % 60).padStart(2, '0')} s`

export interface RoundDate {
  date: string
  confirmed: boolean
  end: string
}

/** Date de convocation saisie, sinon ouverture de la période indicative (null si inconnue). */
export function roundDate(db: Db, n: number): RoundDate | null {
  const confirmed = db.actingLab.rounds[n]
  if (confirmed) return { date: confirmed, confirmed: true, end: confirmed }
  const round = ROUNDS[n - 1]
  const event = db.studies.find((s) => s.id === round.event) ?? db.studies.find((s) => s.title.includes('Classe Libre') && s.title.includes(round.title))
  return event ? { date: event.start ?? event.due, confirmed: false, end: event.due } : null
}

export function countdown(today: string, r: RoundDate | null): string {
  if (!r) return 'Date inconnue'
  const left = diffDays(today, r.date)
  if (left > 0) return `J-${left}`
  if (today > r.end) return 'Passé'
  return r.confirmed ? 'Jour J' : 'Période ouverte'
}

/** Premier tour qui n'est pas encore derrière soi. */
export const currentRound = (db: Db, today: string) =>
  ROUNDS.find((r) => {
    const d = roundDate(db, r.n)
    return !d || d.end >= today
  })

export function nextAction(db: Db, round: number): string {
  const list = PIECES.filter((p) => p.round === round).map((p) => ({ p, data: piece(db, p.id), label: `${p.name.toLowerCase()} (${ROUNDS[round - 1].title})` }))
  const first = (test: (x: (typeof list)[number]) => boolean) => list.find(test)
  const last = (d: PieceData) => d.takes[d.takes.length - 1]
  let x = first(({ data }) => !data.text.trim())
  if (x) return x.p.id === 'mono3' ? 'Noter le monologue imposé dès sa réception' : `Choisir le texte : ${x.label}`
  if ((x = first(({ data }) => !data.known))) return `Apprendre le texte : ${x.label}`
  if ((x = first(({ p, data }) => p.dialogue && !data.partner.trim()))) return `Trouver un ou une partenaire : ${x.label}`
  if ((x = first(({ data }) => !data.takes.length))) return `Filmer une première prise : ${x.label}`
  if ((x = first(({ p, data }) => last(data).seconds > p.max))) return `Tenir la durée : ${x.label}`
  if ((x = first(({ data }) => !last(data).note.trim()))) return `Noter un retour sur la dernière prise : ${x.label}`
  return 'Tout est prêt : filmer une nouvelle prise pour garder le niveau'
}

/** Argent disponible pour la Classe Libre : comptes sans risque, moto non payée retirée. */
export function classeLibreFunds(db: Db): { amount: number; unknown: boolean } {
  const { accounts, motoPaid, motoBudget } = db.finances
  const safe = accounts.filter((a) => !isRisky(db.finances, a) && a.kind !== 'courant').reduce((s, a) => s + a.amount, 0)
  const unknown = !motoPaid && motoBudget === undefined
  return { amount: motoPaid || unknown ? safe : Math.max(0, safe - motoBudget!), unknown }
}
