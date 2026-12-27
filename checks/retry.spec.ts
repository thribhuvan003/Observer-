// Runs on the correct build. The network fails, not the shop.
import { appendFileSync } from 'node:fs'
import { expect, test } from '@playwright/test'
import {
  holdRecord, loseReply, loseRequest, ONE_TRY, openShop, placeOrder, review, savedOrders, waitForRecords,
} from './shop'

test('a lost reply hides a saved order', async ({ page }) => {
  await loseReply(page)
  const id = await openShop(page)
  await placeOrder(page, 'Order failed')
  await page.waitForTimeout(700)
  await page.screenshot({ path: '/out/failure-screen.png' })
  await waitForRecords(id, ONE_TRY)

  expect(await savedOrders(id)).toHaveLength(1)
  expect(await review(page, id)).toMatchObject({
    verdict: 'saved_despite_failure',
    saved_paise: 79_900,
    attempts: [{ http_status: 201, outcome: 'failure' }],
  })
})

test('a retry finds the same order', async ({ page }) => {
  await loseReply(page)
  const id = await openShop(page)
  await placeOrder(page, 'Order failed')
  await placeOrder(page)
  await waitForRecords(id, [...ONE_TRY, ...ONE_TRY])

  const orders = await savedOrders(id)
  expect(orders).toHaveLength(1)
  const result = await review(page, id)
  expect(result).toMatchObject({
    verdict: 'match',
    reasons: ['totals_agree', 'earlier_failure_resolved'],
    attempts: [
      { seq: 1, http_status: 201, outcome: 'failure' },
      { seq: 2, http_status: 200, outcome: 'success' },
    ],
  })
  expect(orders[0]!.creator_attempt_id).toBe(result.attempts[0].attempt_id)
  const traces = result.attempts.map((attempt: { trace_id: string }) => attempt.trace_id)
  expect(new Set(traces).size, 'one trace per try').toBe(2)
  appendFileSync('/out/traces.txt', `${traces.join('\n')}\n`)
})

test('an order that never left the page stays unknown', async ({ page }) => {
  await loseRequest(page)
  const id = await openShop(page)
  await placeOrder(page, 'Order failed')
  await waitForRecords(id, ['submit', 'result'])
  expect(await savedOrders(id)).toEqual([])
  expect(await review(page, id)).toMatchObject({ verdict: 'unknown', reasons: ['checkout_still_open'] })
})

test('two tabs with the same total never share evidence', async ({ context }) => {
  const [first, second] = [await context.newPage(), await context.newPage()]
  await holdRecord(second, 'submit')
  const [a, b] = [await openShop(first), await openShop(second)]
  await Promise.all([placeOrder(first), placeOrder(second)])
  await waitForRecords(a, ONE_TRY)
  await waitForRecords(b, ['request', 'response', 'result'])
  expect(await review(first, a)).toMatchObject({ verdict: 'match', shown_paise: 79_900 })
  expect(await review(second, b)).toMatchObject({ verdict: 'unknown', shown_paise: null })
})
