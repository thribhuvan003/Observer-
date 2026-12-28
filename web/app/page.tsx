import Link from 'next/link'
import { DemoFilm } from '@/components/DemoFilm'
import { Mismatch } from '@/components/Mismatch'
import { Results } from '@/components/Results'
import { Button } from '@/components/ui/button'
import { latestWrongOrder, readDemo, readResults } from '@/lib/demo'

const STEPS = [
  ['What the shopper saw', 'The page reports the total and the message on screen.'],
  ['What the shop saved', 'The order as it really is in the database.'],
  ['Observer compares them', 'If they differ, it flags the order and keeps a replay.'],
]

export const dynamic = 'force-dynamic'

export default async function Home() {
  const [demo, results, wrongOrder] = await Promise.all([readDemo(), readResults(), latestWrongOrder()])
  const recorded =
    demo && new Date(demo.recorded_at).toLocaleDateString('en-IN', { dateStyle: 'medium', timeZone: 'UTC' })

  return (
    <div className="grid gap-20 sm:gap-28">
      <section className="grid items-center gap-x-16 gap-y-12 lg:grid-cols-[1.4fr_1fr]">
        <div>
          <h1 className="text-[2.5rem] leading-[1.04] sm:text-[3.25rem]">
            <span className="block">The customer saw ₹799.</span> <span className="block">The order saved ₹999.</span>
          </h1>
          <p className="mt-5 max-w-[40ch] text-lg text-pretty leading-relaxed text-muted-foreground sm:text-xl sm:leading-relaxed">
            A shop can save the wrong price while the page says “Order placed”. Observer catches it and keeps a replay.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Button asChild className="h-12 px-6 text-base font-semibold">
              {wrongOrder ? (
                <Link href={`/cases/${wrongOrder}`}>Inspect this order</Link>
              ) : (
                <Link href="/checkout">Try the shop</Link>
              )}
            </Button>
            {recorded && <DemoFilm recorded={recorded} />}
          </div>
        </div>
        <Mismatch />
      </section>
      <section>
        <h2 className="text-3xl sm:text-4xl">How it works</h2>
        <ol className="mt-8 grid gap-8 md:grid-cols-3 md:gap-12">
          {STEPS.map(([title, text], index) => (
            <li key={title} className="border-t-2 border-foreground pt-5">
              <span className="text-lg font-bold text-primary">{index + 1}</span>
              <h3 className="mt-1 text-2xl font-bold tracking-[-0.03em]">{title}</h3>
              <p className="mt-2 text-lg text-pretty text-muted-foreground">{text}</p>
            </li>
          ))}
        </ol>
      </section>
      {results && <Results results={results} />}
    </div>
  )
}
