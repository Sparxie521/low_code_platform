import { expect, test, type Page } from '@playwright/test';

/** 按 Form.Item 的 label 找字段控件（物料组件没透传 id，所以不能用 #name / getByLabel） */
function field(page: Page, label: string) {
  return page.locator('.ant-form-item').filter({ has: page.getByText(label, { exact: true }) });
}

/**
 * 预览：第 4 周的两个核心能力 + 提交链路。
 * 设备借用示例的规则：借用天数 > 7 时，延期理由必填；
 * 借用天数由借用时间算出来；总价 = 单价 × 数量。
 */
test.beforeEach(async ({ page }) => {
  await page.goto('/');
  const clear = page.getByRole('button', { name: '清空画布' });
  if (await clear.isEnabled()) await clear.click();
  await page.getByRole('button', { name: '加载示例' }).click();
  await page.getByRole('tab', { name: '预览' }).click();
});

test('选完借用时间，借用天数自动算出来（含首尾）', async ({ page }) => {
  const dates = field(page, '借用时间').locator('input[type="date"]');
  await dates.nth(0).fill('2026-11-01');
  await dates.nth(1).fill('2026-11-11');

  await expect(field(page, '借用天数').locator('input')).toHaveValue('11');
});

test('借用天数 > 7 时延期理由变必填，空着提交被拦住', async ({ page }) => {
  await field(page, '设备名称').locator('input').fill('投影仪');
  const dates = field(page, '借用时间').locator('input[type="date"]');
  await dates.nth(0).fill('2026-11-01');
  await dates.nth(1).fill('2026-11-11');

  await expect(field(page, '延期理由').locator('.ant-form-item-required')).toBeVisible();

  await page.getByRole('button', { name: /提\s*交/ }).click();
  await expect(
    page.locator('.ant-form-item-explain-error').filter({ hasText: '请填写延期理由' }),
  ).toBeVisible();
});

test('3 天时理由不必填；填完后提交能拿到校验结果和 JSON', async ({ page }) => {
  await field(page, '设备名称').locator('input').fill('投影仪');
  const dates = field(page, '借用时间').locator('input[type="date"]');
  await dates.nth(0).fill('2026-11-01');
  await dates.nth(1).fill('2026-11-03');

  await expect(field(page, '借用天数').locator('input')).toHaveValue('3');
  await expect(field(page, '延期理由').locator('.ant-form-item-required')).toHaveCount(0);

  // 计算字段：100 × 3 = 300
  const price = field(page, '单价(元)').locator('input');
  const qty = field(page, '数量').locator('input');
  await price.fill('100');
  await price.blur();
  await qty.fill('3');
  await qty.blur();
  await expect(field(page, '总价(元)').locator('input')).toHaveValue('300');

  await page.getByRole('button', { name: /提\s*交/ }).click();
  await expect(page.getByText('校验通过')).toBeVisible();
  await expect(page.locator('.json-block')).toContainText('"total": 300');
});
