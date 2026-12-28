'use client'

import '@rrweb/replay/dist/style.css'
import { Pause, Play } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type { Moment } from '@/components/Timeline'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

type Player = InstanceType<(typeof import('@rrweb/replay'))['Replayer']>
type Event = {
  type: number
  timestamp: number
  data: { tag?: string; payload?: { seq: number }; width?: number; height?: number }
}
type State = 'idle' | 'loading' | 'ready' | 'missing'

const META = 4
const CUSTOM = 5
export type Jump = { moment: Moment; seq: number }

async function download(checkoutId: string): Promise<Event[]> {
  const response = await fetch(`/api/checkouts/${checkoutId}/capture`)
  if (!response.ok || !response.body) throw new Error(`HTTP ${response.status}`)
  const stream = response.body.pipeThrough(new DecompressionStream('gzip'))
  const clip = await new Response(stream).json()
  if (clip.version !== 1) throw new Error('unknown version')
  return clip.events
}

/** Plays a stored clip. Nothing is downloaded until someone asks for it. */
export function Replay({ checkoutId, jump }: { checkoutId: string; jump: Jump | null }) {
  const [state, setState] = useState<State>('idle')
  const [playing, setPlaying] = useState(false)
  const [position, setPosition] = useState(0)
  const [length, setLength] = useState(0)
  const [ratio, setRatio] = useState(16 / 9)
  const [skipped, setSkipped] = useState(false)
  const frame = useRef<HTMLDivElement>(null)
  const opening = useRef<Promise<Player | null> | null>(null)
  const player = useRef<Player | null>(null)
  const resizing = useRef<ResizeObserver | null>(null)
  const events = useRef<Event[]>([])

  useEffect(
    () => () => {
      resizing.current?.disconnect()
      player.current?.destroy()
    },
    [],
  )

  useEffect(() => {
    if (!playing) return
    const timer = setInterval(() => setPosition(player.current?.getCurrentTime() ?? 0), 100)
    return () => clearInterval(timer)
  }, [playing])

  /** Two quick clicks share one player. */
  function open(): Promise<Player | null> {
    opening.current ??= build()
    return opening.current
  }

  async function build(): Promise<Player | null> {
    setState('loading')
    try {
      const [{ Replayer }, clip] = await Promise.all([import('@rrweb/replay'), download(checkoutId)])
      const root = frame.current
      if (!root) return null
      events.current = clip
      const { width = 1280, height = 900 } = clip.find((event) => event.type === META)?.data ?? {}
      // Wide pages are mostly empty near the bottom, so crop them to 16:9.
      // Very tall ones are cut at the bottom.
      setRatio(Math.max(width > height ? 16 / 9 : 1 / 2, width / height))
      const next = new Replayer(clip as ConstructorParameters<typeof Replayer>[0], {
        root,
        mouseTail: false,
        showWarning: false,
        triggerFocus: false,
      })
      next.on('finish', () => setPlaying(false))
      const fit = () => {
        next.wrapper.style.transformOrigin = '0 0'
        next.wrapper.style.transform = `scale(${root.clientWidth / width})`
      }
      resizing.current = new ResizeObserver(fit)
      resizing.current.observe(root)
      player.current = next
      setLength(next.getMetaData().totalTime)
      setState('ready')
      return next
    } catch {
      setState('missing')
      return null
    }
  }

  async function play() {
    const ready = await open()
    if (!ready) return
    setSkipped(false)
    ready.play(position >= length ? 0 : position)
    setPlaying(true)
  }

  function seek(time: number) {
    player.current?.pause(time)
    setPlaying(false)
    setPosition(time)
  }

  useEffect(() => {
    if (!jump) return
    void open().then((ready) => {
      const start = events.current[0]?.timestamp ?? 0
      const mark = events.current.find(
        ({ type, data }) => type === CUSTOM && data.tag === jump.moment && data.payload?.seq === jump.seq,
      )
      setSkipped(!!ready && !mark)
      // Stop just after the mark so the frame shows the page at that moment.
      if (ready && mark) seek(mark.timestamp - start + (jump.moment === 'result' ? 300 : 0))
    })
  }, [jump])

  return (
    <figure className="overflow-hidden rounded-xl border bg-white" aria-label="Replay">
      <div className="relative">
        <div ref={frame} className="relative overflow-hidden bg-muted" style={{ aspectRatio: ratio }} inert />
        <p
          role="status"
          className={cn(
            'absolute inset-0 grid place-items-center text-muted-foreground empty:hidden',
            state !== 'ready' && 'bg-muted',
          )}
        >
          {skipped ? (
            <span className="rounded bg-white px-3 py-2">This moment was not recorded.</span>
          ) : (
            { idle: null, loading: 'Loading…', missing: 'No replay', ready: null }[state]
          )}
        </p>
        {state === 'idle' && (
          <button
            type="button"
            onClick={play}
            className="group absolute inset-0 grid cursor-pointer place-content-center justify-items-center gap-3 font-semibold"
          >
            <span className="grid size-16 place-items-center rounded-full bg-primary text-white transition-transform group-hover:scale-105">
              <Play className="ml-1 size-7 fill-current" />
            </span>
            See what happened
          </button>
        )}
      </div>
      <figcaption className="flex items-center gap-3 border-t p-2">
        <Button className="h-11 w-24" onClick={playing ? () => seek(position) : play} disabled={state === 'missing'}>
          {playing ? <Pause /> : <Play />}
          {playing ? 'Pause' : 'Play'}
        </Button>
        <input
          type="range"
          aria-label="Replay position"
          min={0}
          max={length || 1}
          value={Math.min(position, length)}
          disabled={state !== 'ready'}
          onChange={(event) => seek(Number(event.target.value))}
          className="h-11 min-w-0 flex-1 accent-primary"
        />
      </figcaption>
    </figure>
  )
}
