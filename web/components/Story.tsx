'use client'

import { useState } from 'react'
import { Timeline } from '@/components/Timeline'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import type { Review } from '@/lib/review'

export type Recorded = { name: string; review: Review }

/** Real recorded orders. Pick one and follow it from the screen to the database. */
export function Story({ cases, recorded }: { cases: Recorded[]; recorded: string }) {
  const [name, setName] = useState(cases[0]?.name ?? '')
  const current = cases.find((item) => item.name === name)
  if (!current) return null

  return (
    <section aria-label="Recorded orders" className="mt-8 rounded-lg border bg-white p-5 sm:p-7">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <ToggleGroup
          type="single"
          value={name}
          onValueChange={(value) => value && setName(value)}
          aria-label="Order"
          className="-ml-2 flex-wrap"
        >
          {cases.map((item) => (
            <ToggleGroupItem key={item.name} value={item.name} className="h-11 rounded-md px-3 text-base">
              {item.name}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
        <span className="text-sm text-muted-foreground">Recorded run, {recorded}</span>
      </div>
      <Timeline review={current.review} />
    </section>
  )
}
