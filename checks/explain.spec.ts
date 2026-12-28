import { createServer } from 'node:http'
import { expect, type Page, test } from '@playwright/test'
import { ONE_TRY, openShop, placeOrder, review, waitForRecords } from './shop'

const RULE = 'The page and the server worked out different totals.'

async function wrongOrder(page: Page): Promise<string> {
  const id = await openShop(page)
  await placeOrder(page)
  await waitForRecords(id, ONE_TRY)
  expect((await review(page, id)).verdict).toBe('amount_mismatch')
  return id
}

test('rules say where to look', async ({ page }) => {
  const id = await wrongOrder(page)
  await page.goto(`/cases/${id}`)
  await page.getByRole('button', { name: 'Why?' }).click()
  await expect(page.getByText(RULE)).toBeVisible()
  await expect(page.getByText('Look for a coupon, tax or fee of ₹200 that only one side counts.')).toBeVisible()
  await expect(page.getByText('Written by AI')).toHaveCount(0)
})

test('a model may word the answer, and nothing breaks when it fails', async ({ page }) => {
  const asked: string[] = []
  let answer: { status?: number; finish?: string; text: string } = { status: 500, text: '' }
  const model = createServer((request, response) => {
    let body = ''
    request.on('data', (part) => (body += part))
    request.on('end', () => {
      asked.push(body)
      response.writeHead(answer.status ?? 200, { 'content-type': 'application/json' })
      response.end(JSON.stringify({
        candidates: [{ finishReason: answer.finish ?? 'STOP', content: { role: 'model', parts: [{ text: answer.text }] } }],
      }))
    })
  }).listen(9000)

  const id = await wrongOrder(page)
  const explain = async () => (await page.request.post(`/api/checkouts/${id}/explain`)).json()
  const good = JSON.stringify({ cause: 'The ₹200 coupon is probably dropped on save.', check: 'Read the code that saves the total.' })
  for (const bad of [
    { status: 500, text: '' },
    { text: 'not json' },
    { text: JSON.stringify({ cause: 'x'.repeat(999), check: 'y' }) },
    { finish: 'SAFETY', text: good },
    { text: JSON.stringify({ cause: 'A ₹50 fee was probably added.', check: 'Read the fee code.' }) },
  ]) {
    answer = bad
    expect(await explain()).toMatchObject({ source: 'rule', cause: RULE })
  }

  answer = { text: good }
  await page.goto(`/cases/${id}`)
  await page.getByRole('button', { name: 'Why?' }).click()
  await expect(page.getByText('The ₹200 coupon is probably dropped on save.')).toBeVisible()
  await expect(page.getByText('Written by AI. Check it.')).toBeVisible()
  await page.waitForTimeout(500)
  await page.screenshot({ path: '/out/explain.png' })
  const questions = asked.length
  expect(await explain()).toMatchObject({ source: 'model' })
  expect(asked.length, 'the same facts are asked once').toBe(questions)

  expect(questions).toBe(6)
  const facts = JSON.parse(asked.at(-1)!).contents[0].parts[0].text
  expect(JSON.parse(facts)).toEqual({
    verdict: 'amount_mismatch', reasons: ['stored_total_differs'], shown: '₹799', saved: '₹999',
    tries: [{ shown: '₹799', http_status: 201, page_said: 'success' }],
  })
  expect((await review(page, id)).verdict).toBe('amount_mismatch')
  model.close()
})
