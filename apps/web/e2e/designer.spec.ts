import { expect, test } from '@playwright/test';

/** 设计器：加载示例、画布内容、刷新后草稿还在 */

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await page.getByRole('tab', { name: '设计器' }).click();
  const clear = page.getByRole('button', { name: '清空画布' });
  if (await clear.isEnabled()) await clear.click();
});

test('加载示例后画布上有 10 个字段', async ({ page }) => {
  await page.getByRole('button', { name: '加载示例' }).click();

  await expect(page.getByText('10 个字段', { exact: true })).toBeVisible();
  await expect(page.locator('.field-row')).toHaveCount(10);
  await expect(page.getByText('延期理由')).toBeVisible();
  await expect(page.getByText('借用天数')).toBeVisible();
});

test('刷新页面后草稿还在（localStorage 持久化）', async ({ page }) => {
  await page.getByRole('button', { name: '加载示例' }).click();
  await expect(page.locator('.field-row')).toHaveCount(10);

  await page.reload();
  await page.getByRole('tab', { name: '设计器' }).click();

  await expect(page.locator('.field-row')).toHaveCount(10);
});

test('点组件能把字段加到画布，删除后数量减少', async ({ page }) => {
  await page.getByRole('button', { name: '单行文本', exact: true }).click();
  await page.getByRole('button', { name: /数\s*字/ }).click();
  await expect(page.locator('.field-row')).toHaveCount(2);

  await page
    .locator('.field-row')
    .last()
    .getByRole('button', { name: /删\s*除/ })
    .click();
  await expect(page.locator('.field-row')).toHaveCount(1);
});
