import { useEffect, useState, type ButtonHTMLAttributes, type ReactNode } from 'react'
import { X } from 'lucide-react'

export const inputCls =
  'w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 outline-none transition focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:placeholder:text-slate-500'

export function Card({
  children,
  className = '',
  title,
  icon,
  action,
}: {
  children: ReactNode
  className?: string
  title?: ReactNode
  icon?: ReactNode
  action?: ReactNode
}) {
  return (
    <section className={`card-paper p-4 sm:p-5 ${className}`}>
      {(title || action) && (
        <header className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-editorial flex items-center gap-2 text-[1.35rem] leading-tight text-slate-900 dark:text-slate-50">
            {icon}
            {title}
          </h2>
          {action}
        </header>
      )}
      {children}
    </section>
  )
}

type Variant = 'primary' | 'soft' | 'ghost' | 'danger'
const variants: Record<Variant, string> = {
  primary: 'bg-[#1C3426] text-[#F4F1EA] hover:bg-[#244433] dark:bg-[#74A87F] dark:text-[#10170F] dark:hover:bg-[#86B690]',
  soft: 'bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700',
  ghost: 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800',
  danger: 'bg-rose-50 text-rose-700 hover:bg-rose-100 dark:bg-rose-950 dark:text-rose-300 dark:hover:bg-rose-900',
}

export function Btn({
  variant = 'soft',
  className = '',
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant }) {
  return (
    <button
      type="button"
      {...rest}
      className={`inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-xl px-3.5 py-2 text-sm font-medium transition active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50 ${variants[variant]} ${className}`}
    />
  )
}

const tones = {
  green: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300',
  amber: 'bg-amber-50 text-amber-700 dark:bg-amber-950 dark:text-amber-300',
  red: 'bg-rose-50 text-rose-700 dark:bg-rose-950 dark:text-rose-300',
  blue: 'bg-sky-50 text-sky-700 dark:bg-sky-950 dark:text-sky-300',
  slate: 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300',
}
export type Tone = keyof typeof tones

