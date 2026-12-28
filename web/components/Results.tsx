import type { ReactNode } from 'react'
import type { Results as Data } from '@/lib/demo'

const count = new Intl.NumberFormat('en-IN')

function megabytes(bytes: number): string {
  return `${(bytes / 1_000_000).toLocaleString('en-IN', { maximumFractionDigits: 1 })} MB`
}

/** Measured numbers only. Every figure comes from the saved benchmark run. */
export function Results({ results }: { results: Data }) {
  const { checkouts, planted, found, false_alarms: alarms, miss } = results
  return (
    <section aria-label="Results">
      <h2 className="text-3xl sm:text-4xl">
        {count.format(checkouts)} test orders. {count.format(planted)} broken on purpose.
      </h2>
      <div className="mt-8 grid gap-x-16 gap-y-12 lg:grid-cols-2">
        <Chart title="Wrong orders found" note={`False alarms from Observer: ${count.format(alarms)}`}>
          {found.map(({ name, count: hits }, index) => (
            <Bar
              key={name}
              name={name}
              value={count.format(hits)}
              share={hits / planted}
              strong={index === found.length - 1}
            />
          ))}
        </Chart>
        <Chart
          title="Replays stored"
          note={`Replays of wrong orders kept: ${count.format(results.clips_kept)} of ${count.format(planted)}`}
        >
          <Bar name="Keep every replay" value={megabytes(results.stored_all_bytes)} share={1} />
          <Bar
            name="Observer"
            value={megabytes(results.stored_kept_bytes)}
            share={results.stored_kept_bytes / results.stored_all_bytes}
            strong
          />
        </Chart>
      </div>
      <p className="mt-10 max-w-[70ch] text-muted-foreground">
        <strong className="text-foreground">The limit.</strong> {miss}
      </p>
    </section>
  )
}

function Chart({ title, note, children }: { title: string; note: string; children: ReactNode }) {
  return (
    <div>
      <h3 className="mb-5 text-lg font-semibold">{title}</h3>
      <dl className="grid gap-5">{children}</dl>
      <p className="mt-5 text-sm text-muted-foreground">{note}</p>
    </div>
  )
}

function Bar({ name, value, share, strong }: { name: string; value: string; share: number; strong?: boolean }) {
  return (
    <div>
      <div className="flex items-baseline justify-between gap-4">
        <dt>{name}</dt>
        <dd className={`text-3xl font-bold tracking-[-0.03em] ${strong ? 'text-primary' : ''}`}>{value}</dd>
      </div>
      <div className="mt-1.5 h-2 rounded-full bg-border/60" aria-hidden>
        <div
          className={`h-full rounded-full ${strong ? 'bg-primary' : 'bg-foreground/45'}`}
          style={{ width: `${Math.max(share * 100, 0.5)}%` }}
        />
      </div>
    </div>
  )
}
