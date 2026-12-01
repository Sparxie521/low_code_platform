import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';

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
  const source = await page.getByRole('button', { name: '单行文本', exact: true }).boundingBox();
  const canvas = await page.locator('.canvas-drop').boundingBox();
  if (!source || !canvas) throw new Error('组件或画布不可见');
  const sourceX = source.x + source.width / 2;
  const sourceY = source.y + source.height / 2;
  await page.mouse.move(sourceX, sourceY);
  await page.mouse.down();
  await page.mouse.move(canvas.x + canvas.width / 2, canvas.y + 40, { steps: 12 });
  await page.mouse.up();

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

test('窄屏下可搜索和复制字段，并往返导入下载的表单', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const search = page.getByRole('textbox', { name: '搜索组件' });
  await search.fill('text');
  await expect(page.getByRole('button', { name: '日期', exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: '单行文本', exact: true }).click();
  await page.getByRole('button', { name: /复\s*制/ }).click();
  await expect(page.locator('.field-row')).toHaveCount(2);
  await expect(page.locator('.field-row').last()).toContainText('text_1_copy_1');

  await page.getByRole('button', { name: '表单设置' }).click();
  const dialog = page.getByRole('dialog', { name: '表单设置' });
  await dialog.getByLabel('表单名称').fill('活动报名');
  await dialog.getByLabel('表单说明').fill('请填写报名资料。');
  await dialog.getByRole('button', { name: /保\s*存/ }).click();
  await expect(page.getByRole('heading', { name: '活动报名' })).toBeVisible();

  const downloadReady = page.waitForEvent('download');
  await page.getByRole('button', { name: '下载 DSL' }).click();
  const download = await downloadReady;
  const filePath = await download.path();
  expect(download.suggestedFilename()).toBe('活动报名.json');
  expect(JSON.parse(await readFile(filePath, 'utf8'))).toMatchObject({
    name: '活动报名',
    description: '请填写报名资料。',
    fields: [{ name: 'text_1' }, { name: 'text_1_copy_1' }],
  });

  await page.getByRole('button', { name: '清空画布' }).click();
  const fileInput = page.locator('input[type=file]');
  await fileInput.setInputFiles(filePath);
  await expect(page.getByRole('heading', { name: '活动报名' })).toBeVisible();
  await expect(page.locator('.field-row')).toHaveCount(2);

  await fileInput.setInputFiles({
    name: 'invalid.json',
    mimeType: 'application/json',
    buffer: Buffer.from('{'),
  });
  await expect(page.getByText('文件不是有效的 JSON。')).toBeVisible();
  await expect(page.locator('.field-row')).toHaveCount(2);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
});
