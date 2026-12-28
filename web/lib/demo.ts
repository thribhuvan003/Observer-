import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { API_URL } from '@/lib/api'
import type { Recorded } from '@/components/Story'

export type Demo = { recorded_at: string; cases: Recorded[] }
export type Results = {
  checkouts: number
  planted: number
  found: { name: string; count: number }[]
  false_alarms: number
  stored_all_bytes: number
  stored_kept_bytes: number
  clips_kept: number
  miss: string
}

async function read<T>(name: string): Promise<T | null> {
  try {
    return JSON.parse(await readFile(join(process.cwd(), 'public/demo', name), 'utf8'))
  } catch {
    return null
  }
}

export const readDemo = () => read<Demo>('manifest.json')
export const readResults = () => read<Results>('results.json')

/** The newest wrong order on this machine, if there is one. */
export async function latestWrongOrder(): Promise<string | null> {
  try {
    const response = await fetch(new URL('/api/reviews?verdict=amount_mismatch&limit=1', API_URL), {
      cache: 'no-store',
      signal: AbortSignal.timeout(2000),
    })
    return (await response.json()).items[0]?.checkout_id ?? null
  } catch {
    return null
  }
}
