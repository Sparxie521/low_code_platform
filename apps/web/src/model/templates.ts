import { DSL_SCHEMA_VERSION, type FormSchema } from '@lowcode/dsl-schema';

import { DEVICE_BORROW_SCHEMA } from './examples';

/** 模板库（FT-06）：内置模板只读，自定义模板存浏览器本地 */
export interface FormTemplate {
  id: string;
  name: string;
  description: string;
  schema: FormSchema;
  workflow?: 'leave' | 'expense' | 'equipment';
  builtin?: boolean;
  updatedAt?: string;
}

export interface TemplateDraft {
  name: string;
  description: string;
  schema: FormSchema;
}

/** 本地存储的最小接口，方便单测注入假实现 */
export interface TemplateStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

const STORAGE_KEY = 'lowcode_templates_v1';

// ---------------------------------------------------------------- 内置模板

const LEAVE_SCHEMA: FormSchema = {
  schemaVersion: DSL_SCHEMA_VERSION,
  id: 'template-leave',
  name: '请假申请',
  fields: [
    {
      type: 'select',
      name: 'leaveType',
      label: '请假类型',
      required: true,
      props: {
        options: [
          { label: '事假', value: 'personal' },
          { label: '病假', value: 'sick' },
          { label: '年假', value: 'annual' },
        ],
      },
    },
    { type: 'date', name: 'startDate', label: '开始日期', required: true },
    { type: 'date', name: 'endDate', label: '结束日期', required: true },
    {
      type: 'computed',
      name: 'days',
      label: '请假天数',
      computed: 'dateDiff(startDate, endDate) + 1',
    },
    { type: 'textarea', name: 'reason', label: '请假事由', required: true },
    { type: 'text', name: 'handover', label: '工作交接人', placeholder: '超过 3 天需要填写' },
  ],
  rules: [
    {
      when: 'days > 3',
      target: 'handover',
      effect: 'require',
      description: '请假超过 3 天时，工作交接人必填',
    },
  ],
};

const EXPENSE_SCHEMA: FormSchema = {
  schemaVersion: DSL_SCHEMA_VERSION,
  id: 'template-expense',
  name: '费用报销',
  fields: [
    {
      type: 'select',
      name: 'expenseType',
      label: '费用类型',
      required: true,
      props: {
        options: [
          { label: '差旅费', value: 'travel' },
          { label: '招待费', value: 'hospitality' },
          { label: '办公用品', value: 'office' },
        ],
      },
    },
    {
      type: 'number',
      name: 'amount',
      label: '金额(元)',
      required: true,
      placeholder: '0',
      props: { min: 0 },
    },
    {
      type: 'number',
      name: 'invoices',
      label: '发票张数',
      placeholder: '1',
      props: { min: 0 },
    },
    { type: 'textarea', name: 'reason', label: '报销事由', required: true },
    {
      type: 'text',
      name: 'bigAmountNote',
      label: '大额说明',
      placeholder: '金额 ≥ 5000 元时必填',
    },
    { type: 'userSelect', name: 'payee', label: '收款人' },
  ],
  rules: [
    {
      when: 'amount >= 5000',
      target: 'bigAmountNote',
      effect: 'require',
      description: '金额达到 5000 元时，大额说明必填',
    },
  ],
};

/** 三种业务模板（请假 / 报销 / 设备借用） */
export const BUILTIN_TEMPLATES: FormTemplate[] = [
  {
    id: 'template-leave',
    name: '请假申请',
    description: '请假类型、起止日期、自动计算天数；超过 3 天要求填写工作交接人。',
    schema: LEAVE_SCHEMA,
    workflow: 'leave',
    builtin: true,
  },
  {
    id: 'template-expense',
    name: '费用报销',
    description: '费用类型、金额、发票张数；金额 ≥ 5000 元时要求填写大额说明。',
    schema: EXPENSE_SCHEMA,
    workflow: 'expense',
    builtin: true,
  },
  {
    id: 'template-device-borrow',
    name: '设备借用',
    description: '借用时间、设备类型、单价×数量自动算总价；超过 7 天要求填写延期理由。',
    schema: DEVICE_BORROW_SCHEMA,
    workflow: 'equipment',
    builtin: true,
  },
];

