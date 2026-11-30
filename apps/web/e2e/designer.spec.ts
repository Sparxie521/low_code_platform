import { expect, test } from '@playwright/test';

/** 设计器：加载示例、拖拽、属性面板、撤销重做、刷新持久化 */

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

test('把组件从面板拖进画布', async ({ page }) => {
  await page
    .getByRole('button', { name: '单行文本', exact: true })
    .dragTo(page.locator('.canvas-drop'));

  await expect(page.locator('.field-row')).toHaveCount(1);
  await expect(page.locator('.field-row').first()).toContainText('单行文本');
});

test('属性面板改标题，画布和撤销都跟着变', async ({ page }) => {
  await page.getByRole('button', { name: '单行文本', exact: true }).click();
  await expect(page.locator('.field-row')).toHaveCount(1);

  const titleInput = page.locator('.property-field').filter({ hasText: '标题' }).locator('input');
  await titleInput.fill('借用事由');
  await titleInput.press('Enter');
  await expect(page.locator('.field-row').first()).toContainText('借用事由');

  // 失焦后按 Ctrl+Z 撤销（输入框里不拦截快捷键）
  await page.locator('.app-header').click();
  await page.keyboard.press('Control+z');
  await expect(page.locator('.field-row').first()).toContainText('单行文本');

  // Ctrl+Y 重做
  await page.keyboard.press('Control+y');
  await expect(page.locator('.field-row').first()).toContainText('借用事由');
});

test('加字段后可以撤销和重做', async ({ page }) => {
  await page.getByRole('button', { name: '单行文本', exact: true }).click();
  await page.getByRole('button', { name: /数\s*字/ }).click();
  await expect(page.locator('.field-row')).toHaveCount(2);

  await page.keyboard.press('Control+z');
  await expect(page.locator('.field-row')).toHaveCount(1);

  await page.keyboard.press('Control+y');
  await expect(page.locator('.field-row')).toHaveCount(2);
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
