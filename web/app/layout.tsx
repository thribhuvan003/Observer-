import type { Metadata } from 'next'
import Link from 'next/link'
import type { ReactNode } from 'react'
import './globals.css'

export const metadata: Metadata = {
  title: 'Observer',
  description: 'See what a checkout showed, and what it really saved.',
}

export default function Layout({ children }: { children: ReactNode }) {
  return (
    <html lang="en-IN">
      <body>
        <header data-public className="mx-auto flex max-w-[1120px] items-center gap-2 px-4 pt-3 sm:px-6">
          <Link href="/" className="mr-auto flex min-h-11 items-center text-lg font-semibold">
            Observer
          </Link>
          <nav className="flex">
            <NavLink href="/checkout">Shop</NavLink>
            <NavLink href="/cases">Orders</NavLink>
          </nav>
        </header>
        <main className="mx-auto max-w-[1120px] px-4 pt-6 pb-10 sm:px-6">{children}</main>
        <footer data-public className="mx-auto max-w-[1120px] px-4 pb-6 text-sm text-muted-foreground sm:px-6">
          Local checkout demo · synthetic orders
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
