import type { Outcome } from './observe'

export type Verdict =
  | 'match'
  | 'amount_mismatch'
  | 'saved_despite_failure'
  | 'success_without_order'
  | 'unknown'

export type Attempt = {
  seq: number
  attempt_id: string
  shown_paise: number | null
  http_status: number | null
  outcome: Outcome | null
  trace_id: string | null
}

export type Summary = {
  checkout_id: string
  created_at: string
  release: string
  state: 'pending' | 'ready'
  verdict: Verdict | null
  shown_paise: number | null
  saved_paise: number | null
  reasons: string[]
  capture: 'absent' | 'stored'
  revision: number
}

export type Review = Summary & { attempts: Attempt[] }

export const VERDICTS: Record<Verdict, { label: string; tone: 'bad' | 'good' | 'plain' }> = {
  amount_mismatch: { label: 'Wrong total', tone: 'bad' },
  saved_despite_failure: { label: 'Failed, but saved', tone: 'bad' },
  success_without_order: { label: 'Not saved', tone: 'bad' },
  match: { label: 'Correct', tone: 'good' },
  unknown: { label: 'Unknown', tone: 'plain' },
}

export function rupees(paise: number): string {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: paise % 100 ? 2 : 0,
  }).format(paise / 100)
}

export function headline(review: Review): string {
  switch (review.verdict) {
    case 'amount_mismatch':
      return `The customer saw ${rupees(review.shown_paise ?? 0)}. The order saved ${rupees(review.saved_paise ?? 0)}.`
    case 'saved_despite_failure':
      return 'The page said it failed. The order was saved.'
    case 'success_without_order':
      return 'The page said it worked. No order was saved.'
    case 'match':
      return review.saved_paise === null ? 'It failed, and the page said so.' : 'The page and the order agree.'
    case 'unknown':
      return 'We couldn’t verify the saved order.'
    default:
      return 'Checking…'
  }
}

const WAITS = [500, 1000, 2000, 2000, 2000, 2000]

/** Ask again, more and more slowly, until `done` or about 10 seconds have passed. */
export async function pollReview(
  checkoutId: string,
  done: (review: Review) => boolean,
  signal: AbortSignal,
  onAnswer?: (review: Review) => void,
): Promise<Review | null> {
  let last: Review | null = null
  for (const wait of [0, ...WAITS]) {
    await new Promise((resolve) => setTimeout(resolve, wait))
    if (signal.aborted) return null
    const response = await fetch(`/api/checkouts/${checkoutId}/review`, { cache: 'no-store', signal }).catch(() => null)
    if (response?.status === 404) return null
    if (!response?.ok) continue
    last = await response.json()
    if (!last || signal.aborted) return null
    onAnswer?.(last)
    if (done(last)) return last
  }
  return last
}
