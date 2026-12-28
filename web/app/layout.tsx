import type { Metadata } from 'next'
import Link from 'next/link'
import type { ReactNode } from 'react'
import './globals.css'

export const metadata: Metadata = {
  title: 'Observer: the page said failed, the order went through',
  description: 'Compares what a customer saw at checkout with what the shop saved, and keeps a replay as proof.',
}

const SOURCE = 'https://github.com/thribhuvan003/Observer-'
const WIDTH = 'mx-auto w-full max-w-[1160px] px-5 sm:px-8'

export default function Layout({ children }: { children: ReactNode }) {
  return (
    <html lang="en-IN">
      <body className="flex min-h-dvh flex-col">
        <header data-public className={`${WIDTH} flex items-center py-3`}>
          <Link href="/" className="mr-auto flex min-h-11 items-center text-xl font-bold tracking-[-0.03em]">
            Observer
          </Link>
          <nav className="-mr-3 flex font-medium">
            <NavLink href="/checkout?demo=lost-reply">Try it</NavLink>
            <NavLink href="/cases">Orders</NavLink>
            <NavLink href={SOURCE}>Code</NavLink>
          </nav>
        </header>
        <main className={`${WIDTH} flex-1 pt-8 pb-20 sm:pt-12`}>{children}</main>
        <footer data-public className="border-t">
          <p className={`${WIDTH} py-6 text-sm text-muted-foreground`}>
            Every order here is made up. Nothing is sold and no one is charged.
          </p>
        </footer>
      </body>
    </html>
  )
}

function NavLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link href={href} className="flex min-h-11 items-center px-3 hover:text-primary">
      {children}
    </Link>
  )
}
