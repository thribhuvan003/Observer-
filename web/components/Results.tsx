import type { Results as Data } from '@/lib/demo'

const count = new Intl.NumberFormat('en-IN')

function megabytes(bytes: number): string {
  return `${(bytes / 1_000_000).toLocaleString('en-IN', { maximumFractionDigits: 1 })} MB`
}

/** Measured numbers only. Every figure comes from the saved benchmark run. */
export function Results({ results }: { results: Data }) {
  const { checkouts, planted, found, false_alarms: alarms, miss } = results
  return (
    <section aria-label="Results" className="mt-10">
      <h2 className="text-2xl font-semibold tracking-tight">
        {count.format(checkouts)} test checkouts. {count.format(planted)} went wrong.
      </h2>
      <div className="mt-5 grid gap-x-12 gap-y-8 md:grid-cols-2">
        <div>
          <h3 className="mb-3 font-semibold">Wrong orders found</h3>
          <dl className="grid gap-3">
            {found.map(({ name, count: hits }, index) => (
              <Bar
                key={name}
                name={name}
                value={`${count.format(hits)} of ${count.format(planted)}`}
                share={hits / planted}
                strong={index === found.length - 1}
              />
            ))}
          </dl>
          <p className="mt-3 text-sm text-muted-foreground">False alarms from Observer: {count.format(alarms)}</p>
        </div>
        <div>
          <h3 className="mb-3 font-semibold">Replay stored</h3>
          <dl className="grid gap-3">
            <Bar name="Record everything" value={megabytes(results.stored_all_bytes)} share={1} />
            <Bar
              name="Observer"
              value={megabytes(results.stored_kept_bytes)}
              share={results.stored_kept_bytes / results.stored_all_bytes}
              strong
            />
          </dl>
          <p className="mt-3 text-sm text-muted-foreground">
            Clips of wrong orders kept: {count.format(results.clips_kept)} of {count.format(planted)}
          </p>
        </div>
      </div>
      <p className="mt-6 max-w-[70ch] text-sm text-muted-foreground">
        <strong className="text-foreground">Where it failed.</strong> {miss}
      </p>
    </section>
  )
}

function Bar({ name, value, share, strong }: { name: string; value: string; share: number; strong?: boolean }) {
  return (
    <div>
      <div className="flex justify-between gap-4">
        <dt>{name}</dt>
        <dd className="font-semibold">{value}</dd>
      </div>
      <div className="mt-1 h-3 rounded-sm bg-muted" aria-hidden>
        <div
          className={`h-full rounded-sm ${strong ? 'bg-primary' : 'bg-foreground/45'}`}
          style={{ width: `${Math.max(share * 100, 0.5)}%` }}
        />
      </div>
    </div>
  )
}
