import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';

/** 全局：自动接受所有 confirm/alert dialog */
test.beforeEach(async ({ page }) => {
  page.on('dialog', (dialog) => dialog.accept());
  await page.goto('/');
  // 等 tab 出现再点 —— Widget 首次加载 IndexedDB 草稿有 delay
  const tab = page.getByRole('tab', { name: '表单设计器' });
  await tab.waitFor({ state: 'visible', timeout: 10000 });
  await tab.click();
  // 等 Toolbar 完全渲染 —— 等"加载示例"按钮出现
  await page.getByRole('button', { name: '加载示例' }).waitFor({ state: 'visible' });
});

test('加载示例后画布有多个字段', async ({ page }) => {
  await page.getByRole('button', { name: '加载示例' }).click();
  // Canvas has multiple field rows — wait for first one
  const rows = page.locator('[data-testid="canvas-field"]');
  await rows.first().waitFor({ state: 'visible' });
  const count = await rows.count();
  expect(count).toBeGreaterThan(5);
  await expect(page.getByText('延期理由')).toBeVisible();
  await expect(page.getByText('借用天数')).toBeVisible();
});

test('刷新页面后草稿还在（IndexedDB 持久化）', async ({ page }) => {
  // 先确保有草稿 —— 点加载示例，等 Canvas 有东西
  await page.getByRole('button', { name: '加载示例' }).click();
  await page.locator('[data-testid="canvas-field"]').first().waitFor({ state: 'visible' });
  // 草稿是字段变化后 300ms 防抖才落盘，等写入完成再刷新，否则必然读到空草稿
  await page.waitForFunction(() => localStorage.getItem('form_designer_draft_v1') !== null);
  // reload —— 等整个应用加载完（不是仅 domcontentloaded）
  await page.reload({ waitUntil: 'load' });
  // 等 Tab 出现再点 —— Widget 异步恢复 IndexedDB 草稿需要时间
  await page.getByRole('tab', { name: '表单设计器' }).waitFor({ state: 'visible', timeout: 10000 });
  await page.getByRole('tab', { name: '表单设计器' }).click();
  // 等 Canvas 第一个字段出现 —— 这说明草稿已恢复
  await page
    .locator('[data-testid="canvas-field"]')
    .first()
    .waitFor({ state: 'visible', timeout: 15000 });
  await expect(page.getByText('延期理由')).toBeVisible();
});

test('点击组件库物料能把字段加到画布', async ({ page }) => {
  // 先清空 —— confirm dialog 会被 beforeEach 的 handler 接受
  const clearBtn = page.getByRole('button', { name: '清空画布' });
  if (await clearBtn.isVisible()) await clearBtn.click();
  // 点组件库物料 —— DraggableMaterial 是 role=button + aria-label=物料名
  const paletteItem = page.getByRole('button', { name: '单行文本' }).first();
  await paletteItem.waitFor({ state: 'visible' });
  await paletteItem.click();
  // Canvas 出现新字段
  await expect(page.locator('[data-testid="canvas-field"]').first()).toContainText('单行文本');
});

test('属性面板改字段标签，画布跟着变', async ({ page }) => {
  // 先清空
  const clearBtn = page.getByRole('button', { name: '清空画布' });
  if (await clearBtn.isVisible()) await clearBtn.click();
  // 添加字段
  await page.getByRole('button', { name: '单行文本' }).first().click();
  // 点击 Canvas 字段选中它 —— 选中后右侧 PropertyPanel 显示属性
  const canvasField = page.locator('[data-testid="canvas-field"]').first();
  await canvasField.waitFor({ state: 'visible' });
  await canvasField.click();
  // 等 PropertyPanel 渲染 —— "字段标签 (Label)" 的 input 出现
  // PropertyPanel 用 antd Form.Item，label 是 "字段标签 (Label)"
  // Playwright getByLabel 会找 label 关联的 input（Form.Item 没设 htmlFor，
  // 但 antd Form.Item 的 label 会放在 Form.Item 容器上，getByText 过滤更稳）
  const labelInput = page
    .locator('.ant-form-item')
    .filter({ hasText: /字段标签/ })
    .locator('input');
  await labelInput.waitFor({ state: 'visible' });
  await labelInput.fill('借用事由');
  await canvasField.click(); // 失焦，触发 Redux update
  // 画布显示新 label
  await expect(canvasField).toContainText('借用事由');
  // Ctrl+Z 撤销
  await page.keyboard.press('Control+z');
  await expect(canvasField).toContainText('单行文本');
  // Ctrl+Y 重做
  await page.keyboard.press('Control+y');
  await expect(canvasField).toContainText('借用事由');
});

test('加字段后可以撤销和重做', async ({ page }) => {
  const clearBtn = page.getByRole('button', { name: '清空画布' });
  if (await clearBtn.isVisible()) await clearBtn.click();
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
  const clearBtn = page.getByRole('button', { name: '清空画布' });
  if (await clearBtn.isVisible()) await clearBtn.click();
  await page.getByRole('button', { name: '单行文本' }).first().click();
  await page.getByRole('button', { name: '数字输入' }).first().click();
  await expect(page.locator('[data-testid="canvas-field"]')).toHaveCount(2);
  // 点最后一个字段选中它（选中后 Delete button 出现）
  const lastField = page.locator('[data-testid="canvas-field"]').last();
  await lastField.click();
  // CanvasItem 选中后显示 DeleteOutlined，有 role=button + aria-label="删除 XXX"
  await page.getByRole('button', { name: /删除/ }).click();
  await expect(page.locator('[data-testid="canvas-field"]')).toHaveCount(1);
});

test('表单设置弹窗 + 下载 JSON', async ({ page }) => {
  await page.getByRole('button', { name: '加载示例' }).click();
  // 等 Canvas 有东西
  await page.locator('[data-testid="canvas-field"]').first().waitFor({ state: 'visible' });
  // 打开表单设置弹窗（icon 按钮 + tooltip）
  await page.getByTitle('表单名称 / 说明').click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await dialog.getByLabel('表单名称').fill('活动报名');
  await dialog.getByLabel('表单说明').fill('请填写报名资料。');
  await dialog.getByRole('button', { name: /保\s*存/ }).click();
  // 打开"更多"下拉菜单
  await page.getByTitle('更多操作').click();
  const downloadReady = page.waitForEvent('download', { timeout: 15000 });
  await page.getByRole('menuitem', { name: '下载 JSON' }).click();
  const download = await downloadReady;
  const filePath = await download.path();
  const content = JSON.parse(await readFile(filePath, 'utf8'));
  expect(content.title).toBe('活动报名');
  expect(content.description).toBe('请填写报名资料。');
});
