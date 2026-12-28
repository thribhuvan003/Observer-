'use client'

import { Check, Database, Minus, MonitorSmartphone, Server, Tag, X } from 'lucide-react'
import { motion, useReducedMotion } from 'motion/react'
import { RESULT_TEXT } from '@/lib/observe'
import { type Attempt, type Review, rupees } from '@/lib/review'
import { cn } from '@/lib/utils'

const STATUS: Record<number, string> = { 200: 'OK', 201: 'Created' }

export type Moment = 'submit' | 'result'
type Tone = 'plain' | 'good' | 'bad'
type Stop = { label: string; value: string; tone: Tone; Icon: typeof Server; moment?: Moment }

/** One order, from the price on screen to the saved row. */
function stops(review: Review, attempt: Attempt | undefined): Stop[] {
  const status = attempt?.http_status ?? null
  const outcome = attempt?.outcome ?? null
  const wrongTotal = review.verdict === 'amount_mismatch'
  const wrongMessage = review.verdict === 'saved_despite_failure' || review.verdict === 'success_without_order'
  const conflict = wrongTotal || wrongMessage
  const shown = attempt?.shown_paise ?? null
  return [
    {
      label: 'Shown at checkout',
      value: shown === null ? 'Not seen' : rupees(shown),
      tone: wrongTotal ? 'bad' : 'plain',
      Icon: Tag,
      moment: 'submit',
    },
    {
      label: 'Server response',
      value: status === null ? 'None' : `${status} ${STATUS[status] ?? 'Refused'}`,
      tone: 'plain',
      Icon: Server,
    },
    {
      label: 'Page said',
      value: outcome === 'success' || outcome === 'failure' ? RESULT_TEXT[outcome] : 'Not seen',
      tone: wrongMessage ? 'bad' : 'plain',
      Icon: MonitorSmartphone,
      moment: 'result',
    },
    {
      label: 'Saved order',
      value: review.saved_paise === null ? 'None' : rupees(review.saved_paise),
      tone: conflict ? 'bad' : review.verdict === 'match' ? 'good' : 'plain',
      Icon: Database,
    },
  ]
}

const COLOR: Record<Tone, string> = {
  plain: 'text-foreground',
  good: 'text-confirmed',
  bad: 'text-destructive',
}

export function Timeline({
  review,
  attempt = review.attempts.at(-1),
  onSelect,
}: {
  review: Review
  attempt?: Attempt
  onSelect?: (moment: Moment) => void
}) {
  const still = useReducedMotion()
  const step = still ? 0 : 0.35
  const list = stops(review, attempt)

  return (
    <ol className="grid gap-0 md:grid-cols-[1fr_1fr_1fr_auto]" key={`${review.checkout_id}-${attempt?.seq}`}>
      {list.map(({ label, value, tone, Icon, moment }, index) => {
        const last = index === list.length - 1
        const Mark = tone === 'bad' ? X : tone === 'good' ? Check : Minus
        const body = (
          <>
            <span className="block text-sm text-muted-foreground">{label}</span>
            <span
              className={cn(
                'mt-1 block text-2xl font-bold tracking-[-0.03em] lg:text-[2rem]',
                COLOR[tone],
                tone === 'bad' && 'underline decoration-2 underline-offset-4',
              )}
            >
              {value}
            </span>
          </>
        )
        return (
          <li key={label} className="relative flex gap-4 pb-6 last:pb-0 md:block md:pb-0">
            {!last && (
              <motion.span
                aria-hidden
                className={cn(
                  'absolute top-10 bottom-0 left-5 w-0.5 origin-top md:top-5 md:right-0 md:bottom-auto md:left-10 md:h-0.5 md:w-auto md:origin-left',
                  index === 2 && list[3]?.tone === 'bad' ? 'bg-destructive' : 'bg-foreground/25',
                )}
                initial={{ scale: still ? 1 : 0 }}
                animate={{ scale: 1 }}
                transition={{ delay: step * index + step / 2, duration: step }}
              />
            )}
            <motion.span
              aria-hidden
              className={cn(
                'relative z-10 grid size-10 shrink-0 place-items-center rounded-full border bg-white',
                tone === 'bad' && 'border-destructive bg-destructive text-white',
                tone === 'good' && 'border-confirmed bg-confirmed text-white',
              )}
              initial={{ scale: still ? 1 : 0.6, opacity: still ? 1 : 0 }}
              animate={{ scale: 1, opacity: 1 }}
              transition={{ delay: step * index, duration: 0.2 }}
            >
              {tone === 'plain' ? <Icon size={18} /> : <Mark size={20} strokeWidth={3} />}
            </motion.span>
            <motion.div
              className="min-w-0 md:mt-3 md:pr-4"
              initial={{ opacity: still ? 1 : 0, y: still ? 0 : 6 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: step * index + 0.1, duration: 0.25 }}
            >
              {moment && onSelect ? (
                <button
                  type="button"
                  onClick={() => onSelect(moment)}
                  className="-m-1 min-h-11 cursor-pointer rounded-md p-1 text-left hover:bg-accent"
                >
                  {body}
                  <span className="sr-only">. Show this moment in the replay</span>
                </button>
              ) : (
                body
              )}
            </motion.div>
          </li>
        )
      })}
    </ol>
  )
}
