import { randomUUID } from 'node:crypto'
import { writeFileSync } from 'node:fs'
import { expect, test } from '@playwright/test'
import { db, holdRecord, ONE_TRY, openShop, placeOrder, review, savedOrders, waitForRecords } from './shop'

// What this build should have saved. Only the test knows it, never the app.
const SAVED = Number(process.env.SAVED_PAISE)
const SHOWN = 79_900

test.beforeAll(() => {
  expect([79_900, 99_900], 'SAVED_PAISE is set').toContain(SAVED)
})

test('one click', async ({ page }) => {
  const hosts = new Set<string>()
  page.on('request', (request) => hosts.add(new URL(request.url()).host))

  const id = await openShop(page)
  const screenText = await page.locator('[data-total]').innerText()
  const sent = page.waitForResponse((r) => r.url().endsWith('/orders'))
  await placeOrder(page)
  const status = (await sent).status()
  await waitForRecords(id, ONE_TRY)
  const orders = await savedOrders(id)
  const result = await review(page, id)

  await page.getByRole('link', { name: 'Inspect this order' }).click()
  const headline = SAVED === SHOWN
    ? 'The page and the order agree.'
    : 'The customer saw ₹799. The order saved ₹999.'
  await expect(page.getByRole('heading', { name: headline })).toBeVisible()
  await page.waitForTimeout(1800) // Let the drawing finish before the picture.
  await page.screenshot({ path: '/out/one-click.png', fullPage: true })
  writeFileSync(
    '/out/one-click.json',
    JSON.stringify({ screen_text: screenText, http_status: status, orders, review: result }, null, 2),
  )

  expect(screenText).toBe('₹799')
  expect(status, 'HTTP status').toBe(201)
  expect(orders.map((order) => order.total_paise), 'saved in PostgreSQL').toEqual([SAVED])
  expect(result).toMatchObject({
    verdict: SAVED === SHOWN ? 'match' : 'amount_mismatch',
    shown_paise: SHOWN,
    saved_paise: SAVED,
    attempts: [{ seq: 1, http_status: 201, outcome: 'success' }],
  })
  expect([...hosts], 'no outside requests').toEqual(['shop.localhost:3000'])
})

test('missing submit evidence is unknown and never blocks the order', async ({ page, context }) => {
  const held = await holdRecord(page, 'submit') // Never answered, so recording hangs.
  const id = await openShop(page)
  await placeOrder(page)
  await waitForRecords(id, ['request', 'response', 'result'])
  expect(held.length, 'the submit record was really held back').toBeGreaterThan(0)

  expect((await savedOrders(id)).map((order) => order.total_paise)).toEqual([SAVED])
  expect(await review(page, id)).toMatchObject({
    verdict: 'unknown',
    reasons: ['submit_not_observed'],
    shown_paise: null,
    saved_paise: SAVED,
  })
  // A second tab, because closing the shop would let the browser deliver the record.
  const viewer = await context.newPage()
  await viewer.goto(`/cases/${id}`)
  await expect(viewer.getByRole('heading', { name: 'We couldn’t verify the saved order.' })).toBeVisible()
})

test('the verdict follows the saved row, not the build', async ({ page }) => {
  const id = await openShop(page)
  await placeOrder(page)
  await waitForRecords(id, ONE_TRY)
  for (const [total, verdict] of [[99_900, 'amount_mismatch'], [79_900, 'match']]) {
    await db.query('UPDATE orders SET total_paise = $1 WHERE checkout_id = $2', [total, id])
    await db.query('UPDATE reviews SET requested = requested + 1 WHERE checkout_id = $1', [id])
    expect((await review(page, id)).verdict).toBe(verdict)
  }
})

test('the recorded total is the text on screen, not app state', async ({ page }) => {
  const id = await openShop(page)
  await page.locator('[data-total]').evaluate((el) => (el.firstChild!.nodeValue = '₹1,00,899.50'))
  await placeOrder(page)
  await waitForRecords(id, ONE_TRY)
  expect(await review(page, id)).toMatchObject({ verdict: 'amount_mismatch', shown_paise: 10_089_950 })
})

const unreadable: Record<string, (el: HTMLElement) => void> = {
  hidden: (el) => { el.style.visibility = 'hidden' },
  transparent: (el) => { el.style.opacity = '0' },
  duplicated: (el) => { el.after(el.cloneNode(true)) },
  'badly grouped': (el) => { el.firstChild!.nodeValue = '₹7,99' },
  'from another quote': (el) => { el.dataset.quoteId = '00000000-0000-4000-8000-000000000001' },
}
for (const [name, damage] of Object.entries(unreadable)) {
  test(`a total that is ${name} is not guessed`, async ({ page }) => {
    const id = await openShop(page)
    await page.locator('[data-total]').evaluate(damage)
    await placeOrder(page)
    await waitForRecords(id, ['request', 'response', 'result'])
    expect(await review(page, id)).toMatchObject({ verdict: 'unknown', shown_paise: null })
  })
}

test('the API keeps one order per checkout and refuses conflicts', async ({ request }) => {
  const post = async (path: string, data: object) => {
    const response = await request.post(`/api/checkouts${path}`, { data })
    return { status: response.status(), body: await response.json() }
  }
  expect(await (await request.get('/api/health')).json()).toEqual({ db: 'ready' })

  const { body: checkout } = await post('', { session_id: randomUUID() })
  const attempt = { attempt_id: randomUUID(), seq: 1 }
  const order = { ...attempt, quote_id: checkout.quote_id }
  const submit = { ...attempt, event_id: randomUUID(), kind: 'submit', amount_paise: SHOWN }
  const orders = `/${checkout.id}/orders`
  const observations = `/${checkout.id}/observations`

  const stranger = { attempt_id: randomUUID(), seq: 9, quote_id: randomUUID() }
  expect(await post(orders, stranger)).toEqual({ status: 409, body: { error: 'quote_conflict' } })
  expect((await post(orders, { ...order, total: 1 })).status).toBe(422)
  expect((await post(observations, { ...submit, amount_paise: '79900' })).status).toBe(422)
  expect((await post(observations, { ...submit, seq: 2 ** 31 })).status).toBe(422)
  expect((await post(`/${randomUUID()}/orders`, order)).status).toBe(404)

  expect((await post(observations, submit)).status).toBe(201)
  expect(await post(observations, submit)).toEqual({ status: 200, body: { accepted: true } })
  expect((await post(observations, { ...submit, amount_paise: 1 })).status).toBe(409)
  expect((await post(observations, { ...submit, event_id: randomUUID() })).status).toBe(409)
  const intruder = { ...submit, event_id: randomUUID(), attempt_id: randomUUID() }
  expect((await post(observations, intruder)).status).toBe(409)

  const sends = await Promise.all(Array.from({ length: 20 }, () => post(orders, order)))
  expect(sends.filter((send) => send.status === 201)).toHaveLength(1)
  expect(sends.filter((send) => send.status === 200)).toHaveLength(19)
  expect(new Set(sends.map((send) => send.body.id)).size, 'one receipt').toBe(1)
  expect(await savedOrders(checkout.id)).toHaveLength(1)
})
