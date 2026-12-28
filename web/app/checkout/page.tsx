import { Shop } from '@/components/Shop'
import type { Retention } from '@/lib/capture'

export const dynamic = 'force-dynamic'

const MODES: Retention[] = ['all', 'errors', 'selective', 'off']

export default async function CheckoutPage({ searchParams }: { searchParams: Promise<{ demo?: string }> }) {
  const { demo } = await searchParams
  const mode = MODES.find((name) => name === process.env.RETENTION) ?? 'selective'
  return <Shop retention={mode} loseReply={demo === 'lost-reply'} />
}
