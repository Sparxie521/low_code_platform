import { useRef, useState } from 'react';
import { Alert, Button, Form, Input, Modal, Select, Typography, message } from 'antd';
import { loadDraftMeta, store } from '@lowcode/form-designer/store';
import type { MaterialNode } from '@lowcode/form-designer/types/designer';
import { createClientMutationId } from '@lowcode/form-designer/utils/clientMutationId';
import { ApiClientError, requestJSON } from '../api/errors';
import type { PlatformFlow, PlatformUser } from '../api/platform';

interface Props {
  actor: string;
  users: PlatformUser[];
  onPublished: (flow: PlatformFlow) => void;
}

export function CanvasApplication({ actor, users, onPublished }: Props) {
  const [fields, setFields] = useState<MaterialNode[]>([]);
  const [name, setName] = useState('');
  const [reviewers, setReviewers] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const attempt = useRef<{ key: string; create: string; publish: string }>();

  function open() {
    const canvas = store.getState().designer;
    if (canvas.dslError) return void message.warning('请先修正表单设计器中的源码错误');
    if (!canvas.fields.length) return void message.warning('请先在表单设计器中添加字段');
    setFields(canvas.fields);
    setName((loadDraftMeta()?.name || '自定义表单') + '（自建）');
    setReviewers([]);
    setError('');
  }

  async function publish() {
    if (busy || !name.trim() || !reviewers.length) return;
    setBusy(true);
    setError('');
    try {
      const title = name.trim();
      const key = JSON.stringify([actor, title, reviewers, fields]);
      if (attempt.current?.key !== key) {
        attempt.current = {
          key,
          create: createClientMutationId(),
          publish: createClientMutationId(),
        };
      }
      const ids = attempt.current;
      const assignees = reviewers.map((value) => ({ source: 'user', value }));
      const approval =
        reviewers.length === 1
          ? { type: 'userTask', name: '审批', assignee: assignees[0] }
          : {
              type: 'countersign',
              name: '会签',
              countersign: {
                assignees,
                policy: { mode: 'all', rejectPolicy: 'oneVoteVeto' },
              },
            };
      const flowDsl = {
        id: 'canvas-' + ids.create,
        name: title,
        version: 1,
        nodes: [
          { id: 'start', type: 'start', name: '开始' },
          { id: 'approval', ...approval, assignees: reviewers },
          { id: 'end', type: 'end', name: '结束' },
        ],
        edges: [
          { from: 'start', to: 'approval' },
          { from: 'approval', to: 'end' },
        ],
      };
      const headers = { 'x-user-id': actor };
      const draft = await requestJSON<{ formId: number; flowId: number }>(
        '/platform-api/api/flows/application-draft',
        {
          method: 'POST',
          headers,
          body: {
            name: title,
            formDsl: { name: title, fields },
            flowDsl,
            clientMutationId: ids.create,
          },
        },
      );
      await requestJSON('/platform-api/api/publish', {
        method: 'POST',
        headers,
        body: { formId: draft.formId, flowId: draft.flowId, clientMutationId: ids.publish },
      });
      onPublished({
        id: draft.flowId,
        name: title,
        formRef: draft.formId,
        status: 'published',
        createdBy: actor,
        dslJson: flowDsl,
      });
      setFields([]);
      attempt.current = undefined;
      message.success('已发布并选中新应用，填写下方表单即可发起申请');
    } catch (cause) {
      setError(cause instanceof ApiClientError ? cause.toDisplay() : String(cause));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Button type="primary" size="small" onClick={open}>
        用当前表单
      </Button>
      <Modal
        title="用当前表单创建应用"
        open={fields.length > 0}
        onCancel={() => {
          if (!busy) setFields([]);
        }}
        onOk={() => void publish()}
        okText="创建并发布"
        cancelText="取消"
        confirmLoading={busy}
        okButtonProps={{ disabled: !name.trim() || !reviewers.length }}
      >
        <Typography.Paragraph>
          复制当前画布创建独立应用，原表单和流程保持不变。发布后再填写申请。
        </Typography.Paragraph>
        <Typography.Paragraph type="secondary" ellipsis={{ rows: 2 }}>
          {fields.map((field) => field.label).join('、')}
        </Typography.Paragraph>
        <Form layout="vertical" disabled={busy}>
          <Form.Item label="应用名称" required>
            <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} />
          </Form.Item>
          <Form.Item label="审批人" required extra="选一人进行审批，选多人则需全部同意才通过。">
            <Select
              mode="multiple"
              placeholder="选择审批人"
              value={reviewers}
              optionFilterProp="label"
              onChange={setReviewers}
              options={users
                .filter((u) => !u.status || u.status === 'ACTIVE')
                .map((u) => ({
                  value: u.username,
                  label: (u.realName || u.username) + '（' + u.username + '）',
                }))}
            />
          </Form.Item>
        </Form>
        {error && <Alert type="error" message={error} showIcon />}
      </Modal>
    </>
  );
}
