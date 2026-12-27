// Records the demo film: real clicks on three real builds, in one take.
import { readFileSync, writeFileSync } from 'node:fs'
import { expect, test } from '@playwright/test'
import { loseReply, placeOrder } from './shop'

const BROKEN = 'http://broken.localhost:3000'
const CORRECT = 'http://correct.localhost:3000'
const REFUSING = 'http://refusing.localhost:3000'

const style = `
  .card { zoom: 1.5; position: fixed; inset: 0; display: grid; place-content: center; justify-items: center; gap: 24px;
    background: #f7f8fa; color: #172033; font: 22px Arial, sans-serif; padding-bottom: 60px; }
  h1 { margin: 0; font-size: 52px; letter-spacing: -.02em; }
  .pair { display: grid; grid-template-columns: 1fr 1fr; gap: 40px; text-align: center; }
  img { width: 420px; border: 1px solid #d5dae3; border-radius: 8px; display: block; margin-bottom: 16px; }
  b { font-size: 32px; } .bad { color: #9f3416; } .good { color: #126042; }
  pre { margin: 0; padding: 18px 28px; background: #fff; border: 1px solid #d5dae3; border-radius: 8px; font-size: 18px; }`

test('film', async ({ browser }) => {
  test.setTimeout(180_000)
  const context = await browser.newContext({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 })
  // Draw everything larger so text stays readable in a small player. 1.5 keeps edges on whole pixels.
  await context.addInitScript(() => addEventListener('DOMContentLoaded', () => {
    document.head.insertAdjacentHTML('beforeend', '<style>body{zoom:1.5}</style>')
  }))
  const page = await context.newPage()
  const captions: { at: number; text: string }[] = []
  let started = 0
  let caption: { dispose(): Promise<void> } | undefined

  async function say(text: string) {
    await caption?.dispose()
    captions.push({ at: Date.now() - started, text })
    caption = await page.screencast.showOverlay(
      `<div style="zoom:1.5;position:fixed;left:0;right:0;bottom:28px;display:flex;justify-content:center">
        <span style="background:#172033;color:#fff;font:600 26px Arial,sans-serif;padding:12px 22px;border-radius:8px">${text}</span>
      </div>`)
  }
  const wait = (seconds: number) => page.waitForTimeout(seconds * 1000)
  /** A picture of the shop, without the caption on top. */
  const shot = async () => {
    await page.screencast.hideOverlays()
    // A clip, because a picture of one element would flash in the film.
    const picture = await page.screenshot({ clip: (await page.locator('section').boundingBox())! })
    await page.screencast.showOverlays()
    return picture
  }
  /** Cover the page with a still. */
  let still: { dispose(): Promise<void> } | undefined
  const card = async (body: string) => {
    const next = await page.screencast.showOverlay(`<style>${style}</style><div class="card">${body}</div>`)
    await still?.dispose()
    still = next
  }

  /** Open a shop, place one order, and give back the checkout ID. */
  async function order(shop: string, message: 'Order placed' | 'Order failed', pause = 1.5): Promise<string> {
    const created = page.waitForResponse((r) => r.url().endsWith('/api/checkouts'))
    await page.goto(`${shop}/checkout`)
    const { id } = await (await created).json()
    await expect(page.locator('[data-total]')).toBeVisible()
    await wait(pause)
    await placeOrder(page, message)
    return id
  }
  async function settled(shop: string, id: string, verdict: string) {
    const url = `${shop}/api/checkouts/${id}/review`
    await expect.poll(async () => (await (await page.request.get(url)).json()).verdict).toBe(verdict)
    return (await page.request.get(url)).json()
  }

  await page.goto(`${BROKEN}/checkout`, { waitUntil: 'networkidle' })
  await page.screencast.start({ path: '/out/checkout.webm', size: { width: 1920, height: 1080 }, quality: 95 })
  started = Date.now()
  await page.screencast.showActions({ cursor: 'none', duration: 900, style: {
    title: 'display:none', highlight: 'outline:4px solid #1649b7;outline-offset:4px;border-radius:8px',
  } })

  await say('A shopper sees ₹799 and clicks once.')
  const wrong = await order(BROKEN, 'Order placed', 3)
  await say('The page says it worked.')
  await wait(3)
  const wrongReview = await settled(BROKEN, wrong, 'amount_mismatch')

  await page.getByRole('link', { name: 'Inspect this order' }).click()
  await say('But the database saved ₹999. No error was raised.')
  await wait(4)
  await page.screencast.hideOverlays()
  const session = await context.newCDPSession(page)
  const { data } = await session.send('Page.captureScreenshot', { format: 'webp', quality: 85 })
  writeFileSync('/out/poster.webp', Buffer.from(data, 'base64'))
  await page.screencast.showOverlays()
  await expect.poll(async () =>
    (await (await page.request.get(`${BROKEN}/api/checkouts/${wrong}/review`)).json()).capture).toBe('stored')
  await page.reload()
  await wait(1.5)
  await say('Click a step to see that moment again.')
  await page.getByRole('button', { name: /Shown at checkout/ }).click()
  await wait(2.5)
  await page.getByRole('button', { name: /Page said/ }).click()
  await wait(3)

  await say('Ask why. It says where to look first.')
  await page.getByRole('button', { name: 'Why?' }).click()
  await wait(4)

  await say('Same click on the correct build.')
  const right = await order(CORRECT, 'Order placed', 0.8)
  const rightReview = await settled(CORRECT, right, 'match')
  await page.getByRole('link', { name: 'Inspect this order' }).click()
  await say('₹799 shown, ₹799 saved.')
  await wait(3.5)

  await loseReply(page)
  await say('Now we cut the server’s reply on purpose.')
  const hidden = await order(CORRECT, 'Order failed', 0.8)
  await wait(1.6)
  const lostScreen = await shot()
  const hiddenReview = await settled(CORRECT, hidden, 'saved_despite_failure')
  await say('And here the server really refuses the order.')
  const refused = await order(REFUSING, 'Order failed', 0.8)
  await wait(1.6)
  const refusedScreen = await shot()
  await settled(REFUSING, refused, 'match')
  expect(lostScreen.equals(refusedScreen), 'the two failure screens are identical').toBe(true)

  const picture = (image: Buffer) => `<img src="data:image/png;base64,${image.toString('base64')}">`
  await card(`<div class="pair">
    <div>${picture(lostScreen)}<b class="bad">✕ Order saved</b></div>
    <div>${picture(refusedScreen)}<b class="good">✓ No order</b></div></div>`)
  await say('Two identical screens. Only one order exists.')
  await wait(5)

  const pair = JSON.parse(readFileSync('/pair/result.json', 'utf8'))
  const [proof] = pair.cases
  expect(proof).toMatchObject({ broken: 'wrong total', corrected: 'passed', proven: true })
  const steps = readFileSync(`/pair/${proof.name}`, 'utf8')
  await card(`<h1>One wrong order becomes a test.</h1>
    <pre>${JSON.stringify(JSON.parse(steps).steps, null, 2)}</pre>
    <div class="pair"><b class="bad">✕ Broken build fails</b><b class="good">✓ Correct build passes</b></div>`)
  await say('The same file runs on both builds.')
  await wait(6)

  await page.goto(CORRECT)
  await still?.dispose()
  const results = page.getByRole('region', { name: 'Results' })
  if (await results.count()) {
    await results.evaluate((element) => window.scrollTo(0, element.getBoundingClientRect().top - 40))
    await say('Measured on real browser checkouts. Limits included.')
  } else {
    await say('Not measured yet.')
  }
  await wait(6)
  const length = Date.now() - started
  await page.screencast.stop()

  const clock = (ms: number) => new Date(ms).toISOString().slice(11, 23)
  const cues = captions.map(({ at, text }, i) => `${clock(at)} --> ${clock(captions[i + 1]?.at ?? length)}\n${text}`)
  writeFileSync('/out/checkout.en.vtt', `WEBVTT\n\n${cues.join('\n\n')}\n`)
  writeFileSync('/out/cases.json', JSON.stringify([
    { name: 'Wrong total', review: wrongReview },
    { name: 'Lost reply', review: hiddenReview },
    { name: 'Healthy', review: rightReview },
  ]))
})
