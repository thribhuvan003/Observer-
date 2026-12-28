import Link from 'next/link'
import { DemoFilm } from '@/components/DemoFilm'
import { Mismatch } from '@/components/Mismatch'
import { Results } from '@/components/Results'
import { Button } from '@/components/ui/button'
import { readDemo, readResults } from '@/lib/demo'

const STEPS = [
  ['A customer complains', '“It said failed, but my order came.” Your error alert only says a request failed.'],
  ['You open their order', 'What the page told them sits next to what your shop really saved.'],
  ['You watch it happen', 'A replay shows what was on their screen, so you know what to fix.'],
]

export const dynamic = 'force-dynamic'

export default async function Home() {
  const [demo, results] = await Promise.all([readDemo(), readResults()])
  const recorded =
    demo && new Date(demo.recorded_at).toLocaleDateString('en-IN', { dateStyle: 'medium', timeZone: 'UTC' })

  return (
    <div className="grid gap-20 sm:gap-28">
      <section className="grid items-center gap-x-16 gap-y-12 lg:grid-cols-[1.4fr_1fr]">
        <div>
          <h1 className="text-[2.5rem] leading-[1.04] sm:text-[3.25rem]">
            <span className="block">The page said “Order failed”.</span>{' '}
            <span className="block">The order went through.</span>
          </h1>
          <p className="mt-5 max-w-[46ch] text-lg text-pretty leading-relaxed text-muted-foreground sm:text-xl sm:leading-relaxed">
            So the customer orders again, or leaves. Observer compares what customers saw with what the shop saved, and
            shows developers where the two disagree.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Button asChild className="h-12 px-6 text-base font-semibold">
              <Link href="/checkout?demo=lost-reply">Try it as a customer</Link>
            </Button>
            {recorded && <DemoFilm recorded={recorded} />}
          </div>
        </div>
        <Mismatch />
      </section>
      <section>
        <h2 className="text-3xl sm:text-4xl">When you would use it</h2>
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
