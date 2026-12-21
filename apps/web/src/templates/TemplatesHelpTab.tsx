import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { App, Button, Card, Modal, Space, Typography } from 'antd';
import { saveDraftFull, store as formDesignerStore } from '@lowcode/form-designer/store';
import { openDraft } from '@lowcode/form-designer/store/designerSlice';
import type { MaterialNode } from '@lowcode/form-designer/types/designer';
import { getFormActor } from '@lowcode/form-designer/utils/collab';
import { createClientMutationId } from '@lowcode/form-designer/utils/clientMutationId';

import { requestJSON } from '../api/errors';
import type { PlatformFlow, PlatformForm } from '../api/platform';
import type { FormTemplate } from '../model/templates';
import { TemplatesPage } from './TemplatesPage';
import { materialNodesToSchema, schemaToMaterialNodes } from './templateMapping';
import { createTemplateFlow } from './templateFlow';

const { Paragraph, Text } = Typography;

const platformApi = (import.meta.env.VITE_API_BASE_URL ?? '/platform-api') + '/api';

export interface TemplateApplication {
  formId: number;
  flowId: number;
}

export function TemplatesHelpTab({
  onTemplateUsed,
}: {
  onTemplateUsed: (application: TemplateApplication) => void;
}) {
  const { message } = App.useApp();
  const [applications, setApplications] = useState<PlatformFlow[]>([]);
  const pending = useRef(
    new Map<
      string,
      {
        name: string;
        formDsl: { fields: MaterialNode[]; name: string; description: string };
        flowDsl: ReturnType<typeof createTemplateFlow>;
        clientMutationId: string;
      }
    >(),
  );
  const nodes = useSyncExternalStore(
    formDesignerStore.subscribe,
    () => formDesignerStore.getState().designer.fields,
    () => [] as MaterialNode[],
  );
  const currentSchema = useMemo(() => materialNodesToSchema(nodes), [nodes]);

  async function refresh() {
    const flows = await requestJSON<PlatformFlow[]>(`${platformApi}/flows`);
    setApplications(
      flows.filter(
        (flow) => flow.createdBy === getFormActor() && flow.dslJson.id?.startsWith('template-app-'),
      ),
    );
  }

  useEffect(() => {
    void refresh().catch(() => undefined);
  }, []);

  const open = async (
    application: TemplateApplication,
    fields: MaterialNode[],
    revision: number,
    name: string,
    description: string,
  ) => {
    await saveDraftFull(fields, true, { formId: application.formId, revision, name, description });
    formDesignerStore.dispatch(openDraft({ fields, formId: application.formId, revision }));
    onTemplateUsed(application);
  };

  const handleUse = async (template: FormTemplate) => {
    const actor = getFormActor();
    const key = JSON.stringify([actor, template]);
    let input = pending.current.get(key);
    if (!input) {
      const clientMutationId = createClientMutationId();
      input = {
        name: template.name,
        formDsl: {
          name: template.name,
          description: template.description,
          fields: schemaToMaterialNodes(template.schema),
        },
        flowDsl: createTemplateFlow(template, `template-app-${clientMutationId}`, template.name),
        clientMutationId,
      };
      pending.current.set(key, input);
    }
    const application = await requestJSON<TemplateApplication & { formRevision: number }>(
      `${platformApi}/flows/application-draft`,
      { method: 'POST', headers: { 'x-user-id': actor }, body: input },
    );
    await open(
      application,
      input.formDsl.fields,
      application.formRevision,
      input.name,
      template.description,
    );
    pending.current.delete(key);
    void refresh().catch(() => undefined);
  };

  const reopen = async (flow: PlatformFlow) => {
    try {
      const form = await requestJSON<PlatformForm>(`${platformApi}/forms/${flow.formRef}`);
      await open(
        { formId: form.id, flowId: flow.id },
        (form.dslJson.fields ?? []) as MaterialNode[],
        form.revision ?? 1,
        form.name,
        form.dslJson.description ?? '',
      );
    } catch (error) {
      message.error(error instanceof Error ? error.message : '打开应用失败');
    }
  };

  return (
    <div style={{ height: '100%', overflow: 'auto', padding: '12px 16px' }}>
      <TemplatesPage currentSchema={currentSchema} onUse={handleUse} />
      {applications.length > 0 && (
        <Card title="从模板创建的应用" size="small" style={{ marginTop: 16 }}>
          <Space wrap>
            {applications.map((flow) => (
              <Button key={flow.id} onClick={() => void reopen(flow)}>
                {flow.name} #{flow.id}
              </Button>
            ))}
          </Space>
        </Card>
      )}
    </div>
  );
}

