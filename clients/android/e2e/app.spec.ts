import { expect, test } from '@playwright/test'

async function expectMobileViewport(page: import('@playwright/test').Page) {
  await page.waitForTimeout(320)
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
  ).toBe(true)
}

test('text-only mobile shell navigates between all modules', async ({ page }) => {
  for (const viewport of [
    { width: 360, height: 800 },
    { width: 393, height: 873 },
    { width: 412, height: 915 },
  ]) {
    await page.setViewportSize(viewport)
    await page.goto('/', { waitUntil: 'domcontentloaded' })

    await expect(page.getByRole('heading', { name: '平安打卡' })).toBeVisible()
    await expect(page.locator('img')).toHaveCount(0)
    await expect(page.getByRole('tab')).toHaveCount(4)
    await expectMobileViewport(page)

    for (const tab of ['签到', '批量', '我的', '首页']) {
      const tabControl = page.getByRole('tab', { name: tab })
      await tabControl.click()
      await expect(tabControl).toHaveAttribute('aria-selected', 'true')
      await expectMobileViewport(page)
    }
  }
})

test('reduced-motion removes the navigation movement', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/', { waitUntil: 'domcontentloaded' })
  await page.getByRole('tab', { name: '签到' }).click()

  await expect(page.getByRole('heading', { name: '签到' })).toBeVisible()
  const animationDurationSeconds = await page
    .locator('.screen-transition')
    .evaluate((element) => parseFloat(getComputedStyle(element).animationDuration))

  expect(animationDurationSeconds).toBeLessThanOrEqual(0.001)
  await page.getByRole('tab', { name: '首页' }).click()
  expect(await page.evaluate(() => document.getAnimations().length)).toBe(0)
})

test('keeps actions above navigation and opens local history in view', async ({ page }) => {
  for (const viewport of [{ width: 780, height: 360 }, { width: 320, height: 620 }]) {
    await page.setViewportSize(viewport)
    await page.goto('/')
    await expect(page.getByRole('button', { name: '管理账号' })).toBeInViewport({ ratio: 1 })
    const content = page.getByRole('main')
    await expect(content).toBeVisible()
    expect(await content.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true)
    const contentBox = await content.boundingBox()
    const navigationBox = await page.getByRole('tablist').boundingBox()
    expect(contentBox!.y + contentBox!.height).toBeLessThanOrEqual(navigationBox!.y)

    await page.getByRole('button', { name: '查看记录' }).click()
    const history = page.getByRole('heading', { name: '签到记录' })
    await expect(history).toBeFocused()
    await expect(history).toBeInViewport({ ratio: 1 })
  }
})
