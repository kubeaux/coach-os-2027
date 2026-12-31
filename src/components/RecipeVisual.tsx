import { useId } from 'react'

/** Palettes chaudes « gastronomiques », choisies de façon stable à partir de l'identifiant. */
const PALETTES: [string, string, string][] = [
  ['#E9B872', '#C2693B', '#F6E4C4'], // miel / terracotta
  ['#9DBB8A', '#3E6B48', '#E4EDD6'], // sauge / forêt
  ['#D98CA0', '#6E2840', '#F6DCE3'], // baie / prune
  ['#E6C98B', '#8C6A2F', '#F7EBCB'], // avoine / noisette
  ['#B7C9A0', '#5E7A47', '#EEF1DC'], // herbe / olive
  ['#E49A78', '#9B3F2B', '#F8DDCF'], // paprika / brique
]

function hash(s: string): number {
  let h = 0
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0
  return h
}

export const initialOf = (name: string) => (name.trim().match(/[\p{L}\p{N}]/u)?.[0] ?? '•').toUpperCase()

/** Visuel de repli (SVG) : dégradé + assiette stylisée + monogramme. Remplacé par la vraie photo dès qu'elle existe. */
export function RecipeVisual({ id, name, className = '', mono = true }: { id: string; name: string; className?: string; mono?: boolean }) {
  const gid = useId().replace(/:/g, '')
  const [a, b, c] = PALETTES[hash(id || name) % PALETTES.length]
  return (
    <svg viewBox="0 0 160 120" preserveAspectRatio="xMidYMid slice" className={className} role="img" aria-label={`Visuel de ${name}`}>
      <defs>
        <linearGradient id={`g${gid}`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor={a} />
          <stop offset="1" stopColor={b} />
        </linearGradient>
      </defs>
      <rect width="160" height="120" fill={`url(#g${gid})`} />
      <circle cx="128" cy="18" r="46" fill={c} opacity="0.16" />
      <circle cx="26" cy="108" r="40" fill={c} opacity="0.12" />
      <circle cx="80" cy="64" r="34" fill={c} opacity="0.9" />
      <circle cx="80" cy="64" r="26" fill="none" stroke={b} strokeOpacity="0.28" strokeWidth="1.5" />
      <circle cx="80" cy="64" r="17" fill={a} opacity="0.55" />
      {mono && (
        <text x="80" y="73" textAnchor="middle" fontSize="26" fill={b} fontFamily="'Instrument Serif', Georgia, serif">{initialOf(name)}</text>
      )}
    </svg>
  )
}

/** Vignette d'un repas : photo, sinon visuel de la recette liée, sinon monogramme chaleureux. */
export function MealThumb({ photo, recipe, name, shape = 'square', size = 56 }: { photo?: string; recipe?: { id: string; name: string; photoUrl: string }; name: string; shape?: 'square' | 'circle'; size?: number }) {
  const rounded = shape === 'circle' ? 'rounded-full' : 'rounded-2xl'
  const src = photo || recipe?.photoUrl
  const style = { width: size, height: size }
  if (src) return <img src={src} alt={name} style={style} className={`shrink-0 object-cover ${rounded}`} />
  return (
    <span style={style} className={`relative block shrink-0 overflow-hidden ${rounded}`}>
      <RecipeVisual id={recipe?.id ?? name} name={name} className="absolute inset-0 h-full w-full" />
    </span>
  )
}

export const PLATE_PARTS = {
  athlete: { label: 'Athlète (jour de séance)', legumes: 1 / 3, proteines: 1 / 3, feculents: 1 / 3 },
  general: { label: 'Général (jour sans séance)', legumes: 1 / 2, proteines: 1 / 4, feculents: 1 / 4 },
}
export type PlateKind = keyof typeof PLATE_PARTS
export const PLATE_COLORS = { legumes: '#4E7E56', proteines: '#B5465F', feculents: '#D48436', laitage: '#5B8FA8' }

/** Assiette en parts, avec le laitage (ou équivalent végétal) à côté. */
export function AthletePlate({ kind, className = '' }: { kind: PlateKind; className?: string }) {
  const part = PLATE_PARTS[kind]
  let from = 0
  const slice = (share: number) => {
    const point = (t: number) => `${70 + 62 * Math.sin(2 * Math.PI * t)} ${70 - 62 * Math.cos(2 * Math.PI * t)}`
    const d = `M70 70 L${point(from)} A62 62 0 ${share > 0.5 ? 1 : 0} 1 ${point(from + share)} Z`
    from += share
    return d
  }
  return (
    <svg viewBox="0 0 180 140" className={className} role="img" aria-label={`Assiette ${part.label} : légumes et fruits, protéines, féculents, plus un laitage ou son équivalent`}>
      <circle cx="70" cy="70" r="68" fill="currentColor" opacity="0.08" />
      {(['legumes', 'proteines', 'feculents'] as const).map((k) => <path key={k} d={slice(part[k])} fill={PLATE_COLORS[k]} />)}
      <circle cx="158" cy="34" r="19" fill={PLATE_COLORS.laitage} />
      <text x="158" y="39" textAnchor="middle" fontSize="13" fill="#fff">+1</text>
    </svg>
  )
}
