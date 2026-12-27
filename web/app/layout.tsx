import type { Metadata } from 'next'
import type { ReactNode } from 'react'

export const metadata: Metadata = {
  title: 'Observer',
  description: 'Compare the total a checkout showed with the order it saved.',
}

const css = `
* { box-sizing: border-box; }
body { margin: 0; background: #f7f8fa; color: #172033; font: 16px/1.5 system-ui, sans-serif; }
main { max-width: 560px; margin: 0 auto; padding: 32px 16px 64px; }
h1 { font-size: 26px; line-height: 1.25; margin: 4px 0 24px; }
h2 { font-size: 20px; line-height: 1.3; margin: 0 0 12px; }
.note { color: #49566b; font-size: 14px; margin: 0; }
.panel { background: #fff; border: 1px solid #d5dae3; border-radius: 6px; padding: 20px; margin-bottom: 24px; }
dl { margin: 0; }
dl div { display: flex; justify-content: space-between; gap: 16px; padding: 8px 0; }
dd { margin: 0; font-variant-numeric: tabular-nums; text-align: right; }
.total { border-top: 1px solid #d5dae3; font-weight: 600; font-size: 20px; margin-top: 8px; }
button { width: 100%; min-height: 44px; margin-top: 16px; padding: 8px 16px; font: inherit; font-weight: 600;
  color: #fff; background: #1649b7; border: 1px solid #1649b7; border-radius: 6px; cursor: pointer; }
button.quiet { color: #1649b7; background: #fff; }
button:disabled { color: #49566b; background: #e8ebf0; border-color: #d5dae3; cursor: default; }
:focus-visible { outline: 3px solid #1649b7; outline-offset: 2px; }
[data-result] { margin: 16px 0 0; font-weight: 600; }
[data-result]:empty { display: none; }
.conflict { color: #9f3416; }
dd.conflict { text-decoration: underline; text-underline-offset: 4px; font-weight: 600; }
.agree { color: #126042; }
`

export default function Layout({ children }: { children: ReactNode }) {
  return (
    <html lang="en-IN">
      <head>
        <style>{css}</style>
      </head>
      <body>{children}</body>
    </html>
  )
}
