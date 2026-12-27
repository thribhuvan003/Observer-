// check.sh kills and restarts the reviewer when this test asks for it.
import { existsSync, writeFileSync } from 'node:fs'
import { expect, test } from '@playwright/test'
import { db, holdRecord, ONE_TRY, openShop, placeOrder, review, waitForRecords } from './shop'

async function ask(what: 'kill' | 'start') {
  writeFileSync(`/out/${what}.ask`, '')
  await expect.poll(() => existsSync(`/out/${what}.done`), { message: `${what} the reviewer`, timeout: 20_000 }).toBe(true)
}

test('a reviewer killed in the middle loses nothing', async ({ page }) => {
  test.setTimeout(60_000)
  const held = await holdRecord(page, 'result')
  const id = await openShop(page)
  await placeOrder(page)
  await waitForRecords(id, ['request', 'response', 'submit'])
  expect((await review(page, id)).verdict).toBe('unknown')

  // Holding this table stops the reviewer after it locks the review, before it can answer.
  const barrier = await db.connect()
  await barrier.query('BEGIN')
  await barrier.query('LOCK TABLE orders IN ACCESS EXCLUSIVE MODE')
  await held[0]!.continue()
  await expect
    .poll(async () => (await db.query(
      `SELECT count(*)::int AS n FROM pg_stat_activity
       WHERE wait_event_type = 'Lock' AND query LIKE '%creator_attempt_id%'`)).rows[0].n)
    .toBe(1)
  const claimed = await db.query('SELECT 1 FROM reviews WHERE checkout_id = $1 FOR UPDATE SKIP LOCKED', [id])
  expect(claimed.rows, 'the reviewer holds the review').toEqual([])

  await ask('kill')
  await barrier.query('ROLLBACK')
  barrier.release()

  // The old answer is out of date, so it must not be shown.
  const waiting = await page.request.get(`/api/checkouts/${id}/review`)
  expect(waiting.status()).toBe(202)
  expect(await waiting.json()).toMatchObject({ state: 'pending', verdict: null, reasons: [] })

  await ask('start')
  await waitForRecords(id, ONE_TRY)
  expect((await review(page, id)).verdict).toBe('match')
  const { rows } = await db.query(
    'SELECT count(*)::int AS n, count(DISTINCT checkout_id)::int AS checkouts FROM reviews')
  expect(rows[0].n, 'one review per checkout').toBe(rows[0].checkouts)
})
