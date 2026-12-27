import { gunzipSync, gzipSync } from 'node:zlib'
import { expect, type Page, test } from '@playwright/test'
import { db, ONE_TRY, openShop, placeOrder, review, waitForRecords } from './shop'

const MODE = process.env.RETENTION
const SECRETS = ['canary-text-5512', 'canary-value-5512', 'canary-attribute-5512']
const STRAY = 'canary-stray-5512'

/** Hide made-up secrets in the private area: as text, as a typed value and as an attribute. */
async function plantSecrets(page: Page) {
  await page.locator('[data-private]').evaluate((area, [text, value, attribute]) => {
    const input = document.createElement('input')
    input.value = value!
    input.setAttribute('aria-label', attribute!)
    area.append(text!, input)
  }, SECRETS)
}

async function storedClip(checkoutId: string): Promise<Buffer | null> {
  const { rows } = await db.query('SELECT body_gzip FROM captures WHERE checkout_id = $1', [checkoutId])
  return rows[0]?.body_gzip ?? null
}

test.describe('keeping everything', () => {
  test.skip(MODE !== 'all')

  test('private text never leaves the page', async ({ page }) => {
    const sent: string[] = []
    page.on('request', (request) => {
      const body = request.postDataBuffer()
      if (body) sent.push((request.method() === 'PUT' ? gunzipSync(body) : body).toString())
    })
    process.env.SHOP_PATH = `/checkout?name=${STRAY}`
    const id = await openShop(page).finally(() => delete process.env.SHOP_PATH)
    await page.waitForTimeout(500) // The first full picture of the page is taken here.
    await plantSecrets(page)
    // Text that nobody marked as private or public.
    await page.locator('main').evaluate((main, text) => main.append(text), STRAY)
    await placeOrder(page)
    await expect.poll(() => storedClip(id), { message: 'clip stored' }).not.toBeNull()

    const clip = gunzipSync((await storedClip(id))!).toString()
    expect(clip).toContain('Order placed')
    for (const secret of [...SECRETS, STRAY, 'Asha', 'Sample']) {
      expect(clip).not.toContain(secret)
      expect(sent.join()).not.toContain(secret)
    }
  })

  test('a clip that leaks private text is dropped', async ({ page }) => {
    const uploads: string[] = []
    page.on('request', (request) => request.method() === 'PUT' && uploads.push(request.url()))
    const id = await openShop(page)
    await page.waitForTimeout(500)
    await plantSecrets(page)
    // One private word turns up in public text.
    await page.locator('h1').evaluate((title) => (title.textContent = 'Bag for Asha'))
    await placeOrder(page)
    await waitForRecords(id, ONE_TRY)
    await page.waitForTimeout(2000)
    expect(uploads).toEqual([])
    expect((await review(page, id)).verdict).toBe('match')
  })

  test('the server refuses clips it cannot trust', async ({ page }) => {
    const id = await openShop(page)
    const put = async (body: Buffer) =>
      (await page.request.put(`/api/checkouts/${id}/capture`, {
        data: body, headers: { 'content-type': 'application/gzip' },
      })).status()
    const meta = { type: 4, timestamp: 1, data: {} }
    const snapshot = { type: 2, timestamp: 2, data: {} }
    const zip = (value: unknown) => gzipSync(JSON.stringify(value))

    expect(await put(Buffer.alloc(1024 * 1024 + 1)), 'large file').toBe(413)
    expect(await put(gzipSync(Buffer.alloc(50 * 1024 * 1024))), 'small file that unpacks to 50 MB').toBe(413)
    expect(await put(Buffer.from('not gzip'))).toBe(422)
    expect(await put(zip({ version: 1, events: [meta, snapshot] }).subarray(0, 30)), 'cut short').toBe(422)
    expect(await put(zip({ version: 2, events: [meta, snapshot] })), 'unknown version').toBe(422)
    expect(await put(zip({ version: 1, events: [meta, meta] })), 'no first picture').toBe(422)
    expect(await put(zip({ version: 1, events: [meta, { ...snapshot, run: 1 }] })), 'extra field').toBe(422)
    expect(await put(gzipSync('['.repeat(90_000))), 'deep nesting').toBe(422)
    expect(await put(gzipSync(`[${'{},'.repeat(200_000)}{}]`)), 'too many parts').toBe(413)
    expect(await storedClip(id)).toBeNull()

    const good = zip({ version: 1, events: [meta, snapshot] })
    expect(await put(good)).toBe(201)
    expect(await put(good)).toBe(200)
    expect(await put(zip({ version: 1, events: [meta, snapshot, snapshot] }))).toBe(409)
  })
})

test.describe('keeping only problems', () => {
  test.skip(MODE !== 'selective')

  test('a healthy order uploads nothing', async ({ page }) => {
    const uploads: string[] = []
    page.on('request', (request) => request.method() === 'PUT' && uploads.push(request.url()))
    const settled = page.waitForResponse(async (response) =>
      response.url().endsWith('/review') && (await response.json()).verdict === 'match')
    const id = await openShop(page)
    await page.waitForTimeout(500)
    await placeOrder(page)
    await settled
    await page.waitForTimeout(1000)
    expect(uploads).toEqual([])
    expect(await storedClip(id)).toBeNull()
  })
})
