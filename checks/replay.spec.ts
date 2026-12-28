// Runs on the build with the wrong total, keeping only problems.
import { expect, test } from '@playwright/test'
import { db, openShop, placeOrder, review, savedOrders } from './shop'

async function clips(checkoutId: string): Promise<number> {
  const { rows } = await db.query('SELECT 1 FROM captures WHERE checkout_id = $1', [checkoutId])
  return rows.length
}

test('a new browser can replay the wrong order', async ({ page, browser }) => {
  const id = await openShop(page)
  await page.waitForTimeout(500)
  await placeOrder(page)
  await expect.poll(() => clips(id)).toBe(1)

  const fresh = await browser.newContext()
  const viewer = await fresh.newPage()
  const requests: string[] = []
  viewer.on('request', (r) => requests.push(`${r.method()} ${new URL(r.url()).origin}`))
  await viewer.goto(`/cases/${id}`)
  const replay = viewer.frameLocator('iframe')
  await viewer.getByRole('button', { name: /Shown at checkout/ }).click()
  await expect(replay.locator('[data-total]')).toHaveText('₹799')
  await expect(replay.getByRole('button', { name: 'Place order' })).toBeVisible()
  await expect(replay.locator('[data-result]')).toHaveCount(0)
  await viewer.getByRole('button', { name: /Page said/ }).click()
  await expect(replay.locator('[data-result]')).toHaveText('Order placed')
  await viewer.waitForTimeout(1800)
  await viewer.screenshot({ path: '/out/case.png', fullPage: true })

  expect(await viewer.locator('iframe').getAttribute('sandbox')).not.toContain('allow-scripts')
  expect([...new Set(requests)], 'only reads, only from this shop').toEqual(['GET http://shop.localhost:3000'])
  expect(await savedOrders(id)).toHaveLength(1)
  await fresh.close()
})

test('losing the clip does not change the answer', async ({ page }) => {
  await page.route('**/capture', (route) => route.abort())
  const id = await openShop(page)
  await placeOrder(page)
  await page.waitForTimeout(2500)
  expect(await review(page, id)).toMatchObject({ verdict: 'amount_mismatch', capture: 'absent' })
})

test('a slow upload still shows the replay', async ({ page }) => {
  await page.route('**/capture', async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 2500))
    await route.continue()
  })
  await openShop(page)
  await placeOrder(page)
  await page.getByRole('link', { name: 'Inspect this order' }).click()
  await expect(page.getByRole('heading', { level: 1 })).toContainText('The order saved ₹999.')
  await expect(page.getByRole('button', { name: 'See what happened' })).toBeVisible({ timeout: 10_000 })
})
