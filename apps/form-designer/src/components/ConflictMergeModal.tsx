import React, { useEffect, useMemo, useState } from 'react';
import { Alert, Button, Input, Modal, Space, Tag, Typography } from 'antd';

import type { MaterialNode } from '../types/designer';

/** 服务器当前版本快照（冲突比较用） */
export interface ConflictServerSnapshot {
  id: number;
  revision: number;
  name: string;
  updatedAt?: string;
  fields: MaterialNode[];
}

interface Props {
  open: boolean;
  localFields: MaterialNode[];
  localRevision: number | null;
  server: ConflictServerSnapshot | null;
  onClose: () => void;
  onAdoptServer: () => Promise<void> | void;
  onSaveMerged: (fields: MaterialNode[], baseRevision: number) => Promise<boolean>;
  onSaveCopy: (fields: MaterialNode[]) => Promise<boolean>;
}

/**
 * RT-02：版本冲突「比较合并」弹窗。
 * 自动同步/保存遇到 409 时打开，展示服务器版本与本地版本的差异，
 * 由用户显式选择：采用服务器版本 / 保留本地并另存副本 / 编辑合并结果后保存。
 * 任何路径都不会在未确认的情况下覆盖服务器内容。
 */
export const ConflictMergeModal: React.FC<Props> = ({
  open,
  localFields,
  localRevision,
  server,
  onClose,
  onAdoptServer,
  onSaveMerged,
  onSaveCopy,
}) => {
  const [mergedText, setMergedText] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState<null | 'adopt' | 'copy' | 'merge'>(null);

  useEffect(() => {
    if (open) {
      setMergedText(JSON.stringify(localFields, null, 2));
      setError('');
      setBusy(null);
    }
    // 仅在打开/服务器版本变化时重置；不依赖 localFields 避免输入时被覆盖
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, server?.revision]);

  const serverFields = useMemo(() => server?.fields ?? [], [server]);

  const diff = useMemo(() => {
    const localMap = new Map(localFields.map((f) => [f.name, f]));
    const serverMap = new Map(serverFields.map((f) => [f.name, f]));
    const onlyServer = serverFields.filter((f) => !localMap.has(f.name));
    const onlyLocal = localFields.filter((f) => !serverMap.has(f.name));
    const changed = localFields.filter(
      (f) => serverMap.has(f.name) && JSON.stringify(f) !== JSON.stringify(serverMap.get(f.name)),
    );
    return { onlyServer, onlyLocal, changed };
  }, [localFields, serverFields]);

  if (!server) return null;

  const labelOf = (f: MaterialNode) => `${f.label || f.name}（${f.name}）`;
  const listText = (items: MaterialNode[]) =>
    items.length > 0 ? items.map(labelOf).join('、') : '无';

  const handleSaveMerged = async () => {
    let parsed: unknown;
    try {
      parsed = JSON.parse(mergedText);
    } catch {
      setError('合并结果不是合法 JSON，请检查括号、引号与逗号后重试。');
      return;
    }
    if (!Array.isArray(parsed)) {
      setError('合并结果必须是字段（fields）数组，例如 [{"id":"f1","type":"input",...}]。');
      return;
    }
    setError('');
    setBusy('merge');
    try {
      await onSaveMerged(parsed as MaterialNode[], server.revision);
    } finally {
      setBusy(null);
    }
  };

  return (
    <Modal
      open={open}
      title="版本冲突 · 比较合并"
      width={960}
      onCancel={() => {
        if (!busy) onClose();
      }}
      maskClosable={false}
      destroyOnHidden
      footer={null}
    >
      <Alert
        type="warning"
        showIcon
        message={`本地版本已过期：本地基于 v${localRevision ?? '?'}，服务器当前为 v${server.revision}`}
        description="检测到服务器版本已更新。系统不会自动覆盖服务器内容，请比较下面的差异后选择处理方式：采用服务器版本、保留本地并另存为副本，或编辑「合并结果」后保存。"
      />

      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', margin: '12px 0' }}>
        <Tag color="red">仅服务器有：{listText(diff.onlyServer)}</Tag>
        <Tag color="blue">仅本地有：{listText(diff.onlyLocal)}</Tag>
        <Tag color="orange">两边不同：{listText(diff.changed)}</Tag>
        <Tag>
          本地 {localFields.length} 个字段 / 服务器 {serverFields.length} 个字段
        </Tag>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
        <div>
          <Typography.Text strong>服务器版本 v{server.revision}（只读）</Typography.Text>
          <Input.TextArea
            readOnly
            value={JSON.stringify(serverFields, null, 2)}
            autoSize={{ minRows: 10, maxRows: 16 }}
            style={{ marginTop: 4, fontFamily: 'Consolas, monospace', fontSize: 12 }}
          />
        </div>
        <div>
          <Typography.Text strong>合并结果（可编辑，默认本地版本）</Typography.Text>
          <Input.TextArea
            value={mergedText}
            onChange={(e) => {
              setMergedText(e.target.value);
              if (error) setError('');
            }}
            autoSize={{ minRows: 10, maxRows: 16 }}
            style={{ marginTop: 4, fontFamily: 'Consolas, monospace', fontSize: 12 }}
            data-testid="conflict-merged-textarea"
          />
        </div>
      </div>
      <div
        style={{ marginTop: 6, minHeight: 22, color: '#cf1322', fontSize: 12 }}
        data-testid="conflict-error"
      >
        {error}
      </div>

      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: 8,
          flexWrap: 'wrap',
          marginTop: 8,
        }}
      >
        <Button
          onClick={() => {
            setMergedText(JSON.stringify(localFields, null, 2));
            setError('');
          }}
          disabled={!!busy}
        >
          恢复为本地内容
        </Button>
        <Space wrap>
          <Button onClick={onClose} disabled={!!busy} data-testid="conflict-later">
            稍后处理
          </Button>
          <Button
            onClick={async () => {
              setBusy('copy');
              try {
                await onSaveCopy(localFields);
              } finally {
                setBusy(null);
              }
            }}
            loading={busy === 'copy'}
            disabled={busy === 'adopt' || busy === 'merge'}
            data-testid="conflict-save-copy"
          >
            保留本地 · 另存为副本
          </Button>
          <Button
            onClick={async () => {
              setBusy('adopt');
              try {
                await onAdoptServer();
              } finally {
                setBusy(null);
              }
            }}
            loading={busy === 'adopt'}
            disabled={busy === 'copy' || busy === 'merge'}
            data-testid="conflict-adopt-server"
          >
            采用服务器版本
          </Button>
          <Button
            type="primary"
            onClick={() => void handleSaveMerged()}
            loading={busy === 'merge'}
            disabled={busy === 'adopt' || busy === 'copy'}
            data-testid="conflict-save-merged"
          >
            按合并结果保存
          </Button>
        </Space>
      </div>
    </Modal>
  );
};
