import { expect, test, type Page } from '@playwright/test';

/** 按 Form.Item 的 label 找字段控件（Playwright 会把 label 关联的 input 识别为 accessible name） */
function field(page: Page, label: string) {
  return page.getByRole('dialog').filter({ hasText: '表单预览' }).locator('.ant-form-item').filter({ hasText: label });
}

/** 预览：在 Modal 里验证 computed（总价=单价×数量）和联动规则（借用天数>7 → 延期理由必填） */
test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await page.getByRole('tab', { name: '表单设计器' }).click();
  const clear = page.getByRole('button', { name: '清空画布' });
  if (await clear.isVisible()) await clear.click();
  await page.getByRole('button', { name: '加载示例' }).click();
  // 点击 Toolbar 的「预览」按钮打开 Modal
  await page.getByRole('button', { name: '预览' }).click();
  // 确认 Modal 打开
  await expect(page.getByRole('dialog').filter({ hasText: '表单预览' })).toBeVisible();
});

test('单价和数量变化时总价 computed 自动更新', async ({ page }) => {
  // 单价 = 100
  const priceInput = field(page, '单价(元)').locator('input');
  await priceInput.fill('100');
  await priceInput.blur();

  // 数量 = 3
  const qtyInput = field(page, '数量').locator('input');
  await qtyInput.fill('3');
  await qtyInput.blur();

  // 总价 computed div 应显示 300
  const totalItem = field(page, '总价(元)');
  await expect(totalItem).toContainText('300');
});

test('借用天数 > 7 时延期理由显示且必填，空着提交被拦住', async ({ page }) => {
  // 先让设备名称合法（必填项）
  await field(page, '设备名称').locator('input').fill('投影仪');

  // 借用天数填 10（>7）
  const daysInput = field(page, '借用天数').locator('input');
  await daysInput.fill('10');
  await daysInput.blur();

  // 延期理由应该显示了（show 规则）
  const delayItem = field(page, '延期理由');
  await expect(delayItem).toBeVisible();
  // 且有必填标记
  await expect(delayItem.locator('.ant-form-item-required')).toBeVisible();

  // 点「验证 & 提交」，应该被拦住
  await page.getByRole('dialog').filter({ hasText: '表单预览' }).getByRole('button', { name: /验证/ }).click();
  await expect(page.locator('.ant-form-item-explain-error').filter({ hasText: '请输入延期理由' })).toBeVisible();
});

test('借用天数 = 3 时延期理由隐藏（不必填），能正常验证通过', async ({ page }) => {
  // 先填设备名称（必填）
  await field(page, '设备名称').locator('input').fill('投影仪');
  // 申请人（必填）
  await field(page, '申请人').locator('.ant-select').click();
  await page.getByRole('option', { name: '尉贺' }).click();

  // 借用天数 = 3（≤7）
  const daysInput = field(page, '借用天数').locator('input');
  await daysInput.fill('3');
  await daysInput.blur();

  // 延期理由应该隐藏了（show 规则不匹配 → 被隐藏）
  await expect(field(page, '延期理由')).toHaveCount(0);

  // 点「验证 & 提交」—— 应该通过（只剩设备类型必填，但我们也选了）
  // 注意：示例里设备类型也是必填
  await field(page, '设备类型').locator('.ant-select').click();
  await page.getByRole('option', { name: '投影仪' }).click();

  await page.getByRole('dialog').filter({ hasText: '表单预览' }).getByRole('button', { name: /验证/ }).click();
  await expect(page.getByText('校验通过')).toBeVisible();
});
