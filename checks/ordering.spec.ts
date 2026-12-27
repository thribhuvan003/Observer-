// Runs on the correct build with two reviewers.
import { randomUUID } from 'node:crypto'
import { type APIRequestContext, expect, test } from '@playwright/test'
import { db, holdRecord, ONE_TRY, openShop, placeOrder, review, waitForRecords } from './shop'

function permutations<T>(items: T[]): T[][] {
  if (items.length < 2) return [items]
  return items.flatMap((item, i) =>
    permutations([...items.slice(0, i), ...items.slice(i + 1)]).map((rest) => [item, ...rest]))
}

async function post(request: APIRequestContext, path: string, data: object) {
  return request.post(`/api/checkouts${path}`, { data })
}

async function revision(checkoutId: string): Promise<number> {
  const { rows } = await db.query('SELECT requested::int FROM reviews WHERE checkout_id = $1', [checkoutId])
  return rows[0].requested
}

test('all 24 delivery orders give the same answer', async ({ page }) => {
  const results = await Promise.all(permutations([0, 1, 2, 3]).map(async (delivery) => {
    const checkout = await (await post(page.request, '', { session_id: randomUUID() })).json()
    const [first, second] = [randomUUID(), randomUUID()]
    const event = (attempt_id: string, seq: number, detail: object) =>
      ({ event_id: randomUUID(), attempt_id, seq, ...detail })
    const events = [
      event(first, 1, { kind: 'submit', amount_paise: 79_900 }),
      event(first, 1, { kind: 'result', outcome: 'failure' }),
      event(second, 2, { kind: 'submit', amount_paise: 79_900 }),
      event(second, 2, { kind: 'result', outcome: 'success' }),
    ]
    const order = { attempt_id: first, seq: 1, quote_id: checkout.quote_id }
    expect((await post(page.request, `/${checkout.id}/orders`, order)).status()).toBe(201)
    for (const index of delivery) {
      expect((await post(page.request, `/${checkout.id}/observations`, events[index]!)).status()).toBe(201)
    }
    const { verdict, reasons } = await review(page, checkout.id)
    return JSON.stringify({ verdict, reasons })
  }))
  expect(results).toHaveLength(24)
  expect([...new Set(results)]).toEqual([
    JSON.stringify({ verdict: 'match', reasons: ['totals_agree', 'earlier_failure_resolved'] }),
  ])
})

test('repeats change nothing and conflicts are refused', async ({ request }) => {
  const checkout = await (await post(request, '', { session_id: randomUUID() })).json()
  const submit = {
    event_id: randomUUID(), attempt_id: randomUUID(), seq: 1, kind: 'submit', amount_paise: 79_900,
  }
  const path = `/${checkout.id}/observations`
  expect((await post(request, path, submit)).status()).toBe(201)
  const before = await revision(checkout.id)
  for (let i = 0; i < 5; i++) expect((await post(request, path, submit)).status()).toBe(200)
  expect((await post(request, path, { ...submit, amount_paise: 1 })).status()).toBe(409)
  expect(await revision(checkout.id)).toBe(before)
})

test('a late record reopens the answer', async ({ page }) => {
  const held = await holdRecord(page, 'result')
  const id = await openShop(page)
  await placeOrder(page)
  await waitForRecords(id, ['request', 'response', 'submit'])
  expect(await review(page, id)).toMatchObject({ verdict: 'unknown', reasons: ['result_not_observed'] })
  await held[0]!.continue()
  await waitForRecords(id, ONE_TRY)
  expect(await review(page, id)).toMatchObject({ verdict: 'match' })
})
