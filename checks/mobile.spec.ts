import { expect, test } from '@playwright/test'
import { openShop, placeOrder } from './shop'

for (const width of [320, 390, 760, 1440]) {
  test(`every page fits ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 })
    await page.emulateMedia({ reducedMotion: 'reduce' })
    const id = await openShop(page)
    await placeOrder(page)
    await expect
      .poll(async () => (await (await page.request.get(`/api/checkouts/${id}/review`)).json()).capture)
      .toBe('stored')
    for (const [name, path] of [['home', '/'], ['orders', '/cases'], ['case', `/cases/${id}`], ['shop', '/checkout'], ['demo', '/checkout?demo=lost-reply']]) {
      await page.goto(path!)
      await expect(page.locator('h1')).not.toHaveText('Checking…')
      await page.waitForTimeout(300)
      await page.screenshot({ path: `/out/${name}-${width}.png`, fullPage: true })
      const found = await page.evaluate(() => ({
        overflow: document.documentElement.scrollWidth - window.innerWidth,
        small: [...document.querySelectorAll<HTMLElement>('main button, main summary, main input, nav a')]
          .filter((el) => el.checkVisibility() && el.getBoundingClientRect().height < 44)
          .map((el) => el.outerHTML.slice(0, 80)),
        moving: document.getAnimations().filter((a) => a.playState === 'running').length,
      }))
      expect(found, `${name} at ${width}`).toEqual({ overflow: 0, small: [], moving: 0 })
    }
  })
}
