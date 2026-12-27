'use client'

import { Fragment, useEffect, useState } from 'react'
import { Explain } from '@/components/Explain'
import { Export } from '@/components/Export'
import { type Jump, Replay } from '@/components/Replay'
import { Timeline } from '@/components/Timeline'
import { Button } from '@/components/ui/button'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { headline, pollReview, type Review, VERDICTS } from '@/lib/review'

/** One order: what happened, the replay, and the test. */
export function Evidence({ checkoutId }: { checkoutId: string }) {
  const [review, setReview] = useState<Review | null>(null)
  const [failed, setFailed] = useState(false)
  const [round, setRound] = useState(0)
  const [tryIndex, setTryIndex] = useState<number | null>(null)
  const [jump, setJump] = useState<Jump | null>(null)

  useEffect(() => {
    const stop = new AbortController()
    const settled = (found: Review) => found.state === 'ready' && found.verdict !== 'unknown'
    pollReview(checkoutId, settled, stop.signal, setReview)
      .catch(() => null)
      .then((found) => setFailed(!found && !stop.signal.aborted))
    return () => stop.abort()
  }, [checkoutId, round])

  if (!review) {
    return <h1 className="text-3xl font-semibold">{failed ? 'Order not found.' : 'Checking…'}</h1>
  }

  const index = tryIndex ?? review.attempts.length - 1
  const pending = review.state === 'pending' || review.verdict === 'unknown'

  return (
    <>
      <h1 className="max-w-3xl text-3xl leading-tight font-semibold tracking-tight text-balance sm:text-4xl">
        <span aria-live="polite">{headline(review)}</span>
      </h1>

      {review.attempts.length > 1 && (
        <ToggleGroup
          type="single"
          variant="outline"
          aria-label="Try"
          className="mt-5"
          value={String(index)}
          onValueChange={(value) => value && setTryIndex(Number(value))}
        >
          {review.attempts.map((attempt, position) => (
            <ToggleGroupItem key={attempt.attempt_id} value={String(position)} className="h-11 px-4">
              Try {position + 1}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      )}

      <div className="mt-6">
        <Timeline
          review={review}
          attempt={review.attempts[index]}
          onSelect={review.capture === 'stored' ? (moment) => setJump({ moment, seq: review.attempts[index]?.seq ?? 0 }) : undefined}
        />
      </div>

      <div className="mt-7 grid items-start gap-6 lg:grid-cols-[55fr_45fr]">
        {review.capture === 'stored' && <Replay checkoutId={checkoutId} jump={jump} />}
        <div>
          <div className="flex flex-wrap gap-3">
            {review.verdict === 'amount_mismatch' && review.shown_paise !== null && (
              <Export checkoutId={checkoutId} shownPaise={review.shown_paise} />
            )}
            {review.verdict && VERDICTS[review.verdict].tone === 'bad' && <Explain checkoutId={checkoutId} />}
          </div>
          {pending && (
            <Button variant="outline" className="h-11 px-5 text-base" onClick={() => setRound(round + 1)}>
              Check again
            </Button>
          )}
          <details className="mt-3 text-sm text-muted-foreground">
            <summary className="min-h-11 cursor-pointer py-3">Details</summary>
            <dl className="grid gap-x-4 gap-y-1 break-all font-mono sm:grid-cols-[auto_1fr]">
              <dt>checkout</dt>
              <dd>{review.checkout_id}</dd>
              <dt>release</dt>
              <dd>{review.release}</dd>
              {review.attempts.map(({ attempt_id: id, seq, trace_id: trace }) => (
                <Fragment key={id}>
                  <dt>trace {seq}</dt>
                  <dd>{trace ?? 'none'}</dd>
                </Fragment>
              ))}
            </dl>
          </details>
        </div>
      </div>
    </>
  )
}
