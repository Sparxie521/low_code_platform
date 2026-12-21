/**
 * IndexedDB 草稿持久化 + 离线编辑 + 自动补传
 * 用于 V06~V10：在线 20s 自动保存、断网编辑、恢复补传、强制终止保护
 */

const DB_NAME = 'form_designer_db';
const DB_VERSION = 1;
const STORE_DRAFT = 'draft';
const STORE_PENDING = 'pending_sync';

let db: IDBDatabase | null = null;

function openDB(): Promise<IDBDatabase> {
  if (db) return Promise.resolve(db);
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const d = req.result;
      if (!d.objectStoreNames.contains(STORE_DRAFT)) {
        d.createObjectStore(STORE_DRAFT, { keyPath: 'id' });
      }
      if (!d.objectStoreNames.contains(STORE_PENDING)) {
        d.createObjectStore(STORE_PENDING, { keyPath: 'id', autoIncrement: true });
      }
    };
    req.onsuccess = () => {
      db = req.result;
      resolve(db);
    };
    req.onerror = () => reject(req.error);
  });
}

async function getStore(name: string, mode: IDBTransactionMode): Promise<IDBObjectStore> {
  const d = await openDB();
  return d.transaction(name, mode).objectStore(name);
}

export interface DraftMeta {
  formId?: number | null;
  revision?: number | null;
  name?: string;
  description?: string;
}

export interface DraftRecord extends DraftMeta {
  id: string;
  fields: unknown[];
  timestamp: number;
  synced: boolean;
}

export interface PendingSyncRecord extends Pick<DraftMeta, 'formId' | 'revision' | 'name'> {
  id?: number;
  fields: unknown[];
  timestamp: number;
  localSeq: number;
  /** 幂等键：补传重试必须复用同一个，服务端按键去重（V10） */
  clientMutationId: string;
  actor?: string;
  attempted?: boolean;
}

/** 保存草稿到 IndexedDB */
export async function saveDraftToIDB(
  fields: unknown[],
  synced = false,
  meta: DraftMeta = {},
): Promise<void> {
  const store = await getStore(STORE_DRAFT, 'readwrite');
  await new Promise<void>((resolve, reject) => {
    const req = store.put({
      id: 'current',
      fields,
      timestamp: Date.now(),
      synced,
      ...meta,
    });
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}

/** 从 IndexedDB 读取草稿 */
export async function loadDraftFromIDB(): Promise<DraftRecord | null> {
  const store = await getStore(STORE_DRAFT, 'readonly');
  return new Promise((resolve, reject) => {
    const req = store.get('current');
    req.onsuccess = () => resolve(req.result ?? null);
    req.onerror = () => reject(req.error);
  });
}

/** 清除 IndexedDB 草稿 */
export async function clearDraftFromIDB(): Promise<void> {
  const store = await getStore(STORE_DRAFT, 'readwrite');
  await new Promise<void>((resolve, reject) => {
    const req = store.delete('current');
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}

/** 添加待同步记录（离线编辑时调用），clientMutationId 由调用方生成并持久化 */
export async function addPendingSync(
  record: Omit<PendingSyncRecord, 'id' | 'localSeq'>,
): Promise<void> {
  const store = await getStore(STORE_PENDING, 'readwrite');
  await new Promise<void>((resolve, reject) => {
    const req = store.add({
      ...record,
      localSeq: record.timestamp,
    });
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}

/** 获取所有待同步记录 */
export async function getPendingSyncs(): Promise<PendingSyncRecord[]> {
  const store = await getStore(STORE_PENDING, 'readonly');
  return new Promise((resolve, reject) => {
    const req = store.getAll();
    req.onsuccess = () => resolve(req.result ?? []);
    req.onerror = () => reject(req.error);
  });
}

/** 清除已同步的待同步记录 */
export async function clearPendingSyncs(ids: number[]): Promise<void> {
  const store = await getStore(STORE_PENDING, 'readwrite');
  await Promise.all(
    ids.map(
      (id) =>
        new Promise<void>((resolve, reject) => {
          const req = store.delete(id);
          req.onsuccess = () => resolve();
          req.onerror = () => reject(req.error);
        }),
    ),
  );
}

/** 检查是否有待同步记录 */
export async function hasPendingSyncs(): Promise<boolean> {
  const records = await getPendingSyncs();
  return records.length > 0;
}
