import React, { useEffect, useState, useCallback, useRef } from 'react';
import { Layout, Button, Tooltip, message, Dropdown, Tag, Modal, Form, Input } from 'antd';
import type { MenuProps } from 'antd';
import {
  UndoOutlined,
  RedoOutlined,
  ClearOutlined,
  EyeOutlined,
  SaveOutlined,
  CloudDownloadOutlined,
  CloudUploadOutlined,
  CodeOutlined,
  DownloadOutlined,
  MoreOutlined,
  SettingOutlined,
  ExperimentOutlined,
} from '@ant-design/icons';
import { useDispatch, useSelector } from 'react-redux';
import type { RootState } from '../store';
import {
  clearDraftFull,
  loadDraftMeta,
  saveDraftFull,
  queueOfflineSync,
  getOfflinePending,
  clearOfflinePending,
} from '../store';
import {
  clearCanvas,
  undo,
  redo,
  copyField,
  pasteField,
  loadFields,
  setOffline,
  setLastSyncTime,
  setPendingSync,
  setRevision,
  setFormId,
  breakHistoryMerge,
  clearHistory,
} from '../store/designerSlice';
import { PreviewPanel } from './PreviewPanel';
import { DslEditorPanel } from './DslEditorPanel';
import { generateSampleDsl } from '../utils/dsl';
import { acquireLock, getFormActor, getLockToken, setCurrentLockToken } from '../utils/collab';

const { Header } = Layout;
/** 后端地址：默认空串走 Vite 代理（同源 /api，无跨域），生产配 VITE_API_BASE_URL */
const API_BASE_URL = import.meta.env.VITE_API_BASE_URL ?? '/platform-api';
const AUTO_SAVE_INTERVAL = 14000; // 14 秒（需求：首发与相邻自动保存间隔 ≤15s；留 1 秒余量，实测 15s 时贴线 14.999s）

function formWriteHeaders(): Record<string, string> {
  // R01：服务端不再默认 u-1001——表单写入必须带身份（与加锁身份一致）
  return { 'Content-Type': 'application/json', 'x-user-id': getFormActor() };
}