// ---------------------------------------------------------------- 存储读写

function defaultStorage(): TemplateStorage {
  return localStorage;
}

function readCustom(storage: TemplateStorage): FormTemplate[] {
  try {
    const raw = storage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is FormTemplate =>
        Boolean(item) &&
        typeof item === 'object' &&
        typeof (item as FormTemplate).id === 'string' &&
        typeof (item as FormTemplate).name === 'string' &&
        Array.isArray((item as FormTemplate).schema?.fields),
    );
  } catch {
    return [];
  }
}

function writeCustom(storage: TemplateStorage, templates: FormTemplate[]): void {
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(templates));
  } catch {
    // 存储满了就先用内存里的，刷新后丢失（页面上会提示）
  }
}

/** 全部模板：内置 + 自定义（自定义在前，最新的靠前） */
export function listTemplates(storage: TemplateStorage = defaultStorage()): FormTemplate[] {
  return [...readCustom(storage), ...BUILTIN_TEMPLATES];
}

export function getTemplate(
  id: string,
  storage: TemplateStorage = defaultStorage(),
): FormTemplate | undefined {
  return listTemplates(storage).find((template) => template.id === id);
}

function newCustomId(): string {
  return `tpl-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
}

/** 复制任意模板为自定义模板（新 id、新名称） */
export function duplicateTemplate(
  sourceId: string,
  newName?: string,
  storage: TemplateStorage = defaultStorage(),
): FormTemplate | undefined {
  const source = getTemplate(sourceId, storage);
  if (!source) return undefined;

  const custom = readCustom(storage);
  const id = newCustomId();
  const name = (newName ?? `${source.name}（副本）`).trim() || `${source.name}（副本）`;
  const copy: FormTemplate = {
    id,
    name,
    description: source.description,
    workflow: source.workflow,
    schema: {
      ...(JSON.parse(JSON.stringify(source.schema)) as FormSchema),
      id,
      name,
    },
    updatedAt: new Date().toISOString(),
  };
  writeCustom(storage, [copy, ...custom]);
  return copy;
}

/** 新增或更新自定义模板（内置模板不可改） */
export function saveTemplate(
  draft: TemplateDraft,
  id: string | undefined,
  storage: TemplateStorage = defaultStorage(),
): FormTemplate {
  const custom = readCustom(storage);
  const now = new Date().toISOString();
  if (id) {
    const existing = custom.find((template) => template.id === id);
    if (existing) {
      const updated: FormTemplate = {
        ...existing,
        name: draft.name.trim() || existing.name,
        description: draft.description,
        schema: { ...draft.schema, id, name: draft.name.trim() || existing.name },
        updatedAt: now,
      };
      writeCustom(
        storage,
        custom.map((template) => (template.id === id ? updated : template)),
      );
      return updated;
    }
  }
  const newId = id ?? newCustomId();
  const created: FormTemplate = {
    id: newId,
    name: draft.name.trim() || '未命名模板',
    description: draft.description,
    schema: { ...draft.schema, id: newId, name: draft.name.trim() || '未命名模板' },
    updatedAt: now,
  };
  writeCustom(storage, [created, ...custom]);
  return created;
}

/** 改名称 / 改说明（只对自定义模板生效） */
export function renameTemplate(
  id: string,
  patch: { name?: string; description?: string },
  storage: TemplateStorage = defaultStorage(),
): FormTemplate | undefined {
  const custom = readCustom(storage);
  const existing = custom.find((template) => template.id === id);
  if (!existing) return undefined;
  const name = patch.name?.trim() || existing.name;
  const updated: FormTemplate = {
    ...existing,
    name,
    description: patch.description ?? existing.description,
    schema: { ...existing.schema, id, name },
    updatedAt: new Date().toISOString(),
  };
  writeCustom(
    storage,
    custom.map((template) => (template.id === id ? updated : template)),
  );
  return updated;
}

export function deleteTemplate(id: string, storage: TemplateStorage = defaultStorage()): boolean {
  const custom = readCustom(storage);
  if (!custom.some((template) => template.id === id)) return false;
  writeCustom(
    storage,
    custom.filter((template) => template.id !== id),
  );
  return true;
}
