import { createHash } from 'node:crypto'
import { expect, test } from '@playwright/test'
import { holdRecord, ONE_TRY, openShop, placeOrder, review, savedOrders, waitForRecords } from './shop'

test('the first screen leads to a saved order that looked failed', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('The page said “Order failed”. The order went through.')
  const created = page.waitForResponse((r) => r.url().endsWith('/api/checkouts'))
  await page.getByRole('link', { name: 'Try it as a customer' }).click()
  const { id } = await (await created).json()
  await expect(page.locator('[data-total]')).toHaveText('₹799')
  await placeOrder(page, 'Order failed')
  expect(await savedOrders(id), 'the order was really saved').toHaveLength(1)
  await page.getByRole('link', { name: 'See what the shop saved' }).click()
  await expect(page.getByRole('heading', { name: 'The page said it failed. The order was saved.' })).toBeVisible()
})

test('the film loads only when asked, plays and matches its record', async ({ page }) => {
  const requested: string[] = []
  page.on('request', (request) => requested.push(new URL(request.url()).pathname))
  await page.goto('/')
  const open = page.getByRole('button', { name: 'Watch a wrong price' })
  await open.focus()
  await page.keyboard.press('Enter')
  const video = page.locator('video')
  await expect(video).toBeVisible()
  await expect.poll(() => requested).toContain('/demo/poster.webp')
  expect(requested, 'no film before play').not.toContain('/demo/checkout.mp4')

  const film = await video.evaluate(async (element: HTMLVideoElement) => {
    element.muted = true
    await element.play()
    await new Promise((resolve) => element.addEventListener('timeupdate', resolve, { once: true }))
    element.pause()
    return { width: element.videoWidth, error: element.error, time: element.currentTime }
  })
  expect(film).toMatchObject({ width: 1920, error: null })

  const manifest = await (await page.request.get('/demo/manifest.json')).json()
  const clip = await (await page.request.get('/demo/checkout.mp4')).body()
  expect(createHash('sha256').update(clip).digest('hex')).toBe(manifest.clip_sha256)
  const captions = await (await page.request.get('/demo/checkout.en.vtt')).text()
  expect(createHash('sha256').update(captions).digest('hex')).toBe(manifest.captions_sha256)

  await page.keyboard.press('Escape')
  await expect(video).toHaveCount(0)
  await expect(open).toBeFocused()
})

test('the home page explains itself in three steps', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('main').getByRole('listitem').getByRole('heading')).toHaveText([
    'A customer complains',
    'You open their order',
    'You watch it happen',
  ])
  await expect(page.getByRole('region', { name: 'Results' })).toContainText('Database check')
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
  await expect(page.getByText('Unknown means there isn’t enough proof')).toBeVisible()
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
