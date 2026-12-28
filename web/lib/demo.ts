import { readFile } from 'node:fs/promises'
import { join } from 'node:path'

export type Demo = { recorded_at: string }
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
