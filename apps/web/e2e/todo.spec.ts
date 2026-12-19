import { expect, test } from '@playwright/test';

/** 待办中心骨架：会签角标、审批详情只读、时间轴 */

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await page.getByRole('tab', { name: '待办事项' }).click();
});

test('待办列表显示会签进度角标', async ({ page }) => {
  await expect(page.getByText('我的待办')).toBeVisible();
  // 初始数据里有一条会签 2/3 已同意
  await expect(page.getByText(/会签\s*2\/3\s*已同意/)).toBeVisible();
});

test('点开会签任务，详情里表单只读、有流转时间轴和审批按钮', async ({ page }) => {
  // 列表项里包含「示波器」的那条是会签任务（默认 activeId）
  const todoItem = page.locator('.ant-list-item').filter({ hasText: '示波器' });
  if (await todoItem.isVisible()) {
    await todoItem.click();
  }

  await expect(page.getByText('申请内容（只读）')).toBeVisible();
  await expect(page.getByText('审批流转')).toBeVisible();

  // 只读表单 Card 里不应该有「提交」按钮
  const contentCard = page.locator('.ant-card').filter({ hasText: '申请内容（只读）' });
  await expect(contentCard.getByRole('button', { name: /提\s*交/ })).toHaveCount(0);

  // 审批操作区有同意 / 驳回按钮
  await expect(page.getByRole('button', { name: /同\s*意/ })).toBeVisible();
  await expect(page.getByRole('button', { name: /驳\s*回/ })).toBeVisible();
});