export function Badge({ tone = 'slate', children, className = '' }: { tone?: Tone; children: ReactNode; className?: string }) {
  return (
    <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium ${tones[tone]} ${className}`}>
      {children}
    </span>
  )
}

export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return (
    <label className="block text-sm">
      <span className="mb-1 block text-xs font-medium text-slate-500 dark:text-slate-400">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-slate-500 dark:text-slate-400">{hint}</span>}
    </label>
  )
}

/** Champ numérique qui accepte la virgule française. Valide à la perte du focus. */
export function NumField({
  value,
  onCommit,
  step,
  placeholder,
  className = '',
  min,
  max,
}: {
  value: number | undefined
  onCommit: (v: number | undefined) => void
  step?: number
  placeholder?: string
  className?: string
  min?: number
  max?: number
}) {
  const [txt, setTxt] = useState(value === undefined ? '' : String(value).replace('.', ','))
  useEffect(() => {
    setTxt(value === undefined ? '' : String(value).replace('.', ','))
  }, [value])
  return (
    <input
      inputMode="decimal"
      className={`${inputCls} ${className}`}
      value={txt}
      step={step}
      min={min}
      max={max}
      placeholder={placeholder}
      onChange={(e) => setTxt(e.target.value)}
      onBlur={() => {
        const t = txt.trim().replace(',', '.')
        if (t === '') return onCommit(undefined)
        const n = Number(t)
        if (Number.isFinite(n)) onCommit(n)
        else setTxt(value === undefined ? '' : String(value).replace('.', ','))
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
      }}
    />
  )
}

export function Bar({ value, max, tone = 'green' }: { value: number; max: number; tone?: 'green' | 'amber' | 'red' | 'blue' }) {
  const pct = max > 0 ? Math.min(100, Math.max(0, (value / max) * 100)) : 0
  const color = { green: 'bg-emerald-500', amber: 'bg-amber-500', red: 'bg-rose-500', blue: 'bg-sky-500' }[tone]
  return (
    <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
      <div className={`h-full rounded-full transition-all ${color}`} style={{ width: `${pct}%` }} />
    </div>
  )
}

export function Modal({ open, title, onClose, children, wide }: { open: boolean; title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  useEffect(() => {
    if (!open) return
    const h = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
  }, [open, onClose])
  if (!open) return null
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4" onClick={onClose}>
      <div
        className={`max-h-[94vh] w-full overflow-auto rounded-3xl bg-white p-5 shadow-xl dark:bg-slate-900 ${wide ? 'max-w-6xl' : 'max-w-lg'}`}
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-label={title}
      >
        <div className="mb-3 flex items-center justify-between">
          <h3 className="text-lg font-semibold">{title}</h3>
          <button className="rounded-lg p-1 text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800" onClick={onClose} aria-label="Fermer">
            <X size={18} />
          </button>
        </div>
        {children}
      </div>
    </div>
  )
}

export function Confirm({
  open,
  title,
  message,
  confirmLabel = 'Confirmer',
  danger,
  onConfirm,
  onCancel,
}: {
  open: boolean
  title: string
  message: ReactNode
  confirmLabel?: string
  danger?: boolean
  onConfirm: () => void
  onCancel: () => void
}) {
  return (
    <Modal open={open} title={title} onClose={onCancel}>
      <div className="mb-4 text-sm text-slate-600 dark:text-slate-300">{message}</div>
      <div className="flex justify-end gap-2">
        <Btn onClick={onCancel}>Annuler</Btn>
        <Btn variant={danger ? 'danger' : 'primary'} onClick={onConfirm}>
          {confirmLabel}
        </Btn>
      </div>
    </Modal>
  )
}

export function Alert({ tone = 'amber', children, className = '' }: { tone?: 'amber' | 'red' | 'blue' | 'green'; children: ReactNode; className?: string }) {
  const c = {
    amber: 'border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-900 dark:bg-amber-950/60 dark:text-amber-100',
    red: 'border-rose-200 bg-rose-50 text-rose-900 dark:border-rose-900 dark:bg-rose-950/60 dark:text-rose-100',
    blue: 'border-sky-200 bg-sky-50 text-sky-900 dark:border-sky-900 dark:bg-sky-950/60 dark:text-sky-100',
    green: 'border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/60 dark:text-emerald-100',
  }[tone]
  return <div className={`rounded-2xl border px-4 py-3 text-sm ${c} ${className}`}>{children}</div>
}

export function PageTitle({ title, subtitle }: { title: string; subtitle?: string }) {
  return (
    <div className="mb-4">
      <h1 className="font-editorial text-4xl leading-none text-slate-900 sm:text-[2.6rem] dark:text-slate-50">{title}</h1>
      {subtitle && <p className="mt-1.5 text-sm text-slate-500 dark:text-slate-400">{subtitle}</p>}
    </div>
  )
}

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    const ta = document.createElement('textarea')
    ta.value = text
    ta.style.position = 'fixed'
    ta.style.opacity = '0'
    document.body.appendChild(ta)
    ta.select()
    let ok = false
    try {
      ok = document.execCommand('copy')
    } catch {
      ok = false
    }
    ta.remove()
    return ok
  }
}

export function CopyButton({ getText, label, doneLabel = 'Copié !', variant = 'primary', icon }: { getText: () => string; label: string; doneLabel?: string; variant?: Variant; icon?: ReactNode }) {
  const [state, setState] = useState<'idle' | 'ok' | 'ko'>('idle')
  return (
    <Btn
      variant={variant}
      className="max-w-full !whitespace-normal text-left"
      onClick={async () => {
        const ok = await copyText(getText())
        setState(ok ? 'ok' : 'ko')
        window.setTimeout(() => setState('idle'), 2500)
      }}
    >
      {icon}
      {state === 'ok' ? doneLabel : state === 'ko' ? 'Copie impossible' : label}
    </Btn>
  )
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="rounded-2xl border border-dashed border-slate-200 p-4 text-center text-sm text-slate-500 dark:text-slate-400 dark:border-slate-700">{children}</p>
}
