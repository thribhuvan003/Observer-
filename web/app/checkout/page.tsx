import { Shop } from '@/components/Shop'
import type { Retention } from '@/lib/capture'

export const dynamic = 'force-dynamic'

const MODES: Retention[] = ['all', 'errors', 'selective', 'off']

export default function CheckoutPage() {
  const mode = MODES.find((name) => name === process.env.RETENTION) ?? 'selective'
  return <Shop retention={mode} />
}
