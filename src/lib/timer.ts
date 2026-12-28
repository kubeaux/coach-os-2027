import { useCallback, useEffect, useRef, useState } from 'react'

export interface RestTimer {
  remaining: number
  total: number
  running: boolean
  finished: boolean
  start: (sec: number) => void
  add: (sec: number) => void
  stop: () => void
}

/** Minuteur de repos avec bip discret (Web Audio API, aucune ressource externe). */
export function useRestTimer(): RestTimer {
  const [endAt, setEndAt] = useState<number | null>(null)
  const [total, setTotal] = useState(0)
  const [now, setNow] = useState(() => Date.now())
  const [finished, setFinished] = useState(false)
  const ctx = useRef<AudioContext | null>(null)

  const getCtx = useCallback(() => {
    if (!ctx.current) {
      const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
      if (AC) ctx.current = new AC()
    }
    void ctx.current?.resume()
    return ctx.current
  }, [])

  const beep = useCallback(() => {
    const ac = getCtx()
    if (!ac) return
    for (let i = 0; i < 3; i++) {
      const t0 = ac.currentTime + i * 0.28
      const osc = ac.createOscillator()
      const gain = ac.createGain()
      osc.type = 'sine'
      osc.frequency.value = 880
      gain.gain.setValueAtTime(0.0001, t0)
      gain.gain.exponentialRampToValueAtTime(0.08, t0 + 0.02)
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.18)
      osc.connect(gain).connect(ac.destination)
      osc.start(t0)
      osc.stop(t0 + 0.2)
    }
  }, [getCtx])

  useEffect(() => {
    if (endAt === null) return
    const id = window.setInterval(() => setNow(Date.now()), 250)
    return () => window.clearInterval(id)
  }, [endAt])

  useEffect(() => {
    if (endAt !== null && now >= endAt) {
      setEndAt(null)
      setFinished(true)
      beep()
      const id = window.setTimeout(() => setFinished(false), 6000)
      return () => window.clearTimeout(id)
    }
  }, [now, endAt, beep])

  const start = useCallback(
    (sec: number) => {
      getCtx() // doit être déclenché par un geste de l'utilisateur
      setFinished(false)
      setTotal(sec)
      setNow(Date.now())
      setEndAt(Date.now() + sec * 1000)
    },
    [getCtx],
  )
  const add = useCallback((sec: number) => {
    setEndAt((e) => (e === null ? e : e + sec * 1000))
    setTotal((t) => t + sec)
  }, [])
  const stop = useCallback(() => {
    setEndAt(null)
    setFinished(false)
  }, [])

  return {
    remaining: endAt === null ? 0 : Math.max(0, Math.ceil((endAt - now) / 1000)),
    total,
    running: endAt !== null,
    finished,
    start,
    add,
    stop,
  }
}
