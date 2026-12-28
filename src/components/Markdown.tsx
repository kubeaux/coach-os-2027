import type { ReactNode } from 'react'

// Rendu Markdown minimal : titres, listes (avec niveaux), tableaux, gras, italique, code.
function inline(text: string): ReactNode[] {
  const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`|\*[^*\s][^*]*\*)/g)
  return parts.map((p, i) => {
    if (p.startsWith('**') && p.endsWith('**') && p.length > 4) return <strong key={i}>{p.slice(2, -2)}</strong>
    if (p.startsWith('`') && p.endsWith('`') && p.length > 2)
      return (
        <code key={i} className="rounded bg-slate-100 px-1 py-0.5 text-[0.85em] dark:bg-slate-800">
          {p.slice(1, -1)}
        </code>
      )
    if (p.startsWith('*') && p.endsWith('*') && p.length > 2) return <em key={i}>{p.slice(1, -1)}</em>
    return p
  })
}

const isTableRow = (l: string) => l.trim().startsWith('|') && l.trim().endsWith('|')
const cells = (l: string) => l.trim().slice(1, -1).split('|').map((c) => c.trim())

export function Markdown({ source }: { source: string }) {
  const lines = source.replace(/\r/g, '').split('\n')
  const out: ReactNode[] = []
  let i = 0
  while (i < lines.length) {
    const line = lines[i]
    if (!line.trim()) {
      i++
      continue
    }
    const h = line.match(/^(#{1,4})\s+(.*)$/)
    if (h) {
      const lvl = h[1].length
      const cls = [
        'mt-2 mb-3 text-2xl font-bold',
        'mt-6 mb-2 text-lg font-semibold',
        'mt-4 mb-1.5 text-base font-semibold',
        'mt-3 mb-1 text-sm font-semibold',
      ][lvl - 1]
      out.push(
        <div key={i} className={cls} role="heading" aria-level={lvl}>
          {inline(h[2])}
        </div>,
      )
      i++
      continue
    }
    if (isTableRow(line) && i + 1 < lines.length && /^\s*\|[\s:|-]+\|\s*$/.test(lines[i + 1])) {
      const head = cells(line)
      const rows: string[][] = []
      i += 2
      while (i < lines.length && isTableRow(lines[i])) {
        rows.push(cells(lines[i]))
        i++
      }
      out.push(
        <div key={`t${i}`} className="my-3 overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-700">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 dark:bg-slate-800">
              <tr>
                {head.map((c, k) => (
                  <th key={k} className="px-3 py-2 font-semibold">
                    {inline(c)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r, ri) => (
                <tr key={ri} className="border-t border-slate-100 dark:border-slate-800">
                  {r.map((c, k) => (
                    <td key={k} className="px-3 py-2 align-top">
                      {inline(c)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>,
      )
      continue
    }
    const li = line.match(/^(\s*)(?:[-*]|\d+\.)\s+(.*)$/)
    if (li) {
      const items: { depth: number; text: string }[] = []
      while (i < lines.length) {
        const m = lines[i].match(/^(\s*)(?:[-*]|\d+\.)\s+(.*)$/)
        if (!m) break
        items.push({ depth: Math.floor(m[1].length / 2), text: m[2] })
        i++
      }
      out.push(
        <ul key={`l${i}`} className="my-2 space-y-1.5">
          {items.map((it, k) => (
            <li key={k} className="flex gap-2 text-sm leading-relaxed" style={{ marginLeft: it.depth * 18 }}>
              <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-500" />
              <span>{inline(it.text.replace(/^\[( |x)\]\s*/, (_, c) => (c === 'x' ? '☑ ' : '☐ ')))}</span>
            </li>
          ))}
        </ul>,
      )
      continue
    }
    const para: string[] = []
    while (i < lines.length && lines[i].trim() && !/^(#{1,4}\s|\s*(?:[-*]|\d+\.)\s|\s*\|)/.test(lines[i])) {
      para.push(lines[i])
      i++
    }
    if (!para.length) {
      para.push(lines[i])
      i++
    }
    out.push(
      <p key={`p${i}`} className="my-2 text-sm leading-relaxed">
        {inline(para.join(' '))}
      </p>,
    )
  }
  return <div>{out}</div>
}
