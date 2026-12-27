// Repeats exported cases on whichever build is running. It never asks Observer for its opinion.
import { readdirSync, readFileSync } from 'node:fs'
import { expect, test } from '@playwright/test'
import { Ajv } from 'ajv'
import schema from './case.schema.json' with { type: 'json' }
import { loseReply, openShop, placeOrder, savedOrders, seedQuote } from './shop'

type Step = { do: 'open_shop' } | { do: 'place_order'; reply: 'delivered' | 'lost' }
type Case = { expected_paise: number; saved_paise: number; steps: Step[] }

const FOLDER = '/cases'
const valid = new Ajv({ strictTuples: false }).compile<Case>(schema)

for (const file of readdirSync(FOLDER).filter((name) => name.endsWith('.json')).sort()) {
  test(file, async ({ page }) => {
    const read = () => JSON.parse(readFileSync(`${FOLDER}/${file}`, 'utf8'))
    expect(read, 'CASE is readable').not.toThrow()
    const found: unknown = read()
    if (!valid(found)) throw new Error(`CASE is not valid: ${JSON.stringify(valid.errors)}`)

    await seedQuote(page, found.expected_paise + Number(process.env.WRONG_ITEM ?? 0))
    let id = ''
    for (const step of found.steps) {
      if (step.do === 'open_shop') {
        id = await openShop(page)
        const shown = (await page.locator('[data-total]').innerText()).replace(/[₹,]/g, '')
        expect(Math.round(Number(shown) * 100), 'SHOWN total').toBe(found.expected_paise)
      } else {
        if (step.reply === 'lost') await loseReply(page)
        await placeOrder(page, step.reply === 'lost' ? 'Order failed' : 'Order placed')
      }
    }
    const orders = await savedOrders(id)
    expect(orders, 'ONE order').toHaveLength(1)
    const saved = orders[0]!.total_paise
    // Right, or wrong in the way that was recorded. Anything else is a different bug.
    expect([found.expected_paise, found.saved_paise], 'KNOWN saved total').toContain(saved)
    expect(saved, 'TARGET saved total').toBe(found.expected_paise)
  })
}
