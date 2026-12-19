import { expect, test, type Page } from '@playwright/test';

/** 按 Form.Item 的 label 找字段控件（在预览 Modal 内） */
function field(page: Page, label: string) {
  const dialog = page.getByRole('dialog').filter({ hasText: '表单预览' });
  return dialog.locator('.ant-form-item').filter({ hasText: label });
}

/** 预览：验证 computed（总价=单价×数量）和联动规则（借用天数>7 → 延期理由必填） */
test.beforeEach(async ({ page }) => {
  // 处理 Toolbar 清空/加载示例的 confirm dialog
  page.on('dialog', (dialog) => dialog.accept());
  await page.goto('/');
  await page.getByRole('tab', { name: '表单设计器' }).click();
  await page.getByRole('button', { name: '加载示例' }).waitFor({ state: 'visible' });
  // 清空再加载，避免残留旧数据
  const clearBtn = page.getByRole('button', { name: '清空画布' });
  if (await clearBtn.isVisible()) await clearBtn.click();
  await page.getByRole('button', { name: '加载示例' }).click();
  // 等 Canvas 渲染完
  await page.locator('[data-testid="canvas-field"]').first().waitFor({ state: 'visible' });
  // 点「预览」按钮打开 Modal
  await page.getByRole('button', { name: '预览' }).click();
  // 确认 Modal 打开
  await page.getByRole('dialog').filter({ hasText: '表单预览' }).waitFor({ state: 'visible' });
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

test('借用天数 > 7 时延期理由显示且必填', async ({ page }) => {
  // 先让设备名称合法（必填项）
  await field(page, '设备名称').locator('input').fill('投影仪');
  // 借用天数填 10（>7）
  const daysInput = field(page, '借用天数').locator('input');
  await daysInput.fill('10');
  await daysInput.blur();
  // 延期理由应该显示了（show 规则匹配 → 显示）
  const delayItem = field(page, '延期理由');
  await expect(delayItem).toBeVisible();
  // 且有必填标记（Form.Item 会显示红色星号）
  await expect(delayItem.locator('.ant-form-item-required')).toBeVisible();
  // 点「验证 & 提交」，应该被必填校验拦住
  await page.getByRole('dialog').filter({ hasText: '表单预览' })
    .getByRole('button', { name: /验证/ })
    .click();
  await expect(page.locator('.ant-form-item-explain-error').filter({ hasText: '请输入延期理由' })).toBeVisible();
});

test('借用天数 = 3 时延期理由隐藏，验证通过', async ({ page }) => {
  // 先填必填项：设备名称
  await field(page, '设备名称').locator('input').fill('投影仪');
  // 选申请人（必填）——click select → wait for option → 选 "尉贺"
  const applicantSelect = field(page, '申请人').locator('.ant-select');
  await applicantSelect.click();
  const optYuHe = page.getByRole('option', { name: '尉贺' });
  await optYuHe.waitFor({ state: 'visible', timeout: 8000 });
  await optYuHe.click();
  // 选设备类型（必填）——click select → wait for option → 选 "投影仪"
  const deviceTypeSelect = field(page, '设备类型').locator('.ant-select');
  await deviceTypeSelect.click();
  const optProjector = page.getByRole('option', { name: '投影仪' });
  await optProjector.waitFor({ state: 'visible', timeout: 8000 });
  await optProjector.click();
  // 借用天数 = 3（≤7）——show 规则不匹配，延期理由应该隐藏
  const daysInput = field(page, '借用天数').locator('input');
  await daysInput.fill('3');
  await daysInput.blur();
  // 验证提交通过
  await page.getByRole('dialog').filter({ hasText: '表单预览' })
    .getByRole('button', { name: /验证/ })
    .click();
  await expect(page.getByText('校验通过')).toBeVisible();
});
