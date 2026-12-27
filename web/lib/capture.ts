// Records the shop page in memory and uploads the clip only if it is worth keeping.
// It never decides a verdict, and losing a clip never affects an order.
import type { Outcome } from './observe'
import { pollReview } from './review'

export type Retention = 'all' | 'errors' | 'selective' | 'off'

const MAX_JSON = 2 * 1024 * 1024
const MAX_GZIP = 1024 * 1024
const MAX_MS = 30_000
const AFTER_RESULT_MS = 1000

type Recorder = typeof import('@rrweb/record')['record']

export class Capture {
  private record: Recorder | null = null
  private stopRecording: (() => void) | undefined
  private events: string[] = []
  private bytes = 0
  private secrets = new Set<string>()
  private ordering = false
  private failed = false
  private closed = false
  private limit: ReturnType<typeof setTimeout> | undefined
  private settling: AbortController | null = null

  constructor(private readonly retention: Retention) {}

  async start(): Promise<void> {
    if (this.retention === 'off') return
    const { record } = await import('@rrweb/record')
    if (this.closed) return
    this.record = record
    this.resume()
  }

  /** Mark a click on "Place order". A retry continues the same clip. */
  submitted(seq: number): void {
    this.settling?.abort()
    if (!this.stopRecording) this.resume()
    this.ordering = true
    this.startTimer()
    this.mark('submit', seq)
  }

  /** Mark the visible result, then decide whether to keep the clip. */
  finished(checkoutId: string, seq: number, outcome: Outcome): void {
    if (outcome === 'failure') this.failed = true
    if (this.events.length === 0) return
    this.mark('result', seq)
    const settling = new AbortController()
    this.settling = settling
    setTimeout(() => {
      if (settling.signal.aborted) return
      this.pause()
      void this.settle(checkoutId, settling.signal)
    }, AFTER_RESULT_MS)
  }

  /** The shopper left the page. A clip with a result can still be sent. */
  leave(): void {
    this.closed = true
    this.pause()
    if (!this.settling || this.settling.signal.aborted) this.clear()
  }

  private close(): void {
    this.closed = true
    this.settling?.abort()
    this.pause()
    this.clear()
  }

  private resume(): void {
    if (this.closed || !this.record) return
    this.stopRecording = this.record({
      maskAllInputs: true,
      blockSelector: '[data-private]',
      // Hide all text unless the page says it is public.
      maskTextSelector: '*',
      maskTextFn: (text, element) => (element?.closest('[data-public]') ? text : text.replace(/\S/g, '*')),
      emit: (event) => this.append(JSON.stringify(event, withoutQuery)),
    })
    this.startTimer()
  }

  private startTimer(): void {
    clearTimeout(this.limit)
    this.limit = setTimeout(() => this.expire(), MAX_MS)
  }

  private pause(): void {
    clearTimeout(this.limit)
    // Note what must not leak while the page is still there to read.
    for (const secret of privateStrings()) this.secrets.add(secret)
    this.stopRecording?.()
    this.stopRecording = undefined
  }

  /** While the shopper is only looking, start over instead of growing forever. */
  private expire(): void {
    this.pause()
    if (this.ordering) return
    this.clear()
    this.resume()
  }

  private mark(name: 'submit' | 'result', seq: number): void {
    if (this.stopRecording) this.record?.addCustomEvent(name, { seq })
  }

  private append(event: string): void {
    this.bytes += new TextEncoder().encode(event).length + 1
    if (this.bytes > MAX_JSON - 100) {
      // A cut clip would not play, so give the whole clip up.
      this.close()
      return
    }
    this.events.push(event)
  }

  private clear(): void {
    this.events = []
    this.bytes = 0
  }

  private async settle(checkoutId: string, signal: AbortSignal): Promise<void> {
    const keep = await this.worthKeeping(checkoutId, signal)
    if (signal.aborted) return
    if (keep) await this.upload(checkoutId)
    this.close()
  }

  private async worthKeeping(checkoutId: string, signal: AbortSignal): Promise<boolean> {
    if (this.retention === 'all') return true
    if (this.retention === 'errors') return this.failed
    // Drop the clip only once the page and the saved order are known to agree.
    const review = await pollReview(
      checkoutId,
      ({ state, verdict }) => state === 'ready' && verdict !== 'unknown',
      signal,
    )
    return review?.verdict !== 'match'
  }

  private async upload(checkoutId: string): Promise<void> {
    if (this.events.length < 2) return
    const text = `{"version":1,"events":[${this.events.join(',')}]}`
    if ([...this.secrets].some((secret) => text.includes(secret))) return
    const stream = new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'))
    const body = await new Response(stream).blob()
    if (body.size > MAX_GZIP) return
    await fetch(`/api/checkouts/${checkoutId}/capture`, {
      method: 'PUT',
      headers: { 'content-type': 'application/gzip' },
      body,
    }).catch(() => undefined)
  }
}

/** Links can carry private values after the "?". */
function withoutQuery(key: string, value: unknown): unknown {
  return key === 'href' && typeof value === 'string' ? value.replace(/[?#].*/, '') : value
}

/** Every text, word, value and attribute inside a private area, as it would look in JSON. */
function privateStrings(): string[] {
  const found: string[] = []
  const addText = (text: string) => found.push(text.trim(), ...text.split(/\s+/))
  for (const element of document.querySelectorAll('[data-private], [data-private] *')) {
    if (element instanceof HTMLInputElement) addText(element.value)
    for (const { name, value } of element.attributes) {
      if (!['class', 'style', 'type', 'data-private'].includes(name)) found.push(value)
    }
    for (const node of element.childNodes) {
      if (node.nodeType === Node.TEXT_NODE) addText(node.nodeValue ?? '')
    }
  }
  return found.filter((text) => text.length >= 4).map((text) => JSON.stringify(text).slice(1, -1))
}
