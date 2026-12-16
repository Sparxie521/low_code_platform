import { expect, test, type Page } from '@playwright/test';

/** 模板库（FT-06）：内置模板、复制改名、持久化、复用、新手引导 */

function templateCard(page: Page, name: string) {
  return page.locator('.template-card').filter({ hasText: name }).first();
}

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => localStorage.removeItem('lowcode_templates_v1'));
  await page.reload();
  await page.getByRole('tab', { name: '模板' }).click();
});

test('模板库展示三个内置模板', async ({ page }) => {
  await expect(page.getByText('请假申请').first()).toBeVisible();
  await expect(page.getByText('费用报销').first()).toBeVisible();
  await expect(page.getByText('设备借用').first()).toBeVisible();
  await expect(page.getByText('内置').first()).toBeVisible();
});

test('使用请假模板后画布出现对应字段', async ({ page }) => {
  await templateCard(page, '请假申请')
    .getByRole('button', { name: /使\s*用/ })
    .click();

  // 自动切回设计器
  await expect(page.getByRole('tab', { name: '设计器' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('.field-row').filter({ hasText: '请假类型' })).toHaveCount(1);
  await expect(page.locator('.field-row').filter({ hasText: '请假天数' })).toHaveCount(1);
});

test('复制为自定义 → 改名改说明 → 刷新后还在 → 删除', async ({ page }) => {
  await templateCard(page, '费用报销').getByRole('button', { name: '复制为自定义' }).click();

  const modal = page.locator('.ant-modal-content');
  await expect(modal).toBeVisible();
  const nameInput = modal.locator('input').first();
  await nameInput.fill('报销（研发部）');
  await modal.locator('textarea').fill('研发部专用报销单');
  await modal.getByRole('button', { name: /保\s*存/ }).click();
  await expect(modal).toBeHidden();

  const custom = templateCard(page, '报销（研发部）');
  await expect(custom).toBeVisible();
  await expect(custom.getByText('自定义', { exact: true })).toBeVisible();

  // 再次改名
  await custom.getByRole('button', { name: /改\s*名/ }).click();
  const modal2 = page.locator('.ant-modal-content');
  await modal2.locator('input').first().fill('报销（研发部）v2');
  await modal2.getByRole('button', { name: /保\s*存/ }).click();
  await expect(templateCard(page, '报销（研发部）v2')).toBeVisible();

  // 刷新后自定义模板还在（localStorage）
  await page.reload();
  await page.getByRole('tab', { name: '模板' }).click();
  await expect(templateCard(page, '报销（研发部）v2')).toBeVisible();

  // 删除
  await templateCard(page, '报销（研发部）v2')
    .getByRole('button', { name: /删\s*除/ })
    .click();
  await expect(page.getByText('报销（研发部）v2')).toHaveCount(0);
});

test('把当前画布存为模板', async ({ page }) => {
  await page.getByRole('tab', { name: '设计器' }).click();
  await page.getByRole('button', { name: '加载示例' }).click();
  await page.getByRole('tab', { name: '模板' }).click();

  await page.getByRole('button', { name: '把当前画布存为模板' }).click();
  const modal = page.locator('.ant-modal-content');
  await modal.locator('input').first().fill('我的设备借用模板');
  await modal.getByRole('button', { name: /保\s*存/ }).click();

  await expect(templateCard(page, '我的设备借用模板')).toBeVisible();
});

test('新手引导弹窗可以打开', async ({ page }) => {
  await page.getByRole('button', { name: /帮\s*助/ }).click();
  await expect(page.locator('.ant-modal-content')).toContainText('新手引导');
  await expect(page.locator('.ant-modal-content')).toContainText('选模板');
});
