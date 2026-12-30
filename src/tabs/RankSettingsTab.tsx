import { useState } from 'react'
import { useDb } from '../lib/store'
import { RANKS, TESTS, thresholdsOf, type RankTest } from '../lib/RankEngine'
import { Alert, Btn, Card, NumField, PageTitle } from '../components/ui'

export default function RankSettingsTab() {
  const { db, update } = useDb()
  const [error, setError] = useState('')

  const setValue = (t: RankTest, i: number, v: number | undefined) => {
    if (v === undefined) return
    const next = [...thresholdsOf(db, t)]
    next[i] = v
    // Les seuils doivent rester dans l'ordre (décroissants pour un temps de course).
    const ordered = next.every((x, k) => x > 0 && (k === 0 || (t.kind === 'minutes' ? x < next[k - 1] : x > next[k - 1])))
    if (!ordered) return setError(`${t.label} : les paliers doivent ${t.kind === 'minutes' ? 'diminuer' : 'augmenter'} de D à National.`)
    setError('')
    update((d) => ({ ...d, settings: { ...d.settings, rankStandards: { ...d.settings.rankStandards, [t.id]: next } } }))
  }
  const reset = (t: RankTest) =>
    update((d) => {
      const rest = { ...d.settings.rankStandards }
      delete rest[t.id]
      return { ...d, settings: { ...d.settings, rankStandards: rest } }
    })

  return (
    <div className="space-y-4">
      <PageTitle title="Paliers de rang" subtitle="Ajuste-les à ton profil et à ta morphologie. E = sous le palier D." />
      {error && <Alert tone="red">{error}</Alert>}
      {TESTS.map((t) => (
        <Card
          key={`${t.id}-${thresholdsOf(db, t).join('-')}`}
          title={t.label}
          action={db.settings.rankStandards?.[t.id] ? <Btn variant="ghost" onClick={() => reset(t)}>Valeurs d’origine</Btn> : undefined}
        >
          <p className="muted mb-2 text-xs">
            {t.kind === 'minutes' ? 'Temps maximal en minutes' : t.kind === 'seconds' ? 'Durée minimale en secondes' : 'e1RM ÷ poids de corps'}
            {t.kind === 'pullup' ? ' (poids + lest)' : ''} · National : à dépasser{t.proposed ? ' · valeurs proposées par l’application' : ''}
          </p>
          <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
            {thresholdsOf(db, t).map((v, i) => (
              <label key={i} className="text-xs">
                <span className="muted mb-1 block">{RANKS[i + 1]}</span>
                <NumField value={v} onCommit={(x) => setValue(t, i, x)} />
              </label>
            ))}
          </div>
        </Card>
      ))}
    </div>
  )
}
