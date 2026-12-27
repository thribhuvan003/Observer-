'use client'

import { motion } from 'motion/react'
import { useState } from 'react'
import { Button } from '@/components/ui/button'

type Explanation = { cause: string; check: string; source: 'rule' | 'model' }

/** Where to look first. The verdict is already settled. */
export function Explain({ checkoutId }: { checkoutId: string }) {
  const [state, setState] = useState<'idle' | 'asking' | 'failed' | Explanation>('idle')

  async function ask() {
    setState('asking')
    const response = await fetch(`/api/checkouts/${checkoutId}/explain`, { method: 'POST' }).catch(() => null)
    setState(response?.ok ? await response.json() : 'failed')
  }

  if (typeof state === 'string') {
    return (
      <>
        <Button variant="outline" className="h-11 px-5 text-base" onClick={ask} disabled={state === 'asking'}>
          {state === 'asking' ? 'Looking…' : 'Why?'}
        </Button>
        {state === 'failed' && <p role="alert">No answer. Try again.</p>}
      </>
    )
  }
  return (
    <motion.div role="status" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="basis-full">
      <p className="text-lg font-semibold">{state.cause}</p>
      <p className="mt-1">{state.check}</p>
      {state.source === 'model' && <p className="mt-1 text-sm text-muted-foreground">Written by AI. Check it.</p>}
    </motion.div>
  )
}