export const Toolbar: React.FC = () => {
  const dispatch = useDispatch();
  const { fields, selectedId, isOffline, lastSyncTime, pendingSync, revision, formId, dslError } =
    useSelector((s: RootState) => s.designer);
  const [previewVisible, setPreviewVisible] = useState(false);
  const [dslVisible, setDslVisible] = useState(false);
  const [settingsVisible, setSettingsVisible] = useState(false);
  const [settingsForm] = Form.useForm<{ name: string; description: string }>();
  const [formInfo, setFormInfo] = useState<{ name: string; description: string }>(() => {
    const meta = loadDraftMeta();
    return {
      name: meta?.name ?? '未命名表单',
      description: meta?.description ?? '',
    };
  });
  const [syncing, setSyncing] = useState(false);
  const autoSaveTimer = useRef<ReturnType<typeof setInterval> | null>(null);
  const fieldsRef = useRef(fields);
  fieldsRef.current = fields;
  const revisionRef = useRef(revision);
  revisionRef.current = revision;
  const formIdRef = useRef(formId);
  formIdRef.current = formId;
  const formInfoRef = useRef(formInfo);
  formInfoRef.current = formInfo;
  const dslErrorRef = useRef(dslError);
  dslErrorRef.current = dslError;

  const draftMeta = useCallback(
    (overrides: { formId?: number | null; revision?: number | null } = {}) => ({
      formId: overrides.formId !== undefined ? overrides.formId : formIdRef.current,
      revision: overrides.revision !== undefined ? overrides.revision : revisionRef.current,
      name: formInfoRef.current.name,
      description: formInfoRef.current.description,
    }),
    [],
  );

  // 全局快捷键监听
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'z' && !e.shiftKey) {
        e.preventDefault();
        dispatch(undo());
      } else if ((e.ctrlKey || e.metaKey) && (e.key === 'y' || (e.key === 'z' && e.shiftKey))) {
        e.preventDefault();
        dispatch(redo());
      } else if ((e.ctrlKey || e.metaKey) && e.key === 'c') {
        if (selectedId) {
          e.preventDefault();
          dispatch(copyField(selectedId));
        }
      } else if ((e.ctrlKey || e.metaKey) && e.key === 'v') {
        e.preventDefault();
        dispatch(pasteField());
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [dispatch, selectedId]);

  // 在线/离线检测
  // 本地持久化：两条链路都失败时给出持续告警（修改仅存内存）
  const persistDraft = useCallback(
    async (fieldsToSave: unknown[]) => {
      // 把当前表单 id / revision / 名称一起写入草稿，重开后仍是同一张表单。
      const result = await saveDraftFull(fieldsToSave, false, draftMeta());
      const memoryOnly = !result.localOk && !result.idbOk;
      if (memoryOnly) {
        message.warning({
          key: 'storage-memory-only',
          content:
            '本地存储写入失败：当前修改仅保存在内存中，刷新页面会丢失。请尽快「保存」到服务器或导出 JSON。',
          duration: 0,
        });
      } else {
        message.destroy('storage-memory-only');
      }
    },
    [draftMeta],
  );

  // 发布成功后清空撤销/重做双栈：流转由流程设计器 postMessage 通知
  useEffect(() => {
    const handlePublished = (event: MessageEvent) => {
      const data = event.data as { type?: string } | null;
      if (data?.type === 'flow-designer:published') {
        dispatch(clearHistory());
        message.success('发布成功，撤销/重做历史已重置');
      }
    };
    window.addEventListener('message', handlePublished);
    return () => window.removeEventListener('message', handlePublished);
  }, [dispatch]);

  useEffect(() => {
    const handleOnline = () => {
      dispatch(setOffline(false));
      message.success('网络已恢复，正在补传离线数据...');
      void flushOfflineSync();
    };
    const handleOffline = () => {
      dispatch(setOffline(true));
      message.warning('网络已断开，编辑将保存到本地，恢复后自动补传');
    };
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    dispatch(setOffline(!navigator.onLine));
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dispatch]);

  // 15 秒自动保存到 IndexedDB + 尝试同步到服务端
  useEffect(() => {
    autoSaveTimer.current = setInterval(() => {
      void autoSave();
    }, AUTO_SAVE_INTERVAL);
    return () => {
      if (autoSaveTimer.current) clearInterval(autoSaveTimer.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 立即保存到 IndexedDB（防抖 300ms）
  useEffect(() => {
    const timer = setTimeout(() => {
      void persistDraft(fieldsRef.current);
    }, 300);
    return () => clearTimeout(timer);
  }, [fields, persistDraft]);

  /**
   * 确保有真实表单 id（后端锁/draft 都要求正整数 id，"default" 会 400/500）。
   * 无 id 时静默创建表单（创建即完成首次内容提交）；失败返回 null。
   */
  const ensureFormId = useCallback(
    async (fieldsToCreate: unknown[]): Promise<{ id: number; created: boolean } | null> => {
      if (formIdRef.current !== null) return { id: formIdRef.current, created: false };
      try {
        const response = await fetch(`${API_BASE_URL}/api/forms`, {
          method: 'POST',
          headers: formWriteHeaders(),
          body: JSON.stringify({
            name: formInfoRef.current.name || '未命名表单',
            dslJson: { fields: fieldsToCreate },
            clientMutationId: crypto.randomUUID(),
          }),
        });
        if (response.ok) {
          const receipt = await response.json();
          if (typeof receipt?.id === 'number') {
            formIdRef.current = receipt.id;
            dispatch(setFormId(receipt.id));
            if (typeof receipt?.revision === 'number') {
              revisionRef.current = receipt.revision;
              dispatch(setRevision(receipt.revision));
            }
            return { id: receipt.id, created: true };
          }
        }
      } catch {
        // 网络错误交给调用方按离线处理
      }
      return null;
    },
    [dispatch],
  );

  /** R02：保存前确保手上有当前表单的编辑锁 token（没有则立刻获取） */
  const ensureLockToken = useCallback(async (targetFormId: number): Promise<string | undefined> => {
    const held = getLockToken();
    if (held) return held;
    const result = await acquireLock(targetFormId, getFormActor());
    if (result.ok && result.token) {
      setCurrentLockToken(result.token);
      return result.token;
    }
    return undefined;
  }, []);

  const autoSave = useCallback(async () => {
    const currentFields = fieldsRef.current;
    if (currentFields.length === 0) return;
    // DSL 源码存在语法/结构错误时不把当前画布当作“最新有效内容”同步到服务端。
    if (dslErrorRef.current) return;

    await persistDraft(currentFields);

    if (!navigator.onLine) {
      await queueOfflineSync(currentFields, crypto.randomUUID());
      dispatch(setPendingSync(true));
      return;
    }

    await syncToServer(currentFields);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dispatch]);

  const syncToServer = useCallback(
    async (fieldsToSync: unknown[]) => {
      if (syncing) return;
      setSyncing(true);
      const clientMutationId = crypto.randomUUID();
      try {
        const ensured = await ensureFormId(fieldsToSync);
        if (ensured === null) throw new Error('no-form-id');
        if (ensured.created) {
          dispatch(setLastSyncTime(Date.now()));
          dispatch(setPendingSync(false));
          await saveDraftFull(fieldsToSync, true, draftMeta());
          return;
        }
        // R02：草稿保存带编辑锁 token + baseRevision（服务端强制校验）
        const lockToken = await ensureLockToken(ensured.id);
        const response = await fetch(`${API_BASE_URL}/api/forms/draft`, {
          method: 'POST',
          headers: formWriteHeaders(),
          body: JSON.stringify({
            formId: ensured.id,
            fields: fieldsToSync,
            timestamp: Date.now(),
            clientMutationId,
            lockToken,
            baseRevision: revisionRef.current,
            revision: revisionRef.current,
          }),
        });
        if (response.ok) {
          const receipt = await response.json();
          if (typeof receipt?.revision === 'number') {
            revisionRef.current = receipt.revision;
            dispatch(setRevision(receipt.revision));
          }
          dispatch(setLastSyncTime(Date.now()));
          dispatch(setPendingSync(false));
          await saveDraftFull(fieldsToSync, true, draftMeta());
        } else if (response.status === 423) {
          console.warn('自动保存跳过：表单正被他人编辑（423）');
        } else if (response.status === 409) {
          console.warn('自动保存被拒：本地版本过期（409），请回读表单');
        } else {
          throw new Error(`HTTP ${response.status}`);
        }
      } catch {
        await queueOfflineSync(fieldsToSync, clientMutationId);
        dispatch(setPendingSync(true));
      } finally {
        setSyncing(false);
      }
    },
    [syncing, dispatch, ensureFormId, ensureLockToken, draftMeta],
  );

  const flushOfflineSync = useCallback(async () => {
    const pending = await getOfflinePending();
    const last = pending.at(-1);
    if (!last) return;

    const ensured = await ensureFormId(last.fields);
    if (ensured === null) return;

    const syncedIds: number[] = [];
    const lockToken = await ensureLockToken(ensured.id);
    for (const record of pending) {
      try {
        const response = await fetch(`${API_BASE_URL}/api/forms/draft`, {
          method: 'POST',
          headers: formWriteHeaders(),
          body: JSON.stringify({
            formId: ensured.id,
            fields: record.fields,
            timestamp: record.timestamp,
            clientMutationId: record.clientMutationId,
            lockToken,
            baseRevision: revisionRef.current,
            revision: revisionRef.current,
          }),
        });
        if (response.ok) {
          const receipt = await response.json();
          if (typeof receipt?.revision === 'number') {
            revisionRef.current = receipt.revision;
            dispatch(setRevision(receipt.revision));
          }
          if (record.id !== undefined) syncedIds.push(record.id);
        } else if (response.status === 409) {
          if (record.id !== undefined) syncedIds.push(record.id);
          message.warning('部分离线修改与服务器版本冲突（409），已丢弃，请「回读表单」获取最新版');
        }
      } catch {
        // 保留未同步的记录
      }
    }

    if (syncedIds.length > 0) {
      await clearOfflinePending(syncedIds);
      const remaining = await getOfflinePending();
      dispatch(setPendingSync(remaining.length > 0));
      message.success(`已补传 ${syncedIds.length} 条离线编辑`);
    }
  }, [dispatch, ensureFormId, ensureLockToken]);

  // 手动保存到后端（正式保存，非草稿）
  const handleSave = async () => {
    if (dslErrorRef.current) {
      setDslVisible(true);
      message.error('DSL 源码存在错误，请先修正或恢复有效画布后再保存');
      return;
    }
    if (!validateDSL()) return;
    if (fields.length === 0) {
      message.warning('画布为空，请先添加组件');
      return;
    }

    const plainFields = JSON.parse(JSON.stringify(fields));
    const currentFormId = formIdRef.current;
    const payload: Record<string, unknown> = {
      name: formInfo.name,
      dslJson: { fields: plainFields },
      clientMutationId: crypto.randomUUID(),
    };

    try {
      let response: Response;
      if (currentFormId === null) {
        response = await fetch(`${API_BASE_URL}/api/forms`, {
          method: 'POST',
          headers: formWriteHeaders(),
          body: JSON.stringify(payload),
        });
      } else {
        // R02：已有表单走 PUT（带编辑锁 + baseRevision），不再 POST 新建一份
        const lockToken = await ensureLockToken(currentFormId);
        response = await fetch(`${API_BASE_URL}/api/forms/${currentFormId}`, {
          method: 'PUT',
          headers: formWriteHeaders(),
          body: JSON.stringify({
            ...payload,
            lockToken,
            baseRevision: revisionRef.current,
            revision: revisionRef.current,
          }),
        });
      }

      if (response.status === 423) {
        message.error('保存被拒：编辑锁已失效，请重新取锁或刷新后再保存');
        return;
      }
      if (response.status === 409) {
        message.error('保存被拒：本地版本已过期（409），请「回读」恢复最新版');
        return;
      }
      if (!response.ok) throw new Error(`HTTP error! status: ${response.status}`);

      const receipt = await response.json();
      const nextFormId = typeof receipt?.id === 'number' ? receipt.id : formIdRef.current;
      const nextRevision =
        typeof receipt?.revision === 'number' ? receipt.revision : revisionRef.current;
      if (typeof nextFormId === 'number') {
        formIdRef.current = nextFormId;
        dispatch(setFormId(nextFormId));
      }
      if (typeof nextRevision === 'number') {
        revisionRef.current = nextRevision;
        dispatch(setRevision(nextRevision));
      }
      await saveDraftFull(
        plainFields,
        true,
        draftMeta({ formId: nextFormId, revision: nextRevision }),
      );
      dispatch(breakHistoryMerge());
      message.success('保存成功！数据已存入数据库。');
    } catch (error) {
      console.error('请求失败:', error);
      message.error('保存失败，请检查网络或后端服务');
    }
  };

  // 回读：优先拉取「当前编辑会话绑定的那一张表单」，没有 formId 时才回退到最近更新的一张
  const handleLoad = async () => {
    interface LoadedForm {
      id?: number;
      name?: string;
      revision?: number;
      dslJson?: { fields?: unknown[] };
    }
    try {
      const currentId = formIdRef.current;
      let target: LoadedForm | null = null;

      if (currentId !== null) {
        const own = await fetch(`${API_BASE_URL}/api/forms/${currentId}`);
        if (own.ok) {
          target = (await own.json()) as LoadedForm;
        }
      }

      if (!target) {
        const response = await fetch(`${API_BASE_URL}/api/forms`);
        if (!response.ok) throw new Error('拉取失败');
        const data = (await response.json()) as LoadedForm[];
        if (Array.isArray(data) && data.length > 0) {
          const latest = [...data].sort(
            (a, b) =>
              new Date(String((b as { updatedAt?: string }).updatedAt)).getTime() -
              new Date(String((a as { updatedAt?: string }).updatedAt)).getTime(),
          )[0];
          target = latest ?? null;
        } else {
          message.info('后端还没有数据，先点击保存吧！');
          return;
        }
      }

      if (target && Array.isArray(target.dslJson?.fields)) {
        dispatch(loadFields(target.dslJson.fields as never));
        if (typeof target.id === 'number') {
          formIdRef.current = target.id;
          dispatch(setFormId(target.id));
        }
        if (typeof target.revision === 'number') {
          revisionRef.current = target.revision;
          dispatch(setRevision(target.revision));
        }
        if (typeof target.name === 'string' && target.name.trim()) {
          const nextInfo = { name: target.name, description: formInfoRef.current.description };
          setFormInfo(nextInfo);
          formInfoRef.current = nextInfo;
        }
        await saveDraftFull(
          target.dslJson.fields,
          true,
          draftMeta({
            formId: typeof target.id === 'number' ? target.id : formIdRef.current,
            revision: typeof target.revision === 'number' ? target.revision : revisionRef.current,
          }),
        );
        message.success(`拉取成功！已恢复表单：${target.name ?? '未命名表单'}`);
      } else {
        message.warning('数据格式不符，找不到 dslJson.fields');
      }
    } catch (error) {
      console.error(error);
      message.error('拉取失败，请检查网络或接口状态');
    }
  };

  // 导出本地 JSON 文件
  const handleExportLocal = () => {
    if (!validateDSL()) return;

    const dsl = {
      id: `form_${Date.now()}`,
      version: 1,
      title: formInfo.name,
      description: formInfo.description,
      layout: { labelWidth: 100, columns: 1 },
      fields: JSON.parse(JSON.stringify(fields)),
    };
    const dataStr =
      'data:text/json;charset=utf-8,' + encodeURIComponent(JSON.stringify(dsl, null, 2));
    const a = document.createElement('a');
    a.setAttribute('href', dataStr);
    a.setAttribute('download', `${formInfo.name}.json`);
    document.body.appendChild(a);
    a.click();
    a.remove();
  };

  // 加载示例 DSL
  const handleLoadSample = () => {
    const sampleText = generateSampleDsl();
    try {
      const obj = JSON.parse(sampleText) as { fields: unknown[] };
      if (Array.isArray(obj.fields)) {
        dispatch(loadFields(obj.fields as never));
        const nextInfo = {
          name: '设备借用申请表',
          description: '用于演示分组容器、栅格布局和联动规则',
        };
        setFormInfo(nextInfo);
        formInfoRef.current = nextInfo;
        message.success('已加载设备借用申请示例，可点「预览」查看效果');
      }
    } catch {
      message.error('示例 DSL 解析失败');
    }
  };

  // 表单设置：打开 Modal
  const handleOpenSettings = () => {
    settingsForm.setFieldsValue(formInfo);
    setSettingsVisible(true);
  };

  // 表单设置：确认
  const handleSaveSettings = async () => {
    const values = await settingsForm.validateFields();
    const nextInfo = {
      name: values.name || '未命名表单',
      description: values.description || '',
    };
    setFormInfo(nextInfo);
    formInfoRef.current = nextInfo;
    await saveDraftFull(fieldsRef.current, false, draftMeta());
    setSettingsVisible(false);
    message.success('表单设置已保存');
  };

  // DSL 基础校验
  const validateDSL = () => {
    const names = new Set();
    for (const f of fields) {
      if (!f.name) {
        message.error(`校验失败：字段 "${f.label}" 的 name 不能为空`);
        return false;
      }
      if (names.has(f.name)) {
        message.error(`校验失败：字段名 "${f.name}" 重复`);
        return false;
      }
      names.add(f.name);
    }
    return true;
  };

  const moreMenu: MenuProps['items'] = [
    {
      key: 'flush',
      icon: <CloudUploadOutlined />,
      label: '补传离线数据',
      onClick: () => void flushOfflineSync(),
    },
    {
      key: 'export',
      icon: <DownloadOutlined />,
      label: '下载 JSON',
      onClick: handleExportLocal,
    },
  ];

  return (
    <Header
      style={{
        background: '#fff',
        display: 'flex',
        alignItems: 'center',
        gap: 16,
        padding: '0 16px',
        height: 56,
        lineHeight: 'normal',
        borderBottom: '1px solid #f0f0f0',
        overflow: 'hidden',
      }}
    >
      {/* 左侧：标题 + 状态 */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
        <span style={{ fontSize: 16, fontWeight: 600, whiteSpace: 'nowrap' }}>
          低代码表单设计器
        </span>
        <Tooltip title={isOffline ? '离线模式，编辑将保存到本地' : '在线模式，15 秒自动同步'}>
          <Tag
            color={isOffline ? 'orange' : 'green'}
            style={{ margin: 0, fontSize: 12, lineHeight: '20px' }}
          >
            {isOffline ? '离线' : '在线'}
            {pendingSync ? ' · 待补传' : ''}
          </Tag>
        </Tooltip>
        {lastSyncTime && (
          <span style={{ fontSize: 12, color: '#999', whiteSpace: 'nowrap' }}>
            同步于 {new Date(lastSyncTime).toLocaleTimeString()}
          </span>
        )}
      </div>

      {/* 右侧：操作按钮 */}
      <div
        style={{
          flex: 1,
          minWidth: 0,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'flex-end',
          gap: 8,
          overflowX: 'auto',
          overflowY: 'hidden',
        }}
      >
        <Button
          size="small"
          icon={<UndoOutlined />}
          title="撤销 (Ctrl+Z)"
          onClick={() => dispatch(undo())}
        />
        <Button
          size="small"
          icon={<RedoOutlined />}
          title="重做 (Ctrl+Y)"
          onClick={() => dispatch(redo())}
        />
        <Button
          size="small"
          danger
          icon={<ClearOutlined />}
          title="清空画布"
          aria-label="清空画布"
          onClick={() => {
            if (confirm('确定清空画布吗？这也会清除本地草稿。')) {
              dispatch(clearCanvas());
              void clearDraftFull();
            }
          }}
        />
        <Button
          size="small"
          type="dashed"
          icon={<EyeOutlined />}
          onClick={() => setPreviewVisible(true)}
        >
          预览
        </Button>
        <Button size="small" icon={<CodeOutlined />} onClick={() => setDslVisible(true)}>
          DSL 源码
        </Button>
        <Button
          size="small"
          icon={<ExperimentOutlined />}
          onClick={() => {
            if (fields.length > 0 && !confirm('加载示例将清空当前画布，继续？')) return;
            handleLoadSample();
          }}
          title="一键填充示例表单，方便快速体验"
        >
          加载示例
        </Button>
        <Button size="small" icon={<CloudDownloadOutlined />} onClick={handleLoad}>
          回读
        </Button>
        <Button
          size="small"
          type="primary"
          icon={<SaveOutlined />}
          onClick={handleSave}
          loading={syncing}
        >
          保存
        </Button>
        <Button
          size="small"
          icon={<SettingOutlined />}
          onClick={handleOpenSettings}
          title="表单名称 / 说明"
        />
        <Dropdown menu={{ items: moreMenu }} trigger={['click']}>
          <Button size="small" icon={<MoreOutlined />} title="更多操作" />
        </Dropdown>
      </div>

      <PreviewPanel visible={previewVisible} onClose={() => setPreviewVisible(false)} />
      <DslEditorPanel visible={dslVisible} onClose={() => setDslVisible(false)} />
      {/* 表单设置（名称 / 说明） */}
      <Modal
        open={settingsVisible}
        title="表单设置"
        onCancel={() => setSettingsVisible(false)}
        onOk={() => void handleSaveSettings()}
        okText="保存设置"
        cancelText="取消"
        width={420}
        destroyOnHidden
      >
        <Form form={settingsForm} layout="vertical" preserve={false}>
          <Form.Item
            label="表单名称"
            name="name"
            rules={[{ required: true, message: '请填写表单名称' }]}
          >
            <Input placeholder="如：设备借用申请" maxLength={50} showCount />
          </Form.Item>
          <Form.Item label="表单说明" name="description">
            <Input.TextArea
              placeholder="可选，简短描述表单用途"
              maxLength={200}
              showCount
              rows={3}
            />
          </Form.Item>
        </Form>
      </Modal>
    </Header>
  );
};
