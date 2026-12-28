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
    <section aria-label="Recorded orders">
      <h2 className="text-3xl sm:text-4xl">Follow one order.</h2>
      <div className="mt-5 mb-8 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <ToggleGroup
          type="single"
          value={name}
          onValueChange={(value) => value && setName(value)}
          aria-label="Order"
          className="flex-wrap"
        >
          {cases.map((item) => (
            <ToggleGroupItem key={item.name} value={item.name} className="h-11 px-4 text-base">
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
