'use client'

import { Check } from 'lucide-react'
import { motion, useReducedMotion } from 'motion/react'

/** The whole problem in one picture: the page and the database, side by side. */
export function Mismatch() {
  const still = useReducedMotion()
  const enter = (delay: number, from: { x?: number; y?: number; scale?: number }) => ({
    initial: still ? false : { opacity: 0, ...from },
    animate: { opacity: 1, x: 0, y: 0, scale: 1 },
    transition: { delay, duration: 0.45, ease: [0.2, 0.8, 0.2, 1] as const },
  })

  return (
    <div className="relative mx-auto grid w-full max-w-[440px] grid-cols-[1fr_auto] pb-2" aria-hidden>
      <motion.div
        {...enter(0.1, { y: 16 })}
        className="col-span-2 mr-10 rounded-xl border bg-white p-5 shadow-[0_12px_32px_-16px_rgb(23_32_51/0.25)] sm:mr-16 sm:p-6"
      >
        <p className="text-sm text-muted-foreground">What the shopper saw</p>
        <dl className="mt-4 grid grid-cols-[1fr_auto] items-baseline gap-y-1.5 [&_dd]:text-right">
          <dt>Canvas backpack</dt>
          <dd>₹999</dd>
          <dt>Coupon</dt>
          <dd>−₹200</dd>
          <hr className="col-span-2 mt-2" />
          <dt className="font-semibold">Total</dt>
          <dd className="text-4xl font-bold tracking-[-0.03em]">₹799</dd>
        </dl>
        <p className="mt-4 mb-9 flex items-center gap-2 font-semibold text-confirmed">
          <span className="grid size-5 place-items-center rounded-full bg-confirmed text-white">
            <Check size={13} strokeWidth={3} />
          </span>
          Order placed
        </p>
      </motion.div>
      <motion.div
        {...enter(0.7, { x: 24 })}
        className="col-span-2 -mt-12 ml-10 rounded-xl bg-foreground p-5 text-white shadow-[0_16px_36px_-16px_rgb(23_32_51/0.6)] sm:ml-16 sm:p-6"
      >
        <p className="text-sm text-white/70">What the shop saved</p>
        <div className="mt-2 flex items-end justify-between gap-4">
          <span className="text-5xl leading-none font-bold tracking-[-0.03em] text-[#ff9a78] sm:text-6xl">₹999</span>
          <motion.span
            {...enter(1.3, { scale: 0.8 })}
            className="rounded-md bg-white/12 px-2.5 py-1 text-sm font-semibold"
          >
            ₹200 too much
          </motion.span>
        </div>
      </motion.div>
    </div>
  )
}
