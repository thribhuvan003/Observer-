// Runs on the build with the wrong total. Saves real cases for the pair check.
import { readFileSync, writeFileSync } from 'node:fs'
import { expect, test } from '@playwright/test'
import { db, holdRecord, loseReply, ONE_TRY, openShop, placeOrder, review, waitForRecords } from './shop'

test('one click becomes a test', async ({ page }) => {
  const id = await openShop(page)
  await placeOrder(page)
  await waitForRecords(id, ONE_TRY)
  await review(page, id)
  await page.goto(`/cases/${id}`)
  await page.getByRole('button', { name: 'Make a test' }).click()
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Yes, save the test' }).click(),
  ])
  await download.saveAs('/out/cases/one-click.json')
  expect(JSON.parse(readFileSync('/out/cases/one-click.json', 'utf8'))).toEqual({
    version: 1,
    checkout_id: id,
    kind: 'amount_mismatch',
    expected_paise: 79_900,
    saved_paise: 99_900,
    steps: [{ do: 'open_shop' }, { do: 'place_order', reply: 'delivered' }],
  })
})

test('a lost reply and a retry become a test', async ({ page }) => {
  await loseReply(page)
  const id = await openShop(page)
  await placeOrder(page, 'Order failed')
  await placeOrder(page)
  await waitForRecords(id, [...ONE_TRY, ...ONE_TRY])
  await review(page, id)
  const path = `/api/checkouts/${id}/export`
  expect((await page.request.post(path, { data: { expected_paise: 1 } })).status()).toBe(409)
  const reply = await page.request.post(path, { data: { expected_paise: 79_900 } })
  expect(reply.status()).toBe(200)
  const { steps } = await reply.json()
  expect(steps.map((step: { reply?: string }) => step.reply)).toEqual([undefined, 'lost', 'delivered'])
  writeFileSync('/out/cases/retry.json', await reply.text())
})

test('an unproven order cannot become a test', async ({ page }) => {
  await holdRecord(page, 'submit')
  const id = await openShop(page)
  await placeOrder(page)
  await waitForRecords(id, ['request', 'response', 'result'])
  await review(page, id)
  const reply = await page.request.post(`/api/checkouts/${id}/export`, { data: { expected_paise: 79_900 } })
  expect(reply.status()).toBe(409)
  const { rows } = await db.query('SELECT count(*)::int AS n FROM orders WHERE checkout_id = $1', [id])
  expect(rows[0].n).toBe(1)
})
