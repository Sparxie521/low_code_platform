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
} from '../store/designerSlice';
import { PreviewPanel } from './PreviewPanel';
import { createClientMutationId } from '../utils/clientMutationId';
import { DslEditorPanel } from './DslEditorPanel';
import { ConflictMergeModal, type ConflictServerSnapshot } from './ConflictMergeModal';
import type { MaterialNode } from '../types/designer';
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
  const {
    fields,
    selectedId,
    isOffline,
    lastSyncTime,
    pendingSync,
    revision,
    formId,
    dslError,
    history,
    historyIndex,
  } = useSelector((s: RootState) => s.designer);
  const canUndo = historyIndex > 0;
  const canRedo = historyIndex < history.length - 1;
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
  const [conflict, setConflict] = useState<ConflictServerSnapshot | null>(null);
  const syncInProgress = useRef(false);
  const lastOfflineSnapshot = useRef<unknown[]>();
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
  const conflictRef = useRef<ConflictServerSnapshot | null>(conflict);
  conflictRef.current = conflict;
  const conflictSkippedRef = useRef(false);

  useEffect(() => {
    const meta = loadDraftMeta();
    if (meta?.formId === formId && typeof meta.name === 'string') {
      setFormInfo({ name: meta.name, description: meta.description ?? '' });
    }
  }, [formId]);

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

  /**
   * 确保有真实表单 id（后端锁/draft 都要求正整数 id，"default" 会 400/500）。
   * 无 id 时静默创建表单（创建即完成首次内容提交）；失败返回 null。
   */
  const ensureFormId = useCallback(
    async (
      record: Parameters<typeof queueOfflineSync>[0],
    ): Promise<{ id: number; created: boolean } | null> => {
      if (formIdRef.current !== null) return { id: formIdRef.current, created: false };
      try {
        const response = await fetch(`${API_BASE_URL}/api/forms`, {
          method: 'POST',
          headers: formWriteHeaders(),
          body: JSON.stringify({
            // 创建成功但响应丢失时，重试必须复用同一份请求，避免重复建表。
            name: record.name || '未命名表单',
            dslJson: { fields: record.fields },
            clientMutationId: record.clientMutationId,
          }),
        });
        if (response.ok) {
          const receipt = await response.json();
          if (
            typeof receipt?.id === 'number' &&
            formIdRef.current === null &&
            getFormActor() === record.actor
          ) {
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

  // RT-02：版本冲突「比较合并」——拉取服务器最新版本，打开弹窗由用户显式选择（不自动覆盖）
  const presentConflict = useCallback(async () => {
    const id = formIdRef.current;
    if (id === null) {
      message.warning('尚未保存过表单，无法比较服务器版本；请先手动保存一次。');
      return;
    }
    try {
      const res = await fetch(`${API_BASE_URL}/api/forms/${id}`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as {
        id?: number;
        revision?: number;
        name?: string;
        updatedAt?: string;
        dslJson?: { fields?: unknown[] };
      };
      const serverFields = data.dslJson?.fields;
      if (!Array.isArray(serverFields)) throw new Error('bad payload');
      setConflict({
        id: typeof data.id === 'number' ? data.id : id,
        revision: typeof data.revision === 'number' ? data.revision : (revisionRef.current ?? 0),
        name: data.name ?? formInfoRef.current.name,
        updatedAt: data.updatedAt,
        fields: serverFields as MaterialNode[],
      });
    } catch {
      message.warning('无法获取服务器最新版本，请检查网络后重试（本地修改仍保留）。');
    }
  }, []);

  const clearPendingForCurrent = useCallback(async () => {
    const actor = getFormActor();
    const pending = await getOfflinePending().catch(() => []);
    const ids = pending
      .filter((item) => item.actor === actor && item.id !== undefined)
      .map((item) => item.id as number);
    if (ids.length > 0) await clearOfflinePending(ids).catch(() => undefined);
  }, []);

  const handleAdoptServer = useCallback(async () => {
    const server = conflictRef.current;
    if (!server) return;
    dispatch(loadFields(server.fields as never));
    revisionRef.current = server.revision;
    dispatch(setRevision(server.revision));
    if (server.name) {
      const nextInfo = { name: server.name, description: formInfoRef.current.description };
      setFormInfo(nextInfo);
      formInfoRef.current = nextInfo;
    }
    await saveDraftFull(
      server.fields,
      true,
      draftMeta({ formId: formIdRef.current, revision: server.revision }),
    );
    await clearPendingForCurrent();
    dispatch(setLastSyncTime(Date.now()));
    dispatch(setPendingSync(false));
    message.destroy('draft-sync-conflict');
    message.success(`已采用服务器版本（v${server.revision}），本地未同步修改已放弃`);
    conflictSkippedRef.current = false;
    setConflict(null);
  }, [clearPendingForCurrent, dispatch, draftMeta]);

  const handleSaveMerged = useCallback(
    async (merged: MaterialNode[], baseRevision: number): Promise<boolean> => {
      const id = formIdRef.current;
      if (id === null) return false;
      try {
        const clientMutationId = createClientMutationId();
        const put = (lockToken?: string) =>
          fetch(`${API_BASE_URL}/api/forms/${id}`, {
            method: 'PUT',
            headers: formWriteHeaders(),
            body: JSON.stringify({
              name: formInfoRef.current.name || '未命名表单',
              dslJson: { fields: merged },
              clientMutationId,
              lockToken,
              baseRevision,
              revision: baseRevision,
            }),
          });
        let res = await put(await ensureLockToken(id));
        if (res.status === 423) {
          const nextLock = await acquireLock(id, getFormActor());
          if (nextLock.ok && nextLock.token) {
            setCurrentLockToken(nextLock.token);
            res = await put(nextLock.token);
          }
        }
        if (!res.ok) {
          message.error(
            res.status === 409
              ? '服务器版本又发生变化了，请重新保存后再比较。'
              : `保存合并结果失败（HTTP ${res.status}）`,
          );
          return false;
        }
        const receipt = (await res.json()) as { revision?: number };
        const nextRevision =
          typeof receipt.revision === 'number' ? receipt.revision : baseRevision + 1;
        dispatch(loadFields(merged as never));
        revisionRef.current = nextRevision;
        dispatch(setRevision(nextRevision));
        await saveDraftFull(merged, true, draftMeta({ formId: id, revision: nextRevision }));
        await clearPendingForCurrent();
        dispatch(setLastSyncTime(Date.now()));
        dispatch(setPendingSync(false));
        message.destroy('draft-sync-conflict');
        message.success(`已按合并结果保存（v${nextRevision}）`);
        conflictSkippedRef.current = false;
        setConflict(null);
        return true;
      } catch {
        message.error('保存合并结果失败，请检查网络后重试。');
        return false;
      }
    },
    [clearPendingForCurrent, dispatch, draftMeta, ensureLockToken],
  );

  const handleSaveCopy = useCallback(
    async (local: MaterialNode[]): Promise<boolean> => {
      try {
        const res = await fetch(`${API_BASE_URL}/api/forms`, {
          method: 'POST',
          headers: formWriteHeaders(),
          body: JSON.stringify({
            name: `${formInfoRef.current.name || '未命名表单'}（冲突副本）`,
            dslJson: { fields: local },
            clientMutationId: createClientMutationId(),
          }),
        });
        if (!res.ok) {
          message.error(`另存副本失败（HTTP ${res.status}）`);
          return false;
        }
        const receipt = (await res.json()) as { id?: number; revision?: number };
        if (typeof receipt.id !== 'number') {
          message.error('另存副本失败：响应缺少表单编号');
          return false;
        }
        const nextRevision = typeof receipt.revision === 'number' ? receipt.revision : 1;
        formIdRef.current = receipt.id;
        dispatch(setFormId(receipt.id));
        revisionRef.current = nextRevision;
        dispatch(setRevision(nextRevision));
        dispatch(loadFields(local as never));
        await saveDraftFull(local, true, draftMeta({ formId: receipt.id, revision: nextRevision }));
        await clearPendingForCurrent();
        dispatch(setLastSyncTime(Date.now()));
        dispatch(setPendingSync(false));
        message.destroy('draft-sync-conflict');
        message.success(
          `本地修改已另存为新表单 #${receipt.id}（v${nextRevision}），服务器原版本未被覆盖`,
        );
        conflictSkippedRef.current = false;
        setConflict(null);
        return true;
      } catch {
        message.error('另存副本失败，请检查网络后重试。');
        return false;
      }
    },
    [clearPendingForCurrent, dispatch, draftMeta],
  );

  const handleConflictClose = useCallback(() => {
    setConflict(null);
    conflictSkippedRef.current = true;
    message.info('已暂缓处理版本冲突：本地修改仍保留。继续编辑或点击「保存」会再次弹出比较合并。');
  }, []);

  const saveLocalChanges = useCallback(async () => {
    const snapshot = fieldsRef.current;
    const meta = draftMeta();
    await persistDraft(snapshot);
    if (navigator.onLine || dslErrorRef.current || snapshot === lastOfflineSnapshot.current) return;
    dispatch(setPendingSync(true));
    try {
      await queueOfflineSync({
        ...meta,
        fields: snapshot,
        actor: getFormActor(),
        timestamp: Date.now(),
        clientMutationId: createClientMutationId(),
      });
      lastOfflineSnapshot.current = snapshot;
    } catch {
      // persistDraft already reports whether there is a durable local copy.
    }
  }, [dispatch, draftMeta, persistDraft]);

  const flushOfflineSync = useCallback(async () => {
    if (syncInProgress.current || !navigator.onLine || dslErrorRef.current) return;
    if (conflictRef.current || conflictSkippedRef.current) return;
    const snapshot = fieldsRef.current;
    if (snapshot.length === 0) return;
    syncInProgress.current = true;
    setSyncing(true);
    const startId = formIdRef.current;
    let failedAttempt: Parameters<typeof queueOfflineSync>[0] | undefined;
    let activeId = startId;
    try {
      const actor = getFormActor();
      const pending = (await getOfflinePending().catch(() => [])).filter(
        (item) => item.formId === startId && item.actor === actor,
      );
      const retry = pending.find((item) => item.attempted);
      const latest = pending.at(-1);
      // 重试保留原请求键与快照，新同步使用最新字段及已确认的修订号。
      const record = retry ?? {
        formId: startId,
        actor,
        name: formInfoRef.current.name,
        revision: revisionRef.current ?? latest?.revision ?? null,
        fields: snapshot,
        timestamp: latest?.timestamp ?? Date.now(),
        clientMutationId: latest?.clientMutationId ?? createClientMutationId(),
      };
      if (!retry) failedAttempt = record;
      const stillCurrent = (id: number | null) =>
        formIdRef.current === id && getFormActor() === actor;
      if (!stillCurrent(startId)) return;
      const saved = await ensureFormId(record);
      if (!saved) throw new Error('无法取得表单编号');
      activeId = saved.id;
      if (!stillCurrent(saved.id)) return;
      let confirmedRevision = revisionRef.current;
      if (!saved.created) {
        const write = (lockToken?: string) =>
          fetch(`${API_BASE_URL}/api/forms/draft`, {
            method: 'POST',
            headers: formWriteHeaders(),
            body: JSON.stringify({
              formId: saved.id,
              fields: record.fields,
              timestamp: record.timestamp,
              clientMutationId: record.clientMutationId,
              lockToken,
              baseRevision: record.revision,
            }),
          });
        let result = await write(await ensureLockToken(saved.id));
        if (result.status === 423 && stillCurrent(saved.id)) {
          const newLock = await acquireLock(saved.id, actor);
          if (newLock.ok && stillCurrent(saved.id)) {
            setCurrentLockToken(newLock.token);
            result = await write(newLock.token);
          }
        }
        if (result.status === 409 || result.status === 423) {
          if (stillCurrent(saved.id)) {
            dispatch(setPendingSync(true));
            if (result.status === 409) {
              // RT-02：不再只弹警告——拉取服务器最新版本，打开「比较合并」弹窗
              message.destroy('draft-sync-conflict');
              await presentConflict();
            } else {
              message.warning({
                key: 'draft-sync-conflict',
                content: '编辑锁不可用，修改保留在本地。',
                duration: 0,
              });
            }
          }
          return;
        }
        if (!result.ok) throw new Error(`HTTP ${result.status}`);
        confirmedRevision = (await result.json()).revision;
      }
      const confirmedIds = pending
        .filter((item) => item.id !== undefined && (!retry || item.timestamp <= retry.timestamp))
        .map((item) => item.id!);
      await clearOfflinePending(confirmedIds).catch(() => undefined);
      if (!stillCurrent(saved.id)) return;
      if (typeof confirmedRevision === 'number') {
        revisionRef.current = confirmedRevision;
        dispatch(setRevision(confirmedRevision));
      }
      message.destroy('draft-sync-conflict');
      const unchanged = fieldsRef.current === snapshot && !retry;
      dispatch(setLastSyncTime(Date.now()));
      dispatch(setPendingSync(!unchanged));
      if (unchanged) await saveDraftFull(snapshot, true, draftMeta());
      else await persistDraft(fieldsRef.current);
    } catch {
      if (failedAttempt) {
        await queueOfflineSync({ ...failedAttempt, attempted: true }).catch(() => undefined);
      }
      if (formIdRef.current === activeId) dispatch(setPendingSync(true));
    } finally {
      syncInProgress.current = false;
      setSyncing(false);
    }
  }, [dispatch, draftMeta, ensureFormId, ensureLockToken, persistDraft, presentConflict]);

  useEffect(() => {
    const handleOnline = () => {
      dispatch(setOffline(false));
      lastOfflineSnapshot.current = undefined;
      void flushOfflineSync();
    };
    const handleOffline = () => {
      dispatch(setOffline(true));
      message.warning('网络已断开，编辑将保存到本地，恢复后自动补传');
      void saveLocalChanges();
    };
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    dispatch(setOffline(!navigator.onLine));
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [dispatch, flushOfflineSync, saveLocalChanges]);

  useEffect(() => {
    autoSaveTimer.current = setInterval(() => {
      if (navigator.onLine) void flushOfflineSync();
      else void saveLocalChanges();
    }, AUTO_SAVE_INTERVAL);
    return () => {
      if (autoSaveTimer.current) clearInterval(autoSaveTimer.current);
    };
  }, [flushOfflineSync, saveLocalChanges]);

  useEffect(() => {
    const timer = setTimeout(() => void saveLocalChanges(), 300);
    return () => clearTimeout(timer);
  }, [fields, saveLocalChanges]);

  // RT-02：继续编辑后允许再次自动同步/再次弹出比较合并
  useEffect(() => {
    conflictSkippedRef.current = false;
  }, [fields]);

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

    try {
      const plainFields = JSON.parse(JSON.stringify(fields));
      const currentFormId = formIdRef.current;
      const payload = {
        name: formInfo.name,
        dslJson: { fields: plainFields },
        clientMutationId: createClientMutationId(),
      };
      let response: Response;
      let lockToken: string | undefined;
      if (currentFormId === null) {
        response = await fetch(`${API_BASE_URL}/api/forms`, {
          method: 'POST',
          headers: formWriteHeaders(),
          body: JSON.stringify(payload),
        });
      } else {
        // R02：已有表单走 PUT（带编辑锁 + baseRevision），不再 POST 新建一份
        // 已有锁须交由服务端校验，不能在保存前重新取锁覆盖管理员的强制解锁。
        lockToken = getLockToken();
        if (!lockToken) {
          const actor = getFormActor();
          const lock = await acquireLock(currentFormId, actor);
          if (actor !== getFormActor() || currentFormId !== formIdRef.current) {
            message.warning('身份或表单已切换，请再次保存');
            return;
          }
          if (!lock.ok || !lock.token) {
            message.warning(
              lock.status === 409 || lock.status === 423
                ? '表单仍被占用，修改保留在本地。请等待原编辑者释放后再保存'
                : '暂时无法获取编辑锁，请检查后端连接后再保存',
            );
            return;
          }
          lockToken = lock.token;
          setCurrentLockToken(lockToken);
        }
        message.destroy('draft-sync-conflict');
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

      if (response.status === 403) {
        message.error('当前账号无修改权限，请切换到表单创建者或管理员后再保存');
        return;
      }
      if (response.status === 423) {
        if (lockToken && getLockToken() === lockToken) setCurrentLockToken(undefined);
        message.error('保存被拒：编辑锁已失效，请确认修改后再次保存以重新取锁');
        return;
      }
      if (response.status === 409) {
        // RT-02：手动保存遇到版本冲突 → 打开「比较合并」弹窗（采用服务器 / 另存副本 / 合并保存）
        void presentConflict();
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
      message.destroy('draft-sync-conflict');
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
        <Tooltip title={isOffline ? '离线模式，编辑将保存到本地' : '在线模式，14 秒自动同步'}>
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
          disabled={!canUndo}
          onClick={() => dispatch(undo())}
        />
        <Button
          size="small"
          icon={<RedoOutlined />}
          title="重做 (Ctrl+Y)"
          disabled={!canRedo}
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

      <ConflictMergeModal
        open={conflict !== null}
        localFields={fields}
        localRevision={revision}
        server={conflict}
        onClose={handleConflictClose}
        onAdoptServer={handleAdoptServer}
        onSaveMerged={handleSaveMerged}
        onSaveCopy={handleSaveCopy}
      />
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
