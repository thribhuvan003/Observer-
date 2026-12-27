// Evidence may be slow, stuck or missing. Orders must not notice.
import { randomUUID } from 'node:crypto'
import { expect, test } from '@playwright/test'
import { db, openShop, placeOrder, review, savedOrders } from './shop'

test('orders go through while every evidence table is locked', async ({ page }) => {
  const id = await openShop(page)
  const lock = await db.connect()
  await lock.query('BEGIN; LOCK TABLE reviews, observations, captures IN ACCESS EXCLUSIVE MODE')
  try {
    // Fill every evidence connection first.
    const flood = Array.from({ length: 40 }, () =>
      page.request.post(`/api/checkouts/${id}/observations`, {
        data: { event_id: randomUUID(), attempt_id: randomUUID(), seq: 9, kind: 'result', outcome: 'unknown' },
      }).catch(() => undefined))
    const started = Date.now()
    await placeOrder(page)
    expect(Date.now() - started, 'milliseconds the shopper waited').toBeLessThan(1000)
    expect(await savedOrders(id)).toHaveLength(1)
    await Promise.all(flood)
  } finally {
    await lock.query('ROLLBACK')
    lock.release()
  }
  // Whatever was lost, the answer is never a guess of "all good" or "wrong".
  expect(['match', 'unknown']).toContain((await review(page, id)).verdict)
})

test('a failure is not blamed on an attempt nobody saw', async ({ page }) => {
  const checkout = await (await page.request.post('/api/checkouts', { data: { session_id: randomUUID() } })).json()
  const creator = randomUUID()
  const order = { attempt_id: creator, seq: 2, quote_id: checkout.quote_id }
  expect((await page.request.post(`/api/checkouts/${checkout.id}/orders`, { data: order })).status()).toBe(201)
  await expect.poll(async () =>
    (await db.query('DELETE FROM observations WHERE attempt_id = $1', [creator])).rowCount).toBe(2)
  await page.request.post(`/api/checkouts/${checkout.id}/observations`, {
    data: { event_id: randomUUID(), attempt_id: randomUUID(), seq: 1, kind: 'result', outcome: 'failure' },
  })
  expect(await review(page, checkout.id)).toMatchObject({ verdict: 'unknown' })
})
