import Link from 'next/link'
import { DemoFilm } from '@/components/DemoFilm'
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
    <>
      <h1 className="max-w-3xl text-4xl leading-[1.08] font-semibold tracking-tight text-balance sm:text-5xl">
        The customer saw ₹799. The order saved ₹999.
      </h1>
      <p className="mt-3 text-lg text-muted-foreground">
        Checkout returned success. Follow the click to the saved order.
      </p>
      <div className="mt-5 flex flex-wrap gap-3">
        <Button asChild className="h-12 px-5 text-base">
          {wrongOrder ? (
            <Link href={`/cases/${wrongOrder}`}>Inspect this order</Link>
          ) : (
            <Link href="/checkout">Run the sample checkout</Link>
          )}
        </Button>
        {recorded && <DemoFilm recorded={recorded} />}
      </div>
      {demo && recorded && <Story cases={demo.cases} recorded={recorded} />}
      {results && <Results results={results} />}
    </>
  )
}
