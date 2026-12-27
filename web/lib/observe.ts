// Records what the page showed. It reads rendered text only, never app state,
// and it never makes the shopper wait.

export type Outcome = 'success' | 'failure' | 'unknown'
export type Attempt = { checkoutId: string; attemptId: string; seq: number }

export const RESULT_TEXT = {
  success: 'Order placed',
  failure: 'Order failed',
} as const

const RUPEES = /^₹((?:[1-9]\d{0,2})|(?:[1-9]\d?(?:,\d{2})*,\d{3}))(?:\.(\d{2}))?$/
const MAX_PAISE = 99_999_999

/** "₹1,00,000" gives 10000000. Anything unusual gives null, not a guess. */
export function parseRupees(text: string): number | null {
  const match = RUPEES.exec(text.trim())
  if (!match?.[1]) return null
  const paise = Number(match[1].replaceAll(',', '')) * 100 + Number(match[2] ?? 0)
  return paise <= MAX_PAISE ? paise : null
}

/** The one visible element that matches, or null if there are none or several. */
function onlyVisible(selector: string): HTMLElement | null {
  const found = document.querySelectorAll<HTMLElement>(selector)
  const element = found.length === 1 ? found[0] : undefined
  if (!element) return null
  const box = element.getBoundingClientRect()
  const visible =
    box.width > 0 &&
    box.height > 0 &&
    element.checkVisibility({ opacityProperty: true, visibilityProperty: true })
  return visible ? element : null
}

/** The total on screen and the quote it belongs to. */
export function readTotal(): { paise: number; quoteId: string } | null {
  const element = onlyVisible('[data-total]')
  const paise = element && parseRupees(element.innerText)
  const quoteId = element?.dataset.quoteId
  return paise && quoteId ? { paise, quoteId } : null
}

export function readOutcome(): Outcome {
  const text = onlyVisible('[data-result]')?.innerText.trim()
  if (text === RESULT_TEXT.success) return 'success'
  if (text === RESULT_TEXT.failure) return 'failure'
  return 'unknown'
}

export function sendSubmit(attempt: Attempt, paise: number): void {
  void send(attempt, { kind: 'submit', amount_paise: paise })
}

export function sendResult(attempt: Attempt, outcome: Outcome): void {
  void send(attempt, { kind: 'result', outcome })
}

/** Try twice, then give up. A missing record later reads as "unknown". */
async function send(attempt: Attempt, detail: object): Promise<void> {
  const body = JSON.stringify({
    event_id: crypto.randomUUID(),
    attempt_id: attempt.attemptId,
    seq: attempt.seq,
    ...detail,
  })
  for (let tries = 0; tries < 2; tries++) {
    try {
      const response = await fetch(`/api/checkouts/${attempt.checkoutId}/observations`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body,
        keepalive: true,
        signal: AbortSignal.timeout(3000),
      })
      if (response.status < 500) return
    } catch {
      // Lost evidence is allowed. A blocked checkout is not.
    }
  }
}