const GUIDE_STEPS: { title: string; body: string }[] = [
  {
    title: '1. 选模板（可选）',
    body: '打开「模板与帮助」，选请假、费用报销或设备借用，点击「使用」创建一份独立的表单和流程草稿。也可以复制模板，修改名称和说明后再创建应用。',
  },
  {
    title: '2. 在「表单设计器」里调整',
    body: '左侧拖组件进画布，选中字段后在右侧改标题、必填、选项、计算表达式与联动规则；Ctrl+Z / Ctrl+Y 撤销重做；工具栏「源码」可直接改 DSL，「预览」验证显隐与校验。',
  },
  {
    title: '3. 配流程并发布',
    body: '打开「流程设计器」页签：用画布上的字段配置审批节点、排他网关条件（如 days > 7）与会签；保存并通过「发布」生成发布快照（填报与导出都用发布快照，不用草稿）。',
  },
  {
    title: '4. 申请与审批',
    body: '「申请与审批」页签：选身份「同部门同事（u-4001）」→「发起申请」选流程并填表；再切回审批人（u-1001）在「待办」里同意 / 驳回 / 弃权 / 转交；「已办」可回看意见，「待办事项」页签只看真实 MySQL 待办。',
  },
  {
    title: '5. 系统管理（管理员）',
    body: '「系统管理」页签（管理员身份 admin）：维护用户（新增 / 编辑 / 停用 / 删除）、部门，以及代理授权（委托人 → 代理人、生效时间，可撤销）。',
  },
];

/** 顶栏「帮助」按钮 & 首次访问横幅共用的新手引导弹窗 */
export function HelpGuideModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Modal
      open={open}
      title="新手引导 · 使用手册 V1.2"
      footer={null}
      width={680}
      onCancel={onClose}
    >
      <Space direction="vertical" size={10} style={{ width: '100%' }}>
        <Card size="small" style={{ background: '#f6f8ff' }} data-testid="manual-meta">
          <Space direction="vertical" size={4} style={{ width: '100%' }}>
            <Text strong>
              手册版本：V1.2（与平台当前版本一致） · 平台版本：v1.2.0 · 更新日期：2026-12-20
            </Text>
            <Text strong>本次更新说明</Text>
            <ul style={{ margin: '0 0 0 18px', padding: 0 }}>
              <li>
                新增「模板与帮助」「系统管理」页签：三套内置模板与自定义模板、五步新手引导，以及用户
                / 部门 / 代理授权维护。
              </li>
              <li>
                按 V1.2 复测稿修复
                R01–R26：身份与编辑锁校验、隐藏字段脱敏、发布可达性、导出联动规则与
                tsconfig、发布快照填报、六自然月归档、100 步撤销与发布清栈、自动保存 14
                秒、持久化告警等。
              </li>
            </ul>
          </Space>
        </Card>
        {GUIDE_STEPS.map((step) => (
          <div key={step.title}>
            <Text strong>{step.title}</Text>
            <Paragraph type="secondary" style={{ margin: 0 }}>
              {step.body}
            </Paragraph>
          </div>
        ))}
        <Card size="small" style={{ background: '#fafafa' }}>
          <Text type="secondary">
            建议：新同学照这份引导，从「请假申请」模板搭出「请假 + 天数分支」或「费用报销 +
            金额分支」，一般 20–30 分钟能完成一次完整发起 → 审批 → 已办流程。
          </Text>
        </Card>
      </Space>
    </Modal>
  );
}
