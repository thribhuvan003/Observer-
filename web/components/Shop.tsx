'use client'

import { Check, X } from 'lucide-react'
import { AnimatePresence, motion } from 'motion/react'
import Link from 'next/link'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { Button } from '@/components/ui/button'
import { Capture, type Retention } from '@/lib/capture'
import { type Outcome, RESULT_TEXT, readOutcome, readTotal, sendResult, sendSubmit } from '@/lib/observe'
import { rupees } from '@/lib/review'

type Checkout = { id: string; quote_id: string; quoted_paise: number }
type Step = 'ready' | 'placing' | Exclude<Outcome, 'unknown'>

const COUPON_PAISE = 20_000

function sessionId(): string {
  const id = sessionStorage.getItem('session') ?? crypto.randomUUID()
  sessionStorage.setItem('session', id)
  return id
}

async function post(path: string, body: object): Promise<Response> {
  const response = await fetch(path, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(10_000),
  })
  if (!response.ok) throw new Error(`HTTP ${response.status}`)
  return response
}

/** With `loseReply`, the first order is saved but its reply is thrown away, as on a bad connection. */
export function Shop({ retention, loseReply = false }: { retention: Retention; loseReply?: boolean }) {
  const [checkout, setCheckout] = useState<Checkout | null>(null)
  const [step, setStep] = useState<Step>('ready')
  const [unavailable, setUnavailable] = useState(false)
  const tries = useRef(0)
  const capture = useRef<Capture | null>(null)

  useEffect(() => {
    post('/api/checkouts', { session_id: sessionId() })
      .then((response) => response.json())
      .then(setCheckout)
      .catch(() => setUnavailable(true))
  }, [])

  // A layout effect ends the clip while this page is still on screen.
  useLayoutEffect(() => {
    if (!checkout) return
    const clip = new Capture(retention)
    capture.current = clip
    clip.start().catch(() => undefined)
    return () => clip.leave()
  }, [checkout, retention])

  async function placeOrder() {
    if (!checkout) return
    const attempt = { checkoutId: checkout.id, attemptId: crypto.randomUUID(), seq: ++tries.current }

    const shown = readTotal()
    if (shown?.quoteId === checkout.quote_id) sendSubmit(attempt, shown.paise)
    capture.current?.submitted(attempt.seq)
    setStep('placing')

    let next: Step = 'success'
    try {
      await post(`/api/checkouts/${checkout.id}/orders`, {
        attempt_id: attempt.attemptId,
        seq: attempt.seq,
        quote_id: checkout.quote_id,
      })
      if (loseReply && attempt.seq === 1) throw new Error('reply lost')
    } catch {
      next = 'failure'
    }
    // Draw the message first, then read it back from the page.
    flushSync(() => setStep(next))
    const outcome = readOutcome()
    sendResult(attempt, outcome)
    capture.current?.finished(checkout.id, attempt.seq, outcome)
  }

  const finished = step === 'success' || step === 'failure'
  const total = checkout?.quoted_paise
  // In the demo, the next step is to look at the shop's side, not to order again.
  const demoFailed = loseReply && step === 'failure'

  return (
    <section data-public aria-label="Checkout" className="grid items-center gap-8 md:grid-cols-2 md:gap-16">
      {loseReply && (
        <p className="max-w-[60ch] text-lg md:col-span-2">
          <strong>You are the customer.</strong> Place the order. The shop will save it, but its reply will get lost on
          the way back to you, as on a weak phone signal.
        </p>
      )}
      <div className="grid h-52 place-items-center rounded-2xl bg-muted sm:h-72 md:h-[480px]">
        <Backpack />
      </div>
      <div className="w-full max-w-md">
        <h1 className="text-3xl sm:text-4xl">Canvas backpack</h1>
        <p className="mt-2 text-muted-foreground">
          Deliver to{' '}
          <span data-private className="inline-block">
            Asha Sample
          </span>
        </p>

        <dl className="mt-7 grid grid-cols-[1fr_auto] items-baseline gap-y-3 text-lg">
          <dt>Price</dt>
          <dd className="text-right">{total ? rupees(total + COUPON_PAISE) : '…'}</dd>
          <dt>Coupon</dt>
          <dd className="text-right">−{rupees(COUPON_PAISE)}</dd>
          <hr className="col-span-2 mt-1" />
          <dt className="font-semibold">Total</dt>
          <dd className="text-right text-4xl font-bold tracking-[-0.03em]">
            {checkout ? (
              <span data-total data-quote-id={checkout.quote_id}>
                {rupees(checkout.quoted_paise)}
              </span>
            ) : (
              '…'
            )}
          </dd>
        </dl>

        {step !== 'success' && (
          <Button
            className="mt-7 h-14 w-full text-lg font-semibold"
            variant={demoFailed ? 'outline' : 'default'}
            onClick={placeOrder}
            disabled={!checkout || step === 'placing'}
          >
            {step === 'placing' ? 'Placing…' : step === 'failure' ? 'Try again' : 'Place order'}
          </Button>
        )}

        <div role="status" className="mt-5 flex items-center gap-2 text-lg font-semibold empty:hidden">
          {finished && (
            <>
              <motion.span
                key={step}
                aria-hidden
                initial={{ scale: 0 }}
                animate={{ scale: 1 }}
                transition={{ type: 'spring', stiffness: 500, damping: 24 }}
                className={`grid size-6 place-items-center rounded-full text-white ${step === 'success' ? 'bg-confirmed' : 'bg-destructive'}`}
              >
                {step === 'success' ? <Check size={16} /> : <X size={16} />}
              </motion.span>
              <span data-result>{RESULT_TEXT[step]}</span>
            </>
          )}
        </div>
        {unavailable && (
          <p role="alert" className="mt-4 text-destructive">
            The shop is closed. Reload to try again.
          </p>
        )}

        <AnimatePresence>
          {finished && checkout && (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              transition={{ delay: 0.2, duration: 0.25 }}
              className="overflow-hidden"
            >
              <Button
                asChild
                variant={demoFailed ? 'default' : 'outline'}
                className="mt-4 h-14 w-full text-lg font-semibold"
              >
                <Link href={`/cases/${checkout.id}`}>{demoFailed ? 'See what the shop saved' : 'Inspect this order'}</Link>
              </Button>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </section>
  )
}

function Backpack() {
  return (
    <svg viewBox="0 0 64 64" className="size-36 sm:size-52 md:size-64" aria-hidden>
      <path d="M24 14a8 8 0 0 1 16 0" fill="none" stroke="#172033" strokeWidth="3" />
      <path d="M14 28a18 14 0 0 1 36 0v24a6 6 0 0 1-6 6H20a6 6 0 0 1-6-6z" fill="#1649b7" />
      <path d="M20 40h24v12a4 4 0 0 1-4 4H24a4 4 0 0 1-4-4z" fill="#0f3587" />
      <path d="M20 40h24M32 40v5" stroke="#f7f8fa" strokeWidth="2" />
      <path d="M24 26h16" stroke="#f7f8fa" strokeWidth="3" strokeLinecap="round" />
    </svg>
  )
}
