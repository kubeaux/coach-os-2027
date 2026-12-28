// Dates au format local « AAAA-MM-JJ » (jamais d'UTC pour éviter les décalages d'un jour).

export const MONTHS = ['Janvier', 'Février', 'Mars', 'Avril', 'Mai', 'Juin', 'Juillet', 'Août', 'Septembre', 'Octobre', 'Novembre', 'Décembre']
export const MONTHS_SHORT = ['Jan', 'Fév', 'Mar', 'Avr', 'Mai', 'Juin', 'Juil', 'Août', 'Sep', 'Oct', 'Nov', 'Déc']
export const WEEKDAYS = ['Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi', 'Dimanche']

const pad = (n: number) => String(n).padStart(2, '0')

export function toStr(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

export function todayStr(): string {
  return toStr(new Date())
}

/** Date locale à midi (évite les soucis d'heure d'été). */
export function parse(s: string): Date {
  const [y, m, d] = s.split('-').map(Number)
  return new Date(y, (m || 1) - 1, d || 1, 12, 0, 0)
}

export function addDays(s: string, n: number): string {
  const d = parse(s)
  d.setDate(d.getDate() + n)
  return toStr(d)
}

/** Nombre de jours entre a et b (b - a). */
export function diffDays(a: string, b: string): number {
  const [ya, ma, da] = a.split('-').map(Number)
  const [yb, mb, db] = b.split('-').map(Number)
  return Math.round((Date.UTC(yb, mb - 1, db) - Date.UTC(ya, ma - 1, da)) / 86400000)
}

/** 1 = lundi … 7 = dimanche */
export function weekdayOf(s: string): number {
  const g = parse(s).getDay()
  return g === 0 ? 7 : g
}

export function range(from: string, to: string): string[] {
  const out: string[] = []
  const n = diffDays(from, to)
  for (let i = 0; i <= n; i++) out.push(addDays(from, i))
  return out
}

export function fmtLong(s: string): string {
  const d = parse(s)
  return `${WEEKDAYS[weekdayOf(s) - 1].toLowerCase()} ${d.getDate()} ${MONTHS[d.getMonth()].toLowerCase()}`
}

export function fmtShort(s: string): string {
  const [, m, d] = s.split('-')
  return `${d}/${m}`
}

export function fmtFull(s: string): string {
  const [y, m, d] = s.split('-')
  return `${d}/${m}/${y}`
}

export function daysInMonth(year: number, month0: number): number {
  return new Date(year, month0 + 1, 0).getDate()
}

export function fmtTime(sec: number): string {
  const s = Math.max(0, Math.round(sec))
  return `${Math.floor(s / 60)}:${pad(s % 60)}`
}
