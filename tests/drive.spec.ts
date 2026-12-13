import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { expect, test } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.clock.install();
  await page.goto('/');
});

test('drives the exit, reviews the event timeline, and retries the same settings', async ({ page }) => {
  await expect(page.getByRole('heading', { name: '分岐を予習する' })).toBeVisible();
  await page.getByRole('button', { name: '練習を開始' }).click();
  await page.keyboard.press('ArrowLeft');
  await page.clock.runFor(4000);
  await expect(page.getByTestId('current-lane')).toHaveText('左車線');
  await page.clock.runFor(50_000);
  await expect(page.getByRole('heading', { name: '目的方面に到達' })).toBeVisible();
  await expect(page.getByText('左車線へ移動しました')).toBeVisible();
  await page.getByRole('button', { name: '同じ条件で再挑戦' }).click();
  await expect(page.getByTestId('current-lane')).toHaveText('中央車線');
});

test('continues safely after taking the other branch', async ({ page }) => {
  await page.getByRole('button', { name: '練習を開始' }).click();
  await page.clock.runFor(55_000);
  await expect(page.getByRole('heading', { name: '目的と異なる方面を走行' })).toBeVisible();
  await expect(page.getByText('安全面 合格')).toBeVisible();
});

test('selects the four-lane stage, takes the left branch, and reviews and retries it', async ({ page }) => {
  test.setTimeout(65_000);
  const stage = page.getByRole('radio', { name: '4車線の分岐', exact: true });
  await expect(stage).toBeVisible();
  await stage.check();
  await expect(page.getByRole('heading', { name: '4車線の分岐' })).toBeVisible();
  await expect(page.getByRole('radio', { name: /方面C.*左2車線/ })).toBeChecked();
  await expect(page.getByRole('radio', { name: /方面D.*右2車線/ })).toBeVisible();
  await page.getByRole('button', { name: '練習を開始' }).click();
  await expect(page.getByTestId('current-lane')).toHaveText('左から3車線目');
  await expect(page.getByText('左2車線が目的方面につながります')).toBeVisible();
  await page.keyboard.press('ArrowLeft');
  await page.clock.runFor(3000);
  await expect(page.getByTestId('current-lane')).toHaveText('左から2車線目');
  await page.clock.runFor(31_000);
  await expect(page.getByText('合流まで', { exact: true })).toBeVisible();
  await expect(page.getByText('右から合流', { exact: true })).toBeVisible();
  await page.keyboard.press('ArrowLeft');
  await page.clock.runFor(3000);
  await expect(page.getByTestId('current-lane')).toHaveText('左車線');
  await page.clock.runFor(28_000);
  await expect(page.getByRole('heading', { name: '目的方面に到達' })).toBeVisible();
  const branch = page.getByRole('button', { name: /方面C \/ 左分岐へ進みました/ });
  await branch.click();
  await expect(branch).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByText('分岐手前 · 区間内 560 m')).toBeVisible();
  const merge = page.getByRole('button', { name: /合流車と車線を分けて通過しました/ });
  await merge.click();
  await expect(merge).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByText('方面C / 左分岐 · 区間内 287 m')).toBeVisible();
  await page.getByRole('button', { name: '同じ条件で再挑戦' }).click();
  await expect(page.getByRole('heading', { name: '方面C / 左分岐' })).toBeVisible();
  await expect(page.getByTestId('current-lane')).toHaveText('左から3車線目');
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'ステージ選択へ' }).click();
  await expect(stage).toBeChecked();
});

test('stays in the right group and finishes the four-lane stage', async ({ page }) => {
  const stage = page.getByRole('radio', { name: '4車線の分岐', exact: true });
  await expect(stage).toBeVisible();
  await stage.check();
  await page.getByRole('radio', { name: /方面D.*右2車線/ }).check();
  await page.getByRole('button', { name: '練習を開始' }).click();
  await expect(page.getByText('現在の車線で進めます')).toBeVisible();
  await page.clock.runFor(48_000);
  await expect(page.getByRole('heading', { name: '目的方面に到達' })).toBeVisible();
  await expect(page.getByRole('button', { name: /方面D \/ 本線へ進みました/ })).toBeVisible();
});

test('drives from the right feeder, waits for the mainline, and reviews the entry', async ({ page }) => {
  test.setTimeout(70_000);
  await page.getByRole('radio', { name: '4車線の分岐', exact: true }).check();
  const feeder = page.getByRole('radio', { name: '右側の連絡路', exact: true });
  await feeder.check();
  await page.getByRole('button', { name: '練習を開始' }).click();
  await expect(page.getByText('合流まで', { exact: true })).toBeVisible();
  await expect(page.locator('.instrument.speed strong')).toHaveText('36');
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.down('ArrowUp');
  await page.clock.runFor(4000);
  await page.keyboard.up('ArrowUp');
  await expect(page.locator('.instrument.speed strong')).toHaveText(/6\d/);
  await page.clock.runFor(14_000);
  await expect(page.getByText('連絡路で待機中', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: '合流する', exact: true }).click();
  await page.clock.runFor(350);
  await expect(page.getByText('合流を選択済み', { exact: true })).toBeVisible();
  await page.keyboard.down('ArrowUp');
  await page.clock.runFor(6600);
  await page.keyboard.up('ArrowUp');
  await expect(page.getByTestId('current-lane')).toHaveText('右車線');
  await page.clock.runFor(24_000);
  await expect(page.getByRole('heading', { name: '目的方面に到達' })).toBeVisible();
  await expect(page.getByText('連絡路で加速を始めました')).toBeVisible();
  const entry = page.getByRole('button', { name: /本線の右車線に合流しました/ });
  await expect(entry).toContainText('前方');
  await expect(entry).toContainText('後方');
  await expect(entry).toContainText('判断から合流');
  await expect(entry).toContainText('加速操作');
  await entry.click();
  await expect(page.getByText('右側の連絡路 · 区間内 205 m')).toBeVisible();
  await page.getByRole('button', { name: '同じ条件で再挑戦' }).click();
  await expect(page.getByText('合流まで', { exact: true })).toBeVisible();
  await expect(page.locator('.instrument.speed strong')).toHaveText('36');
});

