// Runs on the build that refuses every order.
import { expect, test } from '@playwright/test'
import { db, fakeSuccess, ONE_TRY, openShop, placeOrder, review, savedOrders, waitForRecords } from './shop'

test('a refused order is a confirmed absence', async ({ page }) => {
  const id = await openShop(page)
  await placeOrder(page, 'Order failed')
  await page.waitForTimeout(700)
  await page.screenshot({ path: '/out/failure-screen.png' })
  await waitForRecords(id, ONE_TRY)

  expect(await savedOrders(id)).toEqual([])
  const { rows } = await db.query('SELECT phase FROM checkouts WHERE id = $1', [id])
  expect(rows).toEqual([{ phase: 'closed' }])
  expect(await review(page, id)).toMatchObject({ verdict: 'match', reasons: ['no_order_and_failure_shown'] })
})

test('success on screen without an order is caught', async ({ page }) => {
  await fakeSuccess(page)
  const id = await openShop(page)
  await placeOrder(page)
  await waitForRecords(id, ONE_TRY)
  expect(await savedOrders(id)).toEqual([])
  expect(await review(page, id)).toMatchObject({ verdict: 'success_without_order', saved_paise: null })
})
