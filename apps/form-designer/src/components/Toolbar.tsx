import React, { useEffect, useState, useCallback, useRef } from 'react';
import { Layout, Button, Tooltip, message, Dropdown, Tag, Select, Modal } from 'antd';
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
} from '@ant-design/icons';
import { useDispatch, useSelector } from 'react-redux';
import type { RootState } from '../store';
import {
  clearDraftFull,
  saveDraftFull,
  queueOfflineSync,
  getOfflinePending,
  clearOfflinePending,
} from '../store';
import { getLockToken } from '../utils/collab';
import { fetchUsers, getUsername, setUsername } from '../utils/collab';
import type { UserInfo } from '../utils/collab';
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
} from '../store/designerSlice';
import { PreviewPanel } from './PreviewPanel';
import { DslEditorPanel } from './DslEditorPanel';

const { Header } = Layout;
/** 后端地址：默认空串走 Vite 代理（同源 /api，无跨域），生产配 VITE_API_BASE_URL */
const API_BASE_URL = import.meta.env.VITE_API_BASE_URL ?? '/platform-api';
const AUTO_SAVE_INTERVAL = 20000; // 20 秒

export const Toolbar: React.FC = () => {
  const dispatch = useDispatch();
  const { fields, selectedId, isOffline, lastSyncTime, pendingSync, revision, formId } =
    useSelector((s: RootState) => s.designer);
  const [previewVisible, setPreviewVisible] = useState(false);
  const [dslVisible, setDslVisible] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const autoSaveTimer = useRef<ReturnType<typeof setInterval> | null>(null);
  const fieldsRef = useRef(fields);
  fieldsRef.current = fields;
  const revisionRef = useRef(revision);
  revisionRef.current = revision;
  const formIdRef = useRef(formId);
  formIdRef.current = formId;

  // 身份：后端写接口要求 x-user-id 是用户表里的真实 username
  const [users, setUsers] = useState<UserInfo[]>([]);
  const [username, setLocalUsername] = useState<string | null>(getUsername());
  const [identityModalOpen, setIdentityModalOpen] = useState(false);

  useEffect(() => {
    void fetchUsers().then((list) => {
      setUsers(list);
      if (getUsername() === null && list.length > 0) setIdentityModalOpen(true);
    });
  }, []);

  const handleIdentityChange = (name: string) => {
    setUsername(name);
    setLocalUsername(name);
    setIdentityModalOpen(false);
    const u = users.find((x) => x.username === name);
    message.success(`身份已设置：${u?.realName ?? name}`);
  };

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

  // 20 秒自动保存到 IndexedDB + 尝试同步到服务端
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
      void saveDraftFull(fieldsRef.current, false);
    }, 300);
    return () => clearTimeout(timer);
  }, [fields]);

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
          headers: { 'Content-Type': 'application/json', 'x-user-id': getUsername() ?? '' },
          body: JSON.stringify({
            name: '未命名表单',
            dslJson: { fields: fieldsToCreate },
            clientMutationId: crypto.randomUUID(),
            token: getLockToken(),
          }),
        });
        if (response.ok) {
          const receipt = await response.json();
          if (typeof receipt?.id === 'number') {
            formIdRef.current = receipt.id;
            dispatch(setFormId(receipt.id));
            if (typeof receipt?.revision === 'number') dispatch(setRevision(receipt.revision));
            return { id: receipt.id, created: true };
          }
        } else if (response.status === 423) {
          console.warn('首次创建表单被拒：他人持锁（423）');
        } else if (response.status === 409) {
          console.warn('首次创建表单被拒：版本过期（409），请回读');
        }
      } catch {
        // 网络错误交给调用方按离线处理
      }
      return null;
    },
    [dispatch],
  );

  const autoSave = useCallback(async () => {
    const currentFields = fieldsRef.current;
    if (currentFields.length === 0) return;

    await saveDraftFull(currentFields, false);

    if (!navigator.onLine) {
      // 离线排队：clientMutationId 生成后持久化，补传重试复用（V10 幂等）
      await queueOfflineSync(currentFields, crypto.randomUUID());
      dispatch(setPendingSync(true));
      return;
    }

    // 尝试同步到服务端
    await syncToServer(currentFields);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dispatch]);

  const syncToServer = useCallback(
    async (fieldsToSync: unknown[]) => {
      if (syncing) return;
      setSyncing(true);
      const clientMutationId = crypto.randomUUID();
      try {
        // 无真实表单 id 时先静默创建（创建即首次提交，本次同步完成）；
        // 创建失败（网络/423/409）→ 抛出走离线队列；已有 id 则继续走 draft
        const ensured = await ensureFormId(fieldsToSync);
        if (ensured === null) throw new Error('no-form-id');
        if (ensured.created) {
          dispatch(setLastSyncTime(Date.now()));
          dispatch(setPendingSync(false));
          await saveDraftFull(fieldsToSync, true);
          return;
        }
        const response = await fetch(`${API_BASE_URL}/api/forms/draft`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-user-id': getUsername() ?? '' },
          body: JSON.stringify({
            formId: formIdRef.current,
            fields: fieldsToSync,
            timestamp: Date.now(),
            clientMutationId,
            revision: revisionRef.current,
            token: getLockToken(),
          }),
        });
        if (response.ok) {
          // 回执 { id, revision, serverTime, changed }；changed:false 表示内容没变 revision 不涨
          const receipt = await response.json();
          if (typeof receipt?.revision === 'number') {
            dispatch(setRevision(receipt.revision));
          }
          dispatch(setLastSyncTime(Date.now()));
          dispatch(setPendingSync(false));
          await saveDraftFull(fieldsToSync, true);
        } else if (response.status === 423) {
          // 他人持锁：本地保留，不打扰自动保存
          console.warn('自动保存跳过：表单正被他人编辑（423）');
        } else if (response.status === 409) {
          console.warn('自动保存被拒：本地版本过期（409），请回读表单');
        } else {
          throw new Error(`HTTP ${response.status}`);
        }
      } catch {
        // 服务端同步失败，保留本地草稿
        await queueOfflineSync(fieldsToSync, clientMutationId);
        dispatch(setPendingSync(true));
      } finally {
        setSyncing(false);
      }
    },
    [syncing, dispatch, ensureFormId],
  );

  const flushOfflineSync = useCallback(async () => {
    const pending = await getOfflinePending();
    if (pending.length === 0) return;

    // 恢复在线但还没有表单 id（离线期间创建失败）→ 先补创建
    const ensured = await ensureFormId(pending[pending.length - 1].fields);
    if (ensured === null) return; // 仍拿不到 id（仍离线/423），下次网络恢复再试

    const syncedIds: number[] = [];
    for (const record of pending) {
      try {
        // 复用记录里持久化的 clientMutationId：响应丢失重发时服务端秒回原 revision（V10）
        const response = await fetch(`${API_BASE_URL}/api/forms/draft`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-user-id': getUsername() ?? '' },
          body: JSON.stringify({
            formId: formIdRef.current,
            fields: record.fields,
            timestamp: record.timestamp,
            clientMutationId: record.clientMutationId,
            revision: revisionRef.current,
            token: getLockToken(),
          }),
        });
        if (response.ok) {
          const receipt = await response.json();
          if (typeof receipt?.revision === 'number') {
            dispatch(setRevision(receipt.revision));
          }
          if (record.id !== undefined) syncedIds.push(record.id);
        } else if (response.status === 409) {
          // 版本过期：这条补传放弃，提示用户回读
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
  }, [dispatch, ensureFormId]);

  // 手动保存到后端（正式保存，非草稿）
  const handleSave = async () => {
    if (!validateDSL()) return;
    if (fields.length === 0) {
      message.warning('画布为空，请先添加组件');
      return;
    }

    const formName = prompt('请输入表单名称：', '未命名表单');
    if (!formName) return;

    const plainFields = JSON.parse(JSON.stringify(fields));
    const payload = {
      name: formName,
      dslJson: { fields: plainFields },
      clientMutationId: crypto.randomUUID(), // 重复提交秒回原 revision（V03 幂等）
      token: getLockToken(), // 持锁校验：锁 token 失效时后端拒绝写
    };

    try {
      const response = await fetch(`${API_BASE_URL}/api/forms`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-user-id': getUsername() ?? '' },
        body: JSON.stringify(payload),
      });

      if (response.status === 423) {
        message.error('保存被拒：表单正被他人编辑（423），稍后再试');
        return;
      }
      if (response.status === 409) {
        message.error('保存被拒：本地版本已过期（409），请「回读表单」恢复最新版');
        return;
      }
      if (!response.ok) throw new Error(`HTTP error! status: ${response.status}`);

      // 回执 { id, revision, serverTime }
      const receipt = await response.json();
      if (typeof receipt?.id === 'number') {
        formIdRef.current = receipt.id;
        dispatch(setFormId(receipt.id));
      }
      if (typeof receipt?.revision === 'number') dispatch(setRevision(receipt.revision));
      dispatch(breakHistoryMerge());
      message.success('保存成功！数据已存入数据库。');
    } catch (error) {
      console.error('请求失败:', error);
      message.error('保存失败，请检查网络或后端服务');
    }
  };

  // 从后端拉取最新数据
  const handleLoad = async () => {
    try {
      const response = await fetch(`${API_BASE_URL}/api/forms`);
      if (!response.ok) throw new Error('拉取失败');
      const data = await response.json();

      if (Array.isArray(data) && data.length > 0) {
        // 后端返回按 id 降序（最新在前），保险起见按 updatedAt 取真正最新的一条
        const latest = [...data].sort(
          (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime(),
        )[0];
        if (latest.dslJson && latest.dslJson.fields) {
          dispatch(loadFields(latest.dslJson.fields));
          if (typeof latest?.id === 'number') {
            formIdRef.current = latest.id;
            dispatch(setFormId(latest.id));
          }
          if (typeof latest?.revision === 'number') dispatch(setRevision(latest.revision));
          message.success(`拉取成功！已恢复表单：${latest.name}`);
        } else {
          message.warning('数据格式不符，找不到 dslJson.fields');
        }
      } else {
        message.info('后端还没有数据，先点击保存吧！');
      }
    } catch (error) {
      console.error(error);
      message.error('拉取失败，请检查网络或接口状态');
    }
  };

  // 导出本地 JSON 文件
  const handleExportLocal = () => {
    if (!validateDSL()) return;

    const formName = prompt('请输入要导出的表单名称：', '设备借用申请');
    if (!formName) return;

    const dsl = {
      id: `form_${Date.now()}`,
      version: 1,
      title: formName,
      layout: { labelWidth: 100, columns: 1 },
      fields: JSON.parse(JSON.stringify(fields)),
    };
    const dataStr =
      'data:text/json;charset=utf-8,' + encodeURIComponent(JSON.stringify(dsl, null, 2));
    const a = document.createElement('a');
    a.setAttribute('href', dataStr);
    a.setAttribute('download', `${formName}.json`);
    document.body.appendChild(a);
    a.click();
    a.remove();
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

  // 「更多」下拉菜单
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
        <Tooltip title={isOffline ? '离线模式，编辑将保存到本地' : '在线模式，20 秒自动同步'}>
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
        <Select
          value={username ?? undefined}
          placeholder="选择身份"
          size="small"
          style={{ width: 170 }}
          onChange={handleIdentityChange}
          options={users.map((u) => ({
            value: u.username,
            label: `${u.realName} (${u.username})`,
          }))}
        />
      </div>

      {/* 右侧：操作按钮（紧凑，超出可横向滚动） */}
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
        <Dropdown menu={{ items: moreMenu }} trigger={['click']}>
          <Button size="small" icon={<MoreOutlined />} title="更多操作" />
        </Dropdown>
      </div>

      <PreviewPanel visible={previewVisible} onClose={() => setPreviewVisible(false)} />
      <DslEditorPanel visible={dslVisible} onClose={() => setDslVisible(false)} />
      {/* 未选身份时强制选择（写接口需要真实用户名） */}
      <Modal
        open={identityModalOpen}
        title="请选择当前身份"
        closable={false}
        maskClosable={false}
        footer={null}
        width={360}
      >
        <Select
          placeholder="从用户列表中选择"
          style={{ width: '100%' }}
          onChange={handleIdentityChange}
          options={users.map((u) => ({
            value: u.username,
            label: `${u.realName} (${u.username})`,
          }))}
        />
      </Modal>
    </Header>
  );
};
