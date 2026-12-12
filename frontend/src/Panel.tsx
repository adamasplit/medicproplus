import type { ReactNode } from 'react'

export default function Panel({
  title,
  folder,
  children,
}: {
  title: string
  folder: string
  children: ReactNode
}) {
  return (
    <section className="flex min-h-0 flex-1 flex-col overflow-auto rounded border border-slate-300 bg-white p-4">
      <h2 className="text-sm font-semibold">{title}</h2>
      {/* div et pas p : les panneaux contiennent des formulaires et des tableaux */}
      <div className="mt-1 text-sm text-slate-500">{children}</div>
      <p className="mt-auto pt-4 font-mono text-xs text-slate-400">{folder}</p>
    </section>
  )
}
