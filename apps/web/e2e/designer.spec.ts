import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';

/** 设计器：加载示例、点击组件库添加、属性面板修改、撤销重做、刷新持久化、下载 JSON */

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await page.getByRole('tab', { name: '表单设计器' }).click();
  // Clear canvas if button exists
  const clear = page.getByRole('button', { name: '清空画布' });
  if (await clear.isVisible()) await clear.click();
});

test('加载示例后画布有多个字段', async ({ page }) => {
  await page.getByRole('button', { name: '加载示例' }).click();
  // Canvas has multiple field rows — count them (includes group + grid + nested children)
  const rows = page.locator('[data-testid="canvas-field"]');
  await expect(rows.first()).toBeVisible();
  const count = await rows.count();
  expect(count).toBeGreaterThan(5);
  await expect(page.getByText('延期理由')).toBeVisible();
  await expect(page.getByText('借用天数')).toBeVisible();
});

test('刷新页面后草稿还在（IndexedDB 持久化）', async ({ page }) => {
  await page.getByRole('button', { name: '加载示例' }).click();
  await expect(page.locator('[data-testid="canvas-field"]').first()).toBeVisible();
  await page.reload();
  await page.getByRole('tab', { name: '表单设计器' }).click();
  await expect(page.getByText('延期理由')).toBeVisible();
});

test('点击组件库物料能把字段加到画布', async ({ page }) => {
  // 清空先
  await page.getByRole('button', { name: '清空画布' }).click();
  // Click a palette item (it should add to canvas on click)
  await page.getByRole('button', { name: '单行文本' }).first().click();
  await expect(page.locator('[data-testid="canvas-field"]').first()).toContainText('单行文本');
});

test('属性面板改字段标签，画布跟着变', async ({ page }) => {
  await page.getByRole('button', { name: '清空画布' }).click();
  await page.getByRole('button', { name: '单行文本' }).first().click();
  // Click the field on canvas to select it (so PropertyPanel shows it)
  await page.locator('[data-testid="canvas-field"]').first().click();
  // Find the property input for "字段标签 (Label)"
  const labelInput = page.getByLabel('字段标签 (Label)').first();
  await labelInput.fill('借用事由');
  await labelInput.press('Enter');
  await expect(page.locator('[data-testid="canvas-field"]').first()).toContainText('借用事由');
  // Ctrl+Z undo
  await page.keyboard.press('Control+z');
  await expect(page.locator('[data-testid="canvas-field"]').first()).toContainText('单行文本');
});

test('加字段后可以撤销和重做', async ({ page }) => {
  await page.getByRole('button', { name: '清空画布' }).click();
  await page.getByRole('button', { name: '单行文本' }).first().click();
  await page.getByRole('button', { name: '数字输入' }).first().click();
  await expect(page.locator('[data-testid="canvas-field"]')).toHaveCount(2);
  // Undo removes last added
  await page.keyboard.press('Control+z');
  await expect(page.locator('[data-testid="canvas-field"]')).toHaveCount(1);
  // Redo brings it back
  await page.keyboard.press('Control+y');
  await expect(page.locator('[data-testid="canvas-field"]')).toHaveCount(2);
});

test('选字段后点删除按钮能移除', async ({ page }) => {
  await page.getByRole('button', { name: '清空画布' }).click();
  await page.getByRole('button', { name: '单行文本' }).first().click();
  await page.getByRole('button', { name: '数字输入' }).first().click();
  await expect(page.locator('[data-testid="canvas-field"]')).toHaveCount(2);
  // Click last field to select → reveals delete button
  await page.locator('[data-testid="canvas-field"]').last().click();
  await page.getByRole('button', { name: /删除/ }).click();
  await expect(page.locator('[data-testid="canvas-field"]')).toHaveCount(1);
});

test('表单设置弹窗 + 下载 JSON', async ({ page }) => {
  await page.getByRole('button', { name: '加载示例' }).click();
  // Open form settings dialog (icon button with tooltip title)
  await page.getByTitle('表单名称 / 说明').click();
  const dialog = page.getByRole('dialog').filter({ hasText: '表单设置' });
  await expect(dialog).toBeVisible();
  await dialog.getByLabel('表单名称').fill('活动报名');
  await dialog.getByLabel('表单说明').fill('请填写报名资料。');
  await dialog.getByRole('button', { name: /保\s*存/ }).click();
  // Open "更多" dropdown menu, click 下载 JSON
  await page.getByTitle('更多操作').click();
  const downloadReady = page.waitForEvent('download');
  await page.getByRole('menuitem', { name: '下载 JSON' }).click();
  const download = await downloadReady;
  const filePath = await download.path();
  const content = JSON.parse(await readFile(filePath, 'utf8'));
  expect(content.title).toBe('活动报名');
  expect(content.description).toBe('请填写报名资料。');
});
