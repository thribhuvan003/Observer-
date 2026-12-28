'use client'

import { Play } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from '@/components/ui/dialog'

export function DemoFilm({ recorded }: { recorded: string }) {
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button variant="outline" className="h-12 px-6 text-base font-semibold">
          <Play /> Watch a wrong price
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-4xl">
        <DialogTitle>How it works</DialogTitle>
        <video
          controls
          playsInline
          preload="none"
          poster="/demo/poster.webp"
          className="aspect-video w-full rounded-md border"
        >
          <source src="/demo/checkout.mp4" type="video/mp4" />
          <track kind="captions" srcLang="en" label="English" src="/demo/checkout.en.vtt" />
          Your browser can’t play this video.
        </video>
        <DialogDescription>
          Recorded run, {recorded}.{' '}
          <a href="/demo/checkout.en.vtt" download className="text-primary underline underline-offset-4">
            Transcript
          </a>
        </DialogDescription>
      </DialogContent>
    </Dialog>
  )
}
