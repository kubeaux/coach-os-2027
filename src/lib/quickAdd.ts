// Ajout rapide : « Séance Push demain 18h #sport » → titre, date, moment, pilier, XP. Local et déterministe.
// Utilisé par QuestsTab. Les motifs évitent \b : il coupe mal à côté des lettres accentuées.
import type { DayPeriod, Pillar } from '../types'
import { addDays, weekdayOf } from './dates'

export interface Parsed {
  title: string
  dueDate?: string
  dueTime?: string
  period: DayPeriod
  pillar: Pillar
  xpReward: number
}

const START = '(?<![\\p{L}\\p{N}])'
const END = '(?![\\p{L}\\p{N}])'
const re = (body: string) => new RegExp(START + '(?:' + body + ')' + END, 'iu')
const plain = (s: string) => s.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '')
const pad = (n: number) => String(n).padStart(2, '0')

const DAYS = ['lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche']
const TAGS: Record<string, Pillar> = {
  sport: 'corps', corps: 'corps', muscu: 'corps', nutrition: 'nutrition', repas: 'nutrition', acting: 'acting', theatre: 'acting', jeu: 'acting',
  contenu: 'contenu', video: 'contenu', etudes: 'etudes', cours: 'etudes', alternance: 'etudes', finances: 'finances', argent: 'finances', vie: 'vie',
}
const KEYWORDS: [RegExp, Pillar, number][] = [
  // Ancrés en début de mot : « contrôle » n'est pas « rôle », « courses » n'est pas « cours ».
  [/(?<![a-z])(?:seance|muscu|push|pull|legs|upper|lower|courir|footing|cardio|mobilite|etirement)/, 'corps', 30],
  [/(?<![a-z])(?:monologue|scene|audition|casting|self.?tape|texte|role|theatre|florent)/, 'acting', 30],
  [/(?<![a-z])(?:video|montage|publier|post|reel|script|tournage)/, 'contenu', 20],
  [/(?<![a-z])(?:revis|cours(?![a-z])|memoire|partiel|exam|alternance|rendu|lire|lecture)/, 'etudes', 20],
  [/(?<![a-z])(?:budget|depense|facture|loyer|banque|impot|epargne)/, 'finances', 10],
  [/(?<![a-z])(?:repas|meal|courses|cuisiner|proteine|gamelle)/, 'nutrition', 10],
]
const DEFAULT_XP: Record<Pillar, number> = { corps: 30, acting: 30, contenu: 20, etudes: 20, finances: 10, nutrition: 10, vie: 10 }

export function parseQuickAdd(input: string, today: string): Parsed {
  let text = ` ${input} `
  const take = (pattern: string): RegExpExecArray | null => {
    const m = re(pattern).exec(text)
    if (m) text = `${text.slice(0, m.index)} ${text.slice(m.index + m[0].length)}`
    return m
  }

  let pillar: Pillar | undefined
  text = text.replace(/#(\p{L}+)/gu, (all, tag: string) => {
    const p = TAGS[plain(tag)]
    if (!p) return all
    pillar ??= p
    return ''
  })

  let dueDate: string | undefined
  let slash: RegExpExecArray | null
  if (take('apr[eè]s[- ]demain')) dueDate = addDays(today, 2)
  else if (take('demain')) dueDate = addDays(today, 1)
  else if (take('aujourd[’\']?hui|ce jour')) dueDate = today
  else if ((slash = take('dans (\\d{1,3}) jours?'))) dueDate = addDays(today, Number(slash[1]))
  else if ((slash = take('(?:le )?(\\d{1,2})/(\\d{1,2})(?:/(\\d{4}))?'))) {
    const [, d, m, y] = slash
    if (Number(m) >= 1 && Number(m) <= 12 && Number(d) >= 1 && Number(d) <= 31) {
      const year = Number(y ?? today.slice(0, 4))
      let date = `${year}-${pad(Number(m))}-${pad(Number(d))}`
      if (!y && date < today) date = `${year + 1}-${pad(Number(m))}-${pad(Number(d))}`
      dueDate = date
    }
  } else {
    const day = take(`(${DAYS.join('|')})(?: prochain)?`)
    if (day) {
      const diff = (DAYS.indexOf(day[1].toLowerCase()) + 1 - weekdayOf(today) + 7) % 7
      dueDate = addDays(today, diff || 7)
    }
  }

  let period: DayPeriod | undefined
  let dueTime: string | undefined
  const hour = take('(?:à )?([01]?\\d|2[0-3]) ?(?:h|:) ?([0-5]\\d)?')
  if (hour) {
    const h = Number(hour[1])
    dueTime = `${pad(h)}:${hour[2] ?? '00'}`
    period = h < 12 ? 'matin' : h < 18 ? 'aprem' : 'soir'
  }
  const word = take('(?:ce |cet |cette |dans (?:le |l[’\'])?)?(matin[ée]?e?|midi|apr[eè]s[- ]?midi|aprem|soir[ée]?e?)')
  if (word) {
    const w = plain(word[1])
    // Un moment écrit en toutes lettres l'emporte sur l'heure.
    period = w.startsWith('matin') ? 'matin' : w.startsWith('soir') ? 'soir' : 'aprem'
  }
  if (period && !dueDate) dueDate = today

  const title = text.replace(/\s+/g, ' ').replace(/^[\s,–-]+|[\s,–-]+$/g, '')
  const hit = KEYWORDS.find(([k]) => k.test(plain(title)))
  pillar ??= hit?.[1] ?? 'vie'
  return {
    title: title ? title[0].toUpperCase() + title.slice(1) : '',
    dueDate,
    dueTime,
    period: period ?? 'matin',
    pillar,
    xpReward: hit && hit[1] === pillar ? hit[2] : DEFAULT_XP[pillar],
  }
}
