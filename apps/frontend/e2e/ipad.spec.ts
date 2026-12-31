import { expect, type Page, test } from '@playwright/test';

import { openPatient, signIn } from './helpers';

/** The page itself scrolls (docs/DESIGN.md § 5): a block that scrolls inside it holds the swipe or the wheel. */
async function expectOnlyThePageScrolls(page: Page) {
  await page.waitForLoadState('networkidle');
  const blocks = await page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>('body *')]
      .filter((el) => /auto|scroll/.test(getComputedStyle(el).overflowY) && el.scrollHeight > el.clientHeight)
      .map((el) => `${el.tagName} ${el.className}`),
  );
  expect(blocks, `blocks scrolling inside ${page.url()}`).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
}

test.use({ hasTouch: true, isMobile: true });

// One test, one sign-in: the API allows 10 a minute, for the whole suite
test('on iPad, only the page scrolls, « Rappel » included', async ({ page }) => {
  await signIn(page);
  for (const viewport of [
    { width: 1180, height: 820 },
    { width: 820, height: 1180 },
  ]) {
    await page.setViewportSize(viewport);

    await test.step(`pages, ${viewport.width} px wide`, async () => {
      for (const path of ['/dashboard', '/patients', '/appointments', '/invoices', '/settings']) {
        await page.goto(path);
        await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
        await expectOnlyThePageScrolls(page);
      }
      await page.evaluate(() => window.scrollTo(0, 400));
      expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
      expect((await page.getByRole('banner').boundingBox())?.y).toBe(0);
      // Another page starts at its top
      await page.getByRole('link', { name: 'Patients' }).click();
      await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
    });

    await test.step(`« Rappel », ${viewport.width} px wide`, async () => {
      await openPatient(page, 'Lucas', 'Moreau');
      await expectOnlyThePageScrolls(page);
      await page.getByRole('tab', { name: 'Suivi' }).click();
      await expectOnlyThePageScrolls(page);
      await page.getByRole('link', { name: 'Bilan', exact: true }).click();
      await expect(page.getByRole('button', { name: 'Terminer la séance' })).toBeVisible();
      const hint = page.getByRole('button', { name: 'J’ai compris' });
      if (await hint.isVisible()) await hint.click();
      const open = page.getByRole('button', { name: 'Ouvrir le rappel' });
      if (await open.isVisible()) await open.click();
      const panel = page.getByRole('complementary', { name: 'Rappel du dossier' });
      await expect.poll(async () => (await panel.boundingBox())?.width).toBeGreaterThan(200);
      await expectOnlyThePageScrolls(page);

      // Its end comes into view with the page's, and its handle stays within reach
      await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
      await expect
        .poll(async () => {
          const box = (await panel.boundingBox())!;
          return box.y + box.height;
        })
        .toBeLessThanOrEqual(viewport.height);
      await expect(page.getByRole('button', { name: 'Fermer le rappel' })).toBeInViewport();
    });
  }
});
