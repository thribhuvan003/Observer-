'use client'

import { useState } from 'react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog'
import { rupees } from '@/lib/review'

export function Export({ checkoutId, shownPaise }: { checkoutId: string; shownPaise: number }) {
  const [state, setState] = useState<'ask' | 'saved' | 'failed'>('ask')

  async function save() {
    const response = await fetch(`/api/checkouts/${checkoutId}/export`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ expected_paise: shownPaise }),
    }).catch(() => null)
    if (!response?.ok) return setState('failed')
    const link = document.createElement('a')
    link.href = URL.createObjectURL(await response.blob())
    link.download = `case-${checkoutId.slice(0, 8)}.json`
    link.click()
    URL.revokeObjectURL(link.href)
    setState('saved')
  }

  return (
    <Dialog onOpenChange={() => setState('ask')}>
      <DialogTrigger asChild>
        <Button className="h-11 px-5 text-base">Make a test</Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Should this order be {rupees(shownPaise)}?</DialogTitle>
          <DialogDescription>
            The test repeats these clicks. It fails until the right total is saved.
          </DialogDescription>
        </DialogHeader>
        <Button className="h-11 text-base" onClick={save} disabled={state === 'saved'}>
          {state === 'saved' ? 'Saved' : 'Yes, save the test'}
        </Button>
        <p role="status" className="text-sm empty:hidden">
          {state === 'saved' && 'Run it: bash scripts/pair.sh <file>'}
          {state === 'failed' && 'This order can’t become a test.'}
        </p>
      </DialogContent>
    </Dialog>
  )
}
