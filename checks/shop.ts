import { randomUUID } from 'node:crypto'
import { expect, type Page, type Route } from '@playwright/test'
import pg from 'pg'

/** A direct database reader. It shares no code with the app. */
export const db = new pg.Pool({ connectionString: process.env.DATABASE_URL })

export type Order = { id: string; checkout_id: string; creator_attempt_id: string; total_paise: number }

export async function savedOrders(checkoutId: string): Promise<Order[]> {
  const { rows } = await db.query(
    'SELECT id, checkout_id, creator_attempt_id, total_paise::int FROM orders WHERE checkout_id = $1',
    [checkoutId],
  )
  return rows
}

export async function openShop(page: Page): Promise<string> {
  const created = page.waitForResponse((r) => r.url().endsWith('/api/checkouts'))
  await page.goto(process.env.SHOP_PATH ?? '/checkout')
  const { id } = await (await created).json()
  await expect(page.locator('[data-total]')).toBeVisible()
  return id
}

/** Give the next shop page a checkout with a chosen price. */
export async function seedQuote(page: Page, paise: number): Promise<void> {
  await page.route('**/api/checkouts', async (route) => {
    const checkout = { id: randomUUID(), quote_id: randomUUID(), quoted_paise: paise }
    await db.query(
      `INSERT INTO checkouts (id, session_id, quote_id, quoted_paise, release)
       VALUES ($1, $2, $3, $4, 'r-seed')`,
      [checkout.id, randomUUID(), checkout.quote_id, paise],
    )
    await db.query('INSERT INTO reviews (checkout_id) VALUES ($1) ON CONFLICT DO NOTHING', [checkout.id])
    await route.fulfill({ status: 201, json: checkout })
  })
}

export async function placeOrder(page: Page, message: 'Order placed' | 'Order failed' = 'Order placed') {
  await page.getByRole('button', { name: /Place order|Try again/ }).click()
  await expect(page.locator('[data-result]')).toHaveText(message)
}

const orders = '**/api/checkouts/*/orders'

/** The server handles the next order, but its reply never arrives. */
export async function loseReply(page: Page): Promise<void> {
  await page.route(orders, async (route) => {
    const reply = await route.fetch()
    expect([200, 201], 'the server saved the order before the reply was dropped').toContain(reply.status())
    await route.abort('connectionreset')
  }, { times: 1 })
}

/** The next order never reaches the server. */
export async function loseRequest(page: Page): Promise<void> {
  await page.route(orders, (route) => route.abort('connectionreset'), { times: 1 })
}

/** The server refuses the next order, but the page is told it worked. */
export async function fakeSuccess(page: Page): Promise<void> {
  await page.route(orders, async (route) => {
    expect((await route.fetch()).status(), 'the server refused the order').toBe(409)
    await route.fulfill({ status: 201, json: {} })
  }, { times: 1 })
}

/** Hold back one kind of browser record. Returns the held requests. */
export async function holdRecord(page: Page, kind: 'submit' | 'result'): Promise<Route[]> {
  const held: Route[] = []
  await page.route('**/observations', (route) => {
    if (route.request().postDataJSON().kind !== kind) return route.fallback()
    held.push(route)
  })
  return held
}

/** Wait until these records are stored, for example ['request', 'response', 'submit']. */
export async function waitForRecords(checkoutId: string, kinds: string[]): Promise<void> {
  await expect
    .poll(async () => {
      const { rows } = await db.query('SELECT kind FROM observations WHERE checkout_id = $1 ORDER BY kind', [
        checkoutId,
      ])
      return rows.map((row) => row.kind)
    }, { message: 'stored records' })
    .toEqual([...kinds].sort())
}

/** Read the settled review. */
export async function review(page: Page, checkoutId: string) {
  const url = `/api/checkouts/${checkoutId}/review`
  await expect.poll(async () => (await page.request.get(url)).status(), { message: 'review is ready' }).toBe(200)
  return (await page.request.get(url)).json()
}

export const ONE_TRY = ['request', 'response', 'submit', 'result']
