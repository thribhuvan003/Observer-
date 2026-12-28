'use client'

import { Fragment, type ReactNode, useEffect, useState } from 'react'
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
    // The replay of a wrong order arrives a moment after the verdict.
    const settled = ({ verdict, capture }: Review) =>
      !!verdict && verdict !== 'unknown' && (VERDICTS[verdict].tone === 'good' || capture === 'stored')
    pollReview(checkoutId, settled, stop.signal, setReview)
      .catch(() => null)
      .then((found) => setFailed(!found && !stop.signal.aborted))
    return () => stop.abort()
  }, [checkoutId, round])

  if (!review) {
    return <h1 className="text-4xl sm:text-5xl">{failed ? 'Order not found.' : 'Checking…'}</h1>
  }

  const index = tryIndex ?? review.attempts.length - 1
  const pending = review.state === 'pending' || review.verdict === 'unknown'

  return (
    <>
      <h1 className="max-w-4xl text-4xl leading-[1.08] sm:text-5xl">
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

      <div className="mt-10">
        <Timeline
          review={review}
          attempt={review.attempts[index]}
          onSelect={
            review.capture === 'stored'
              ? (moment) => setJump({ moment, seq: review.attempts[index]?.seq ?? 0 })
              : undefined
          }
        />
      </div>

      <div className="mt-12 grid items-start gap-x-12 gap-y-8 lg:grid-cols-[3fr_2fr]">
        {review.capture === 'stored' && <Replay checkoutId={checkoutId} jump={jump} />}
        <div className="grid divide-y *:py-6 *:first:pt-0">
          {review.verdict && VERDICTS[review.verdict].tone === 'bad' && (
            <Action title="Find the cause" note="A first hint for the developer.">
              <Explain checkoutId={checkoutId} />
            </Action>
          )}
          {review.verdict === 'amount_mismatch' && review.shown_paise !== null && (
            <Action title="Stop it coming back" note="Save these clicks as a test. It fails until the bug is fixed.">
              <Export checkoutId={checkoutId} shownPaise={review.shown_paise} />
            </Action>
          )}
          {pending && (
            <div>
              <Button variant="outline" className="h-11 px-5 text-base" onClick={() => setRound(round + 1)}>
                Check again
              </Button>
            </div>
          )}
          <details className="text-sm text-muted-foreground">
            <summary className="min-h-11 cursor-pointer py-3 text-base">Details</summary>
            <dl className="grid gap-x-4 gap-y-1 break-all font-mono sm:grid-cols-[auto_1fr]">
              <dt>order</dt>
              <dd>{review.checkout_id}</dd>
              <dt>shop version</dt>
              <dd>{review.release}</dd>
              {review.attempts.map(({ attempt_id: id, seq, trace_id: trace }) => (
                <Fragment key={id}>
                  <dt>log ID {seq}</dt>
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

function Action({ title, note, children }: { title: string; note: string; children: ReactNode }) {
  return (
    <section>
      <h2 className="text-xl">{title}</h2>
      <p className="mt-1 mb-4 text-muted-foreground">{note}</p>
      {children}
    </section>
  )
}
