import { test, expect } from '@playwright/test';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

test.use({
  launchOptions: {
    executablePath: process.env.CHROMIUM_PATH,
    args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'],
  },
});

test('renders the portable 3D scene and switches the driving view on a narrow screen', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.context().setOffline(true);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(pathToFileURL(resolve('dist/HIGHWAY-LAB.html')).href);
  await expect(page.locator('canvas.perspective')).toBeVisible();
  await page.getByRole('radio', { name: '4車線の分岐' }).check();
  await page.getByRole('radio', { name: '右側の連絡路' }).check();
  await page.getByRole('button', { name: '練習を開始' }).click();
  await expect(page.locator('.radar canvas')).toBeVisible();
  await page.getByRole('button', { name: '俯瞰に切替' }).click();
  await expect(page.locator('canvas.perspective')).toHaveCount(0);
  await page.getByRole('button', { name: '3Dに戻す' }).click();
  await expect(page.locator('canvas.perspective')).toBeVisible();
  await expect(page.locator('.radar canvas')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  expect(errors).toEqual([]);
});

test('shows three live mirrors in the driving seat and restores the seat after map view', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByRole('radio', { name: '運転席' }).check();
  await page.getByRole('radio', { name: '多い' }).check();
  await page.getByRole('button', { name: '練習を開始' }).click();
  await expect(page.locator('.glass')).toHaveCount(3);
  await expect(page.locator('.radar')).toHaveCount(0);
  await page.getByRole('button', { name: '俯瞰に切替' }).click();
  await page.getByRole('button', { name: '3Dに戻す' }).click();
  await expect(page.locator('.glass')).toHaveCount(3);
  await page.getByRole('button', { name: '追従視点' }).click();
  await expect(page.locator('.radar')).toBeVisible();
  await page.getByRole('button', { name: '運転席' }).click();
  await expect(page.locator('.glass')).toHaveCount(3);
});
