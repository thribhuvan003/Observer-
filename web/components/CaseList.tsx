'use client'

import Link from 'next/link'
import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { rupees, type Summary, VERDICTS, type Verdict } from '@/lib/review'
import { cn } from '@/lib/utils'

type Page = { items: Summary[]; next: string | null }

const FILTERS = ['all', ...Object.keys(VERDICTS)] as ('all' | Verdict)[]
const TONE = { bad: 'text-destructive', good: 'text-confirmed', plain: 'text-muted-foreground' }
const MARK = { bad: '✕', good: '✓', plain: '?' }

async function load(filter: string, after?: string | null): Promise<Page> {
  const query = new URLSearchParams({ limit: '25' })
  if (filter !== 'all') query.set('verdict', filter)
  if (after) query.set('after', after)
  const response = await fetch(`/api/reviews?${query}`, { cache: 'no-store' })
  if (!response.ok) throw new Error(`HTTP ${response.status}`)
  return response.json()
}

export function CaseList() {
  const [filter, setFilter] = useState<string>('all')
  const [page, setPage] = useState<Page | null>(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    let current = true
    setFailed(false)
    load(filter).then(
      (found) => current && setPage(found),
      () => current && setFailed(true),
    )
    return () => {
      current = false
    }
  }, [filter])

  async function more() {
    if (!page?.next) return
    const found = await load(filter, page.next).catch(() => null)
    if (!found) return setFailed(true)
    // The list may have changed while this was loading.
    setPage((now) => (now === page ? { items: [...page.items, ...found.items], next: found.next } : now))
  }

  return (
    <>
      <ToggleGroup
        type="single"
        value={filter}
        onValueChange={(value) => value && setFilter(value)}
        aria-label="Filter"
        className="flex-wrap"
      >
        {FILTERS.map((name) => (
          <ToggleGroupItem key={name} value={name} className="h-11 px-4 text-base">
            {name === 'all' ? 'All' : VERDICTS[name].label}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
      <p className="mt-3 text-muted-foreground">Unknown means there isn’t enough proof to say either way.</p>

      {failed && (
        <p role="alert" className="mt-4 text-destructive">
          Orders are not available.
        </p>
      )}
      {page?.items.length === 0 && <p className="mt-6">No orders here yet.</p>}
      {!!page?.items.length && (
        <Table className="mt-5 text-base">
          <TableHeader>
            <TableRow>
              <TableHead>Result</TableHead>
              <TableHead className="text-right">Shown</TableHead>
              <TableHead className="text-right">Saved</TableHead>
              <TableHead className="hidden text-right sm:table-cell">Time</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {page.items.map((item) => (
              <Row key={item.checkout_id} item={item} />
            ))}
          </TableBody>
        </Table>
      )}
      {page?.next && (
        <Button variant="outline" className="mt-4 h-11 px-5 text-base" onClick={more}>
          More
        </Button>
      )}
    </>
  )
}

function Row({ item }: { item: Summary }) {
  const verdict = item.verdict && VERDICTS[item.verdict]
  const tone = verdict ? verdict.tone : 'plain'
  return (
    <TableRow className="relative h-14">
      <TableCell className={cn('font-semibold', TONE[tone])}>
        <Link href={`/cases/${item.checkout_id}`} className="after:absolute after:inset-0">
          <span aria-hidden>{MARK[tone]} </span>
          {verdict ? verdict.label : 'Checking'}
        </Link>
      </TableCell>
      <TableCell className="text-right">{item.shown_paise === null ? '–' : rupees(item.shown_paise)}</TableCell>
      <TableCell className="text-right">{item.saved_paise === null ? '–' : rupees(item.saved_paise)}</TableCell>
      <TableCell className="hidden text-right text-muted-foreground sm:table-cell">
        {new Date(item.created_at).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}
      </TableCell>
    </TableRow>
  )
}