test('holds a single lane change, pauses on blur, and stays paused until resumed', async ({ page }) => {
  await page.getByRole('button', { name: '練習を開始' }).click();
  await page.keyboard.down('ArrowRight');
  await page.keyboard.down('ArrowRight');
  await page.clock.runFor(4000);
  await page.keyboard.up('ArrowRight');
  await expect(page.getByTestId('current-lane')).toHaveText('右車線');
  await page.evaluate(() => window.dispatchEvent(new Event('blur')));
  await expect(page.getByRole('heading', { name: '一時停止中' })).toBeVisible();
  for (let index = 0; index < 4; index++) {
    await page.keyboard.press('Tab');
    expect(await page.evaluate(() => document.activeElement?.matches('summary'))).toBe(false);
  }
  const distance = await page.getByTestId('distance').innerText();
  await page.clock.runFor(5000);
  await expect(page.getByTestId('distance')).toHaveText(distance);
  await page.getByRole('button', { name: '走行を再開' }).click();
  await page.clock.runFor(1100);
  await expect(page.getByTestId('distance')).not.toHaveText(distance);
});

test('opens the portable file offline, reloads, and plays through with attribution', async ({ page }) => {
  const external: string[] = [];
  await page.route(/^https?:/, route => {
    external.push(route.request().url());
    return route.abort();
  });
  await page.context().setOffline(true);
  await page.goto(pathToFileURL(resolve('dist/HIGHWAY-LAB.html')).href);
  await page.reload();
  await page.getByText('出典・データ状態', { exact: true }).click();
  await expect(page.getByText('HIGHWAY LAB 架空ステージ', { exact: true })).toBeVisible();
  await page.getByText('御殿場JCTの分岐とデータ', { exact: true }).click();
  const preview = page.getByRole('region', { name: '御殿場JCTの分岐とデータ' });
  await expect(preview.getByText('左2車線', { exact: true })).toBeVisible();
  await expect(preview.getByText('E1A 新東名', { exact: true })).toBeVisible();
  await expect(preview.getByText('右2車線', { exact: true })).toBeVisible();
  await expect(preview.getByText('E1 東名', { exact: true })).toBeVisible();
  await expect(preview.getByText(/約420 m〜2\.41 km/)).toBeVisible();
  await expect(preview.getByText(/進路変更禁止の区間・対象車線は未確定/)).toBeVisible();
  await expect(preview.getByText('実在走行は準備中', { exact: true })).toBeVisible();
  await expect(preview.getByRole('button', { name: /走行|練習/ })).toHaveCount(0);
  await page.getByRole('switch', { name: '練習ナビ' }).click();
  await page.getByRole('button', { name: '練習を開始' }).click();
  await expect(page.getByText('ナビ OFF', { exact: true })).toBeVisible();
  await page.clock.runFor(55_000);
  await expect(page.getByRole('heading', { name: '目的と異なる方面を走行' })).toBeVisible();
  expect(external).toEqual([]);
});

test('applies a quick keyboard tap even when released between simulation ticks', async ({ page }) => {
  await page.getByRole('button', { name: '練習を開始' }).click();
  for (let index = 0; index < 4; index++) {
    await page.keyboard.press('ArrowUp');
    await page.clock.runFor(75);
  }
  await expect(page.locator('.instrument.speed strong')).toHaveText('73');
});

test('offers on-screen input at narrow widths and confirms the high-traffic selection', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const preview = page.getByRole('region', { name: '御殿場JCTの分岐とデータ' });
  const previewToggle = preview.locator('summary');
  await previewToggle.focus();
  await page.keyboard.press('Enter');
  await expect(preview.getByText('実在走行は準備中')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  await page.keyboard.press('Enter');
  await expect(preview.getByText('実在走行は準備中')).toBeHidden();
  await page.getByRole('radio', { name: '多い' }).check();
  await page.getByRole('button', { name: '練習を開始' }).click();
  await expect(page.getByText('狭い画面では下の操作ボタンを使って走行できます。')).toBeVisible();
  await page.getByRole('button', { name: '左へ' }).click();
  await page.clock.runFor(300);
  await expect(page.getByText(/後方車が接近中/)).toBeVisible();
  await expect(page.getByTestId('current-lane')).toHaveText('中央車線');
  await page.clock.runFor(12700);
  await page.getByRole('button', { name: '左へ' }).click();
  await page.clock.runFor(3900);
  await expect(page.getByTestId('current-lane')).toHaveText('左車線');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
});
