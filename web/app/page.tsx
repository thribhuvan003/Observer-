'use client'

import { useEffect, useState } from 'react'
import { flushSync } from 'react-dom'
import { type Outcome, RESULT_TEXT, readOutcome, readTotal, sendResult, sendSubmit } from '../lib/observe'

type Checkout = { id: string; quote_id: string; quoted_paise: number }
type Step = 'ready' | 'placing' | Exclude<Outcome, 'unknown'>
type Review = {
  verdict: string
  shown_paise: number | null
  saved_paise: number | null
  attempts: { http_status: number | null }[]
}

const ITEM_PAISE = 99_900
const COUPON_PAISE = 20_000

function rupees(paise: number): string {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: paise % 100 ? 2 : 0,
  }).format(paise / 100)
}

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

export default function Shop() {
  const [checkout, setCheckout] = useState<Checkout | null>(null)
  const [step, setStep] = useState<Step>('ready')
  const [error, setError] = useState('')

  useEffect(() => {
    post('/api/checkouts', { session_id: sessionId() })
      .then((response) => response.json())
      .then(setCheckout)
      .catch(() => setError('The shop is not available. Reload to try again.'))
  }, [])

  async function placeOrder() {
    if (!checkout) return
    const attempt = { checkoutId: checkout.id, attemptId: crypto.randomUUID(), seq: 1 }

    const shown = readTotal()
    if (shown?.quoteId === checkout.quote_id) sendSubmit(attempt, shown.paise)
    setStep('placing')

    let next: Step = 'success'
    try {
      await post(`/api/checkouts/${checkout.id}/orders`, {
        attempt_id: attempt.attemptId,
        seq: attempt.seq,
        quote_id: checkout.quote_id,
      })
    } catch {
      next = 'failure'
    }
    // Draw the message first, then read it back from the page.
    flushSync(() => setStep(next))
    sendResult(attempt, readOutcome())
  }

  const finished = step === 'success' || step === 'failure'

  return (
    <main>
      <p className="note">Local checkout demo · synthetic orders</p>
      <h1>Your order</h1>

      <section className="panel" aria-label="Checkout">
        <dl>
          <div>
            <dt>Canvas backpack</dt>
            <dd>{rupees(ITEM_PAISE)}</dd>
          </div>
          <div>
            <dt>Coupon</dt>
            <dd>−{rupees(COUPON_PAISE)}</dd>
          </div>
          <div className="total">
            <dt>Total</dt>
            {checkout ? (
              <dd data-total data-quote-id={checkout.quote_id}>
                {rupees(checkout.quoted_paise)}
              </dd>
            ) : (
              <dd>…</dd>
            )}
          </div>
        </dl>
        {!finished && (
          <button type="button" onClick={placeOrder} disabled={!checkout || step === 'placing'}>
            {step === 'placing' ? 'Placing order…' : 'Place order'}
          </button>
        )}
        <p role="status" data-result>
          {finished ? RESULT_TEXT[step] : ''}
        </p>
        {error && (
          <p role="alert" className="conflict">
            {error}
          </p>
        )}
      </section>

      {finished && checkout && <OrderCheck checkoutId={checkout.id} />}
    </main>
  )
}

function OrderCheck({ checkoutId }: { checkoutId: string }) {
  const [review, setReview] = useState<Review | null>(null)
  const [failed, setFailed] = useState(false)

  async function load() {
    setFailed(false)
    try {
      const response = await fetch(`/api/checkouts/${checkoutId}/review`, { cache: 'no-store' })
      if (!response.ok) throw new Error(`HTTP ${response.status}`)
      setReview(await response.json())
    } catch {
      setFailed(true)
    }
  }

  const status = review?.attempts.at(-1)?.http_status
  const conflict = review?.verdict === 'amount_mismatch' ? 'conflict' : undefined

  return (
    <section className="panel" aria-label="Order check">
      {review ? (
        <>
          <div role="status">
            <Headline review={review} />
          </div>
          <dl>
            <div>
              <dt>Shown at checkout</dt>
              <dd className={conflict}>{amount(review.shown_paise, 'Not recorded')}</dd>
            </div>
            <div>
              <dt>Server response</dt>
              <dd>{status ? `HTTP ${status}` : 'Not recorded'}</dd>
            </div>
            <div>
              <dt>Saved order</dt>
              <dd className={conflict}>{amount(review.saved_paise, 'None')}</dd>
            </div>
          </dl>
        </>
      ) : (
        <h2>Was the right amount saved?</h2>
      )}
      <button type="button" className="quiet" onClick={load}>
        {review ? 'Check again' : 'Check this order'}
      </button>
      {failed && (
        <p role="alert" className="conflict">
          The check is not available. Try again.
        </p>
      )}
    </section>
  )
}

function amount(paise: number | null, missing: string): string {
  return paise === null ? missing : rupees(paise)
}

function Headline({ review }: { review: Review }) {
  const { verdict, shown_paise: shown, saved_paise: saved } = review
  if (verdict === 'amount_mismatch' && shown !== null && saved !== null) {
    return (
      <h2 className="conflict">
        ✕ The page showed {rupees(shown)}. The order saved {rupees(saved)}.
      </h2>
    )
  }
  if (verdict === 'saved_despite_failure') {
    return (
      <h2 className="conflict">
        ✕ The page showed a failure, but an order was saved.
      </h2>
    )
  }
  if (verdict === 'success_without_order') {
    return (
      <h2 className="conflict">
        ✕ The page showed success, but no order was saved.
      </h2>
    )
  }
  if (verdict === 'match') {
    return (
      <h2 className="agree">
        ✓ The page and the saved record agree.
      </h2>
    )
  }
  return <h2>? We couldn’t verify the saved order.</h2>
}
