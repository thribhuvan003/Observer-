// Takes the pictures for the film: real clicks on the broken build.
import { writeFileSync } from 'node:fs'
import { expect, test } from '@playwright/test'
import { openShop, placeOrder } from './shop'

test.use({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 3 })

test('film', async ({ page }) => {
  const boxes: Record<string, unknown> = {}
  const still = async () => {
    await page.mouse.move(0, 0)
    await page.waitForTimeout(1500)
  }
  /** Only the price and the button, with a margin. */
  async function card(name: string) {
    await still()
    const { x, y, width, height } = (await page.locator('section > div').nth(1).boundingBox())!
    const clip = { x: x - 28, y: y - 28, width: width + 56, height: height + 56 }
    await page.screenshot({ path: `/out/shots/${name}.png`, clip })
    return clip
  }

  const id = await openShop(page)
  boxes.card = await card('shop')
  boxes.press = await page.getByRole('button', { name: 'Place order' }).boundingBox()
  await placeOrder(page)
  await card('placed')

  const read = async () => (await page.request.get(`/api/checkouts/${id}/review`)).json()
  await expect.poll(read).toMatchObject({ verdict: 'amount_mismatch', capture: 'stored' })
  await page.goto(`/cases/${id}`)
  const player = page.getByRole('figure', { name: 'Replay' })
  const replay = page.frameLocator('figure iframe')
  const shoot = async (name: string) => {
    await still()
    await player.screenshot({ path: `/out/shots/${name}.png` })
  }
  await shoot('player')
  boxes.play = await page.getByRole('button', { name: 'See what happened' }).locator('span').boundingBox()
  await page.getByRole('button', { name: /Shown at checkout/ }).click()
  await expect(replay.locator('[data-total]')).toHaveText('₹799')
  await shoot('replay-shown')
  boxes.total = await replay.locator('[data-total]').boundingBox()
  await page.getByRole('button', { name: /Page said/ }).click()
  await expect(replay.locator('[data-result]')).toHaveText('Order placed')
  await shoot('replay-said')
  boxes.player = await player.boundingBox()
  writeFileSync('/out/shots/facts.json', JSON.stringify({ boxes }))
})
