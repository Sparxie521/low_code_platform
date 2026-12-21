import { test, expect } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { generateSampleDsl } from '../../form-designer/src/utils/dsl';

test.skip(!process.env.INTEGRATION_E2E, '需要独立的 MySQL 测试库');
for (const priceField of ['value', 'totalPrice']) {
  test('分组内栅格的总价可用于发布、计算和条件会签 ' + priceField, async ({ page, request }) => {
    const formDsl = JSON.parse(generateSampleDsl(), (key, value) =>
      key === 'name' && value === 'value' ? priceField : value,
    );
    const name = '设备总价测试-' + randomUUID().slice(0, 8);
    const reviewers = ['u-1001', 'u-2001'];
    const flowDsl = {
      id: 'template-app-' + randomUUID(),
      version: 1,
      name,
      nodes: [
        { id: 'start', type: 'start', name: '开始' },
        { id: 'branch', type: 'exclusiveGateway', name: '业务条件', gatewayType: 'exclusive' },
        {
          id: 'approval',
          type: 'countersign',
          name: '设备借用会签',
          assignees: reviewers,
          countersign: {
            assignees: reviewers.map((value) => ({ source: 'user', value })),
            policy: { mode: 'all', rejectPolicy: 'oneVoteVeto' },
          },
        },
        { id: 'end', type: 'end', name: '结束' },
      ],
      edges: [
        { from: 'start', to: 'branch' },
        { from: 'branch', to: 'approval', condition: priceField + ' > 50000' },
        { from: 'branch', to: 'end', default: true },
        { from: 'approval', to: 'end' },
      ],
    };
    const draft = await request.post('/platform-api/api/flows/application-draft', {
      headers: { 'x-user-id': 'u-1002' },
      data: { name, formDsl, flowDsl, clientMutationId: randomUUID() },
    });
    expect(draft.ok()).toBeTruthy();
    const app = await draft.json();
    await page.addInitScript(
      ({ app, formDsl }) => {
        localStorage.setItem('workspace_current_user', 'u-1002');
        localStorage.setItem('form_designer_username', 'u-1002');
        localStorage.setItem('lowcode_active_template_application', JSON.stringify(app));
        localStorage.setItem(
          'form_designer_draft_v1',
          JSON.stringify({
            ...formDsl,
            formId: app.formId,
            revision: app.formRevision,
            name: app.name,
          }),
        );
      },
      { app, formDsl },
    );
    await page.goto('/');
    await page.getByRole('tab', { name: '流程设计器' }).click();
    const frame = page.frameLocator('iframe[title="流程设计器"]');
    await expect(frame.getByRole('button', { name: '设计器表单' })).toBeVisible();
    await expect(frame.locator('.react-flow__node')).toHaveCount(4);
    await frame.getByRole('button', { name: '发布', exact: true }).click();
    const confirm = frame.getByRole('button', { name: '确认发布' });
    await expect(confirm).toBeEnabled();
    const posted = page.waitForResponse((r) => r.url().endsWith('/api/publish'));
    await confirm.click();
    const receipt = await posted;
    expect(receipt.status()).toBe(201);
    expect((await receipt.json()).flowId).toBe(app.flowId);
    await page.getByRole('tab', { name: '申请与审批' }).click();
    await page.getByRole('tab', { name: '发起申请' }).click();
    const card = page.locator('.ant-card').filter({ hasText: '填表发起' }).last();
    await expect(card).toContainText(name);
    const item = (text: string) => card.locator('.ant-form-item').filter({ hasText: text });
    await item('设备名称').locator('input').fill('投影仪');
    for (const [label, option] of [
      ['设备类型', '投影仪'],
      ['申请人', '成员甲'],
    ] as const) {
      await item(label).locator('.ant-select').click();
      await page.locator('.ant-select-item-option:visible').filter({ hasText: option }).click();
    }
    await item('单价').getByRole('spinbutton').fill('30000');
    await item('数量').getByRole('spinbutton').fill('2');
    await expect(item('设备总价值').locator('input')).toHaveValue('60000');
    const started = page.waitForResponse((r) => r.url().endsWith('/api/instances'));
    await card.getByRole('button', { name: '发起申请' }).click();
    const result = await started;
    expect(result.status()).toBe(201);
    const instance = await result.json();
    expect(instance.formSnapshot[priceField]).toBe(60000);
    const detail = await request.get('/platform-api/api/instances/' + instance.id);
    expect((await detail.json()).tasks.map((t: { assignee: string }) => t.assignee).sort()).toEqual(
      reviewers,
    );
  });
}
