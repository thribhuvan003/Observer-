import { randomUUID } from 'node:crypto'
import { writeFileSync } from 'node:fs'
import { expect, type Page, test } from '@playwright/test'
import pg from 'pg'

// What this build should have saved. Only the test knows it, never the app.
const SAVED = Number(process.env.SAVED_PAISE)
const SHOWN = 79_900

const db = new pg.Pool({ connectionString: process.env.DATABASE_URL })

test.beforeAll(() => {
  expect([79_900, 99_900], 'SAVED_PAISE is set').toContain(SAVED)
})
test.afterAll(() => db.end())

async function savedOrders(checkoutId: string) {
  const { rows } = await db.query(
    'SELECT id, checkout_id, creator_attempt_id, total_paise::int, saved_at FROM orders WHERE checkout_id = $1',
    [checkoutId],
  )
  return rows
}

async function openShop(page: Page): Promise<string> {
  const created = page.waitForResponse((r) => r.url().endsWith('/api/checkouts'))
  await page.goto('/')
  const { id } = await (await created).json()
  await expect(page.locator('[data-total]')).toHaveText('₹799')
  return id
}

async function placeOrder(page: Page) {
  const sent = page.waitForResponse((r) => r.url().endsWith('/orders'))
  await page.getByRole('button', { name: 'Place order' }).click()
  const response = await sent
  await expect(page.getByText('Order placed', { exact: true })).toBeVisible()
  return response
}

async function waitForEvidence(checkoutId: string, kinds: string[]) {
  await expect
    .poll(async () => {
      const { rows } = await db.query(
        'SELECT kind FROM observations WHERE checkout_id = $1 ORDER BY kind',
        [checkoutId],
      )
      return rows.map((row) => row.kind)
    }, { message: 'recorded evidence' })
    .toEqual(kinds)
}

async function review(page: Page, checkoutId: string) {
  const response = await page.request.get(`/api/checkouts/${checkoutId}/review`)
  expect(response.status()).toBe(200)
  return response.json()
}

test('one click', async ({ page }) => {
  const hosts = new Set<string>()
  page.on('request', (request) => hosts.add(new URL(request.url()).host))

  const id = await openShop(page)
  const screenText = await page.locator('[data-total]').innerText()
  const response = await placeOrder(page)
  await waitForEvidence(id, ['response', 'result', 'submit'])
  const orders = await savedOrders(id)
  const result = await review(page, id)

  await page.getByRole('button', { name: 'Check this order' }).click()
  await expect(page.getByText('Shown at checkout')).toBeVisible()
  await page.screenshot({ path: '/out/one-click.png', fullPage: true })
  writeFileSync(
    '/out/one-click.json',
    JSON.stringify({ screen_text: screenText, http_status: response.status(), orders, review: result }, null, 2),
  )

  expect(response.status(), 'HTTP status').toBe(201)
  expect(orders.map((order) => order.total_paise), 'saved in PostgreSQL').toEqual([SAVED])
  expect(result).toMatchObject({
    verdict: SAVED === SHOWN ? 'match' : 'amount_mismatch',
    shown_paise: SHOWN,
    saved_paise: SAVED,
    attempts: [{ seq: 1, http_status: 201, outcome: 'success' }],
  })
  const headline = SAVED === SHOWN
    ? '✓ The page and the saved record agree.'
    : '✕ The page showed ₹799. The order saved ₹999.'
  await expect(page.getByRole('heading', { name: headline })).toBeVisible()
  expect([...hosts], 'no outside requests').toEqual(['shop.localhost:3000'])
})

test('missing submit evidence is unknown and never blocks the order', async ({ page }) => {
  let held = 0
  await page.route('**/observations', (route) => {
    if (route.request().postDataJSON().kind !== 'submit') return route.continue()
    held++ // Never answered, so the recording hangs.
  })
  const id = await openShop(page)
  await placeOrder(page)
  await waitForEvidence(id, ['response', 'result'])
  expect(held, 'the submit record was really held back').toBeGreaterThan(0)

  expect((await savedOrders(id)).map((order) => order.total_paise)).toEqual([SAVED])
  expect(await review(page, id)).toMatchObject({
    verdict: 'unknown',
    reasons: ['submit_not_observed'],
    shown_paise: null,
    saved_paise: SAVED,
  })
  await page.getByRole('button', { name: 'Check this order' }).click()
  await expect(page.getByRole('heading', { name: 'We couldn’t verify the saved order.' })).toBeVisible()
  await page.screenshot({ path: '/out/missing-evidence.png', fullPage: true })
})

test('the verdict follows the saved row, not the build', async ({ page }) => {
  const id = await openShop(page)
  await placeOrder(page)
  await waitForEvidence(id, ['response', 'result', 'submit'])
  for (const [total, verdict] of [[99_900, 'amount_mismatch'], [79_900, 'match']]) {
    await db.query('UPDATE orders SET total_paise = $1 WHERE checkout_id = $2', [total, id])
    expect((await review(page, id)).verdict).toBe(verdict)
  }
})

test('the recorded total is the text on screen, not app state', async ({ page }) => {
  const id = await openShop(page)
  await page.locator('[data-total]').evaluate((el) => (el.firstChild!.nodeValue = '₹1,00,899.50'))
  await placeOrder(page)
  await waitForEvidence(id, ['response', 'result', 'submit'])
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
    await waitForEvidence(id, ['response', 'result'])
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

  const open = await request.get(`/api/checkouts/${checkout.id}/review`)
  expect(await open.json()).toMatchObject({ verdict: 'unknown', reasons: ['checkout_still_open'] })

  expect((await post(orders, { ...order, quote_id: randomUUID() })).status).toBe(409)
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

  const sends = await Promise.all([post(orders, order), post(orders, order), post(orders, order)])
  expect(sends.map((send) => send.status).sort()).toEqual([200, 200, 201])
  expect(new Set(sends.map((send) => send.body.id)).size, 'one receipt').toBe(1)
  expect(await savedOrders(checkout.id)).toHaveLength(1)
})
