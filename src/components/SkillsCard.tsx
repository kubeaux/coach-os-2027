// Compétences : chaque geste répété monte en niveau. Une pause ne fait rien perdre.
import { useState } from 'react'
import { useDb } from '../lib/store'
import { todayStr } from '../lib/dates'
import { skills } from '../lib/systeme'
import { Btn, Card } from './ui'

export default function SkillsCard() {
  const { db } = useDb()
  const [all, setAll] = useState(false)
  const list = skills(db, todayStr())
  return (
    <Card title="Compétences">
      {!list.length && <p className="muted text-sm">Coche un geste : il devient une compétence.</p>}
      <ul className="grid gap-2">
        {(all ? list : list.slice(0, 6)).map((s) => (
          <li key={s.id}>
            <div className="flex items-baseline justify-between gap-2 text-sm">
              <span className="min-w-0 break-words">{s.name}</span>
              <span className="font-semibold whitespace-nowrap text-sky-700 tabular-nums dark:text-sky-300">Nv. {s.level}</span>
            </div>
            <div className="mt-0.5 h-1 overflow-hidden rounded-full bg-black/10 dark:bg-white/10" title={`${s.into}/${s.need} avant le niveau ${s.level + 1}`}>
              <div className="h-full rounded-full bg-sky-500" style={{ width: `${(s.into / s.need) * 100}%` }} />
            </div>
          </li>
        ))}
      </ul>
      {list.length > 6 && <Btn variant="ghost" className="mt-2" onClick={() => setAll(!all)}>{all ? 'Réduire' : `Tout voir (${list.length})`}</Btn>}
    </Card>
  )
}
