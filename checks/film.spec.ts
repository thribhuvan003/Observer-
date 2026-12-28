// Takes the pictures for the film: real clicks on three real builds.
import { readFileSync, writeFileSync } from 'node:fs'
import { expect, type Locator, test } from '@playwright/test'
import { loseReply, placeOrder } from './shop'

const BROKEN = 'http://broken.localhost:3000'
const CORRECT = 'http://correct.localhost:3000'
const REFUSING = 'http://refusing.localhost:3000'

test('film', async ({ browser }) => {
  test.setTimeout(120_000)
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 2 })
  const page = await context.newPage()
  const boxes: Record<string, unknown> = {}

  /** Save a picture, and where things are in it. */
  async function shoot(name: string, parts: Record<string, Locator> = {}) {
    await page.mouse.move(0, 0)
    await page.waitForTimeout(1500)
    for (const [part, place] of Object.entries(parts)) boxes[part] = await place.boundingBox()
    await page.screenshot({ path: `/out/shots/${name}.png` })
  }
  /** Only the shop's own card. */
  const card = (name: string) => page.locator('section').screenshot({ path: `/out/shots/${name}.png` })

  /** Open a shop, place one order, and give back the checkout ID. */
  async function order(shop: string, message: 'Order placed' | 'Order failed'): Promise<string> {
    const created = page.waitForResponse((r) => r.url().endsWith('/api/checkouts'))
    await page.goto(`${shop}/checkout`)
    const { id } = await (await created).json()
    await expect(page.locator('[data-total]')).toBeVisible()
    if (shop === BROKEN) {
      boxes.card = await page.locator('section').boundingBox()
      boxes.press = await page.getByRole('button', { name: 'Place order' }).boundingBox()
      await card('shop')
    }
    await placeOrder(page, message)
    await page.mouse.move(0, 0)
    await page.waitForTimeout(1500)
    return id
  }
  async function settled(shop: string, id: string, verdict: string) {
    const url = `${shop}/api/checkouts/${id}/review`
    await expect.poll(async () => (await (await page.request.get(url)).json()).verdict).toBe(verdict)
    return (await page.request.get(url)).json()
  }

  const wrong = await order(BROKEN, 'Order placed')
  await card('placed')
  const wrongReview = await settled(BROKEN, wrong, 'amount_mismatch')
  await expect.poll(async () =>
    (await (await page.request.get(`${BROKEN}/api/checkouts/${wrong}/review`)).json()).capture).toBe('stored')
  await page.goto(`${BROKEN}/cases/${wrong}`)
  const shown = page.getByRole('button', { name: /Shown at checkout/ })
  const said = page.getByRole('button', { name: /Page said/ })
  const why = page.getByRole('button', { name: 'Why?' })
  await shoot('case', { shown, said, why, saved: page.getByText('Saved order').first() })
  await shown.click()
  await shoot('replay-shown', { replay: page.locator('iframe').first() })
  await said.click()
  await shoot('replay-said')
  await why.click()
  const answer = page.getByText('The page and the server worked out different totals.')
  await expect(answer).toBeVisible()
  await shoot('why', { answer })

  const right = await order(CORRECT, 'Order placed')
  const rightReview = await settled(CORRECT, right, 'match')
  await loseReply(page)
  const hidden = await order(CORRECT, 'Order failed')
  const lost = await card('lost')
  const hiddenReview = await settled(CORRECT, hidden, 'saved_despite_failure')
  const refused = await order(REFUSING, 'Order failed')
  const none = await card('refused')
  await settled(REFUSING, refused, 'match')
  expect(lost.equals(none), 'the two failure screens are identical').toBe(true)

  const [proof] = JSON.parse(readFileSync('/pair/result.json', 'utf8')).cases
  expect(proof).toMatchObject({ broken: 'wrong total', corrected: 'passed', proven: true })
  const { steps } = JSON.parse(readFileSync(`/pair/${proof.name}`, 'utf8'))
  writeFileSync('/out/shots/facts.json', JSON.stringify({ boxes, steps, wrong: wrongReview }))
  writeFileSync('/out/cases.json', JSON.stringify([
    { name: 'Wrong total', review: wrongReview },
    { name: 'Lost reply', review: hiddenReview },
    { name: 'Healthy', review: rightReview },
  ]))
})
