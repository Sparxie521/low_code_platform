import { expect, test } from '@playwright/test';

/** 待办中心骨架：会签角标、审批详情只读、时间轴 */

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await page.getByRole('tab', { name: '待办' }).click();
});

test('待办列表显示会签进度角标', async ({ page }) => {
  await expect(page.getByText('会签 2/3 已同意')).toBeVisible();
  await expect(page.getByText('我的待办')).toBeVisible();
});

test('点开会签任务，详情里表单只读、有流转时间轴和审批按钮', async ({ page }) => {
  await page.locator('.ant-list-item').filter({ hasText: '示波器' }).click();

  await expect(page.getByText('申请内容（只读）')).toBeVisible();
  await expect(page.getByText('审批流转')).toBeVisible();
  await expect(page.getByText('2 / 3 已同意').first()).toBeVisible();

  // 只读表单：没有提交按钮，设备名称输入框是 disabled
  const contentCard = page.locator('.ant-card').filter({ hasText: '申请内容（只读）' });
  await expect(contentCard.getByRole('button', { name: /提\s*交/ })).toHaveCount(0);
  await expect(contentCard.locator('input').first()).toBeDisabled();

  // 审批操作区
  await expect(page.getByRole('button', { name: /同\s*意/ })).toBeVisible();
  await expect(page.getByRole('button', { name: /驳\s*回/ })).toBeVisible();
});
