import { createHash } from 'node:crypto'
import { expect, test } from '@playwright/test'
import { db, holdRecord, ONE_TRY, openShop, placeOrder, review, waitForRecords } from './shop'

test('the first screen leads to a real order', async ({ page }) => {
  await db.query("UPDATE reviews SET verdict = 'match' WHERE verdict = 'amount_mismatch'")
  await page.goto('/')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('The customer saw ₹799. The order saved ₹999.')
  await page.getByRole('link', { name: 'Run the sample checkout' }).click()
  await expect(page.locator('[data-total]')).toHaveText('₹799')
  await placeOrder(page)
  await page.getByRole('link', { name: 'Inspect this order' }).click()
  await expect(page.getByRole('heading', { name: 'The customer saw ₹799. The order saved ₹999.' })).toBeVisible()
  await page.goto('/')
  await page.getByRole('link', { name: 'Inspect this order' }).click()
  await expect(page).toHaveURL(/\/cases\//)
})

test('the film loads only when asked, plays and matches its record', async ({ page }) => {
  const requested: string[] = []
  page.on('request', (request) => requested.push(new URL(request.url()).pathname))
  await page.goto('/')
  const open = page.getByRole('button', { name: 'Watch the demo' })
  await open.focus()
  await page.keyboard.press('Enter')
  const video = page.locator('video')
  await expect(video).toBeVisible()
  await expect.poll(() => requested).toContain('/demo/poster.webp')
  expect(requested, 'no film before play').not.toContain('/demo/checkout.webm')

  const film = await video.evaluate(async (element: HTMLVideoElement) => {
    element.muted = true
    await element.play()
    await new Promise((resolve) => element.addEventListener('timeupdate', resolve, { once: true }))
    element.pause()
    return { width: element.videoWidth, error: element.error, time: element.currentTime }
  })
  expect(film).toMatchObject({ width: 1920, error: null })

  const manifest = await (await page.request.get('/demo/manifest.json')).json()
  const clip = await (await page.request.get('/demo/checkout.webm')).body()
  expect(createHash('sha256').update(clip).digest('hex')).toBe(manifest.clip_sha256)
  const captions = await (await page.request.get('/demo/checkout.en.vtt')).text()
  expect(createHash('sha256').update(captions).digest('hex')).toBe(manifest.captions_sha256)

  await page.keyboard.press('Escape')
  await expect(video).toHaveCount(0)
  await expect(open).toBeFocused()
})

test('recorded orders can be compared', async ({ page }) => {
  await page.goto('/')
  const story = page.getByRole('region', { name: 'Recorded orders' })
  await expect(story.getByRole('listitem').last()).toContainText('₹999')
  await story.getByRole('radio', { name: 'Lost reply' }).click()
  await expect(story.getByRole('listitem').nth(2)).toContainText('Order failed')
  await expect(story.getByRole('listitem').last()).toContainText('₹799')
  await expect(story).toContainText('Recorded run')
  await page.waitForTimeout(1800)
  await page.screenshot({ path: '/out/home.png', fullPage: true })
})

test('orders can be filtered and paged', async ({ page }) => {
  const id = await openShop(page)
  await placeOrder(page)
  await waitForRecords(id, ONE_TRY)
  await review(page, id)
  for (let i = 0; i < 30; i++) {
    await page.request.post('/api/checkouts', { data: { session_id: crypto.randomUUID() } })
  }
  await page.goto('/cases')
  await expect(page.locator('tbody tr')).toHaveCount(25)
  await page.getByRole('button', { name: 'More' }).click()
  await expect.poll(() => page.locator('tbody tr').count()).toBeGreaterThan(30)
  await page.getByRole('radio', { name: 'Wrong total' }).click()
  await expect(page.locator('tbody tr').first()).toContainText('₹999')
  await expect(page.locator('tbody tr', { hasText: 'Unknown' })).toHaveCount(0)
  expect((await page.request.get('/api/reviews?after=nonsense')).status()).toBe(422)
  expect((await page.request.get('/api/reviews?limit=51')).status()).toBe(422)
})

test('unknown never looks like success', async ({ page, context }) => {
  await holdRecord(page, 'submit')
  const id = await openShop(page)
  await placeOrder(page)
  await waitForRecords(id, ['request', 'response', 'result'])
  const viewer = await context.newPage()
  await viewer.goto(`/cases/${id}`)
  await expect(viewer.getByRole('heading', { name: 'We couldn’t verify the saved order.' })).toBeVisible()
  await expect(viewer.locator('main .bg-confirmed')).toHaveCount(0)
  await expect(viewer.getByRole('button', { name: 'Check again' })).toBeVisible()
  await viewer.goto('/cases/00000000-0000-4000-8000-000000000000')
  await expect(viewer.getByRole('heading', { name: 'Order not found.' })).toBeVisible()
})
