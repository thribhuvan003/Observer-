import Link from 'next/link'
import { DemoFilm } from '@/components/DemoFilm'
import { Mismatch } from '@/components/Mismatch'
import { Results } from '@/components/Results'
import { Story } from '@/components/Story'
import { Button } from '@/components/ui/button'
import { latestWrongOrder, readDemo, readResults } from '@/lib/demo'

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
            The page said it worked, so no alarm went off. Observer compares both sides and keeps the proof.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Button asChild className="h-12 px-6 text-base font-semibold">
              {wrongOrder ? (
                <Link href={`/cases/${wrongOrder}`}>Inspect this order</Link>
              ) : (
                <Link href="/checkout">Run the sample checkout</Link>
              )}
            </Button>
            {recorded && <DemoFilm recorded={recorded} />}
          </div>
        </div>
        <Mismatch />
      </section>
      {demo && recorded && <Story cases={demo.cases} recorded={recorded} />}
      <section className="hidden md:block">
        <h2 className="text-4xl">Two reports, one judge.</h2>
        <p className="mt-3 max-w-[60ch] text-lg text-muted-foreground">
          The page says what it showed. The database says what it kept. Fixed rules compare them.
        </p>
        <img
          src="/how-an-order-moves.svg"
          width={1200}
          height={424}
          alt="An order goes from the page to the server and the database. The page also sends evidence. A judge compares both and marks the order."
          className="mt-6 h-auto w-full"
        />
      </section>
      {results && <Results results={results} />}
    </div>
  )
}
