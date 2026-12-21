import { createSlice } from '@reduxjs/toolkit';
import type { PayloadAction } from '@reduxjs/toolkit';
import type { DesignerState, FormMaterial, MaterialNode, DslError } from '../types/designer';
import {
  findNode,
  removeNode,
  updateNode,
  generateCopyName,
  withDefaultMaterialProps,
} from '../utils/tree';
import { pushHistory, resetMergeKey } from '../utils/history';

export const DEFAULT_MATERIALS: FormMaterial[] = [
  {
    type: 'input',
    title: '单行文本',
    icon: 'EditOutlined',
    defaultProps: { placeholder: '请输入' },
    propsSchema: {
      placeholder: { type: 'string', title: '占位符' },
      maxLength: { type: 'number', title: '最大长度', minimum: 0 },
      disabled: { type: 'boolean', title: '禁用' },
    },
  },
  {
    type: 'textarea',
    title: '多行文本',
    icon: 'AlignLeftOutlined',
    defaultProps: { rows: 4, placeholder: '请输入' },
    propsSchema: {
      placeholder: { type: 'string', title: '占位符' },
      rows: { type: 'number', title: '行数', minimum: 1, maximum: 10 },
    },
  },
  {
    type: 'number',
    title: '数字输入',
    icon: 'NumberOutlined',
    defaultProps: { min: 0 },
    propsSchema: {
      min: { type: 'number', title: '最小值' },
      max: { type: 'number', title: '最大值' },
      step: { type: 'number', title: '步长' },
    },
  },
  {
    type: 'select',
    title: '下拉选择',
    icon: 'DownSquareOutlined',
    defaultProps: { options: [{ label: '选项1', value: '1' }] },
    propsSchema: { placeholder: { type: 'string', title: '占位符' } },
  },
  {
    type: 'radio',
    title: '单选框',
    icon: 'CheckCircleOutlined',
    defaultProps: { options: [{ label: '男', value: 'm' }] },
    propsSchema: {},
  },
  {
    type: 'checkbox',
    title: '多选框',
    icon: 'CheckSquareOutlined',
    defaultProps: { options: [{ label: 'A', value: 'a' }] },
    propsSchema: {},
  },
  { type: 'date', title: '日期选择', icon: 'CalendarOutlined', defaultProps: {}, propsSchema: {} },
  {
    type: 'dateRange',
    title: '日期范围',
    icon: 'FieldTimeOutlined',
    defaultProps: {},
    propsSchema: {},
  },
  {
    type: 'switch',
    title: '开关',
    icon: 'SwapOutlined',
    defaultProps: {},
    propsSchema: { disabled: { type: 'boolean', title: '禁用' } },
  },
  {
    type: 'rate',
    title: '评分',
    icon: 'StarOutlined',
    defaultProps: { max: 5 },
    propsSchema: {
      max: { type: 'number', title: '最高分', minimum: 1, maximum: 10 },
      allowHalf: { type: 'boolean', title: '允许半星' },
    },
  },
  {
    type: 'slider',
    title: '滑块',
    icon: 'SlidersOutlined',
    defaultProps: { min: 0, max: 100 },
    propsSchema: {
      min: { type: 'number', title: '最小值' },
      max: { type: 'number', title: '最大值' },
    },
  },
  {
    type: 'upload',
    title: '文件上传',
    icon: 'UploadOutlined',
    defaultProps: { maxCount: 1 },
    propsSchema: { maxCount: { type: 'number', title: '最大数量', minimum: 1 } },
  },
  {
    type: 'group',
    title: '分组容器',
    icon: 'GroupOutlined',
    defaultProps: { title: '分组' },
    isContainer: true,
    propsSchema: { title: { type: 'string', title: '分组标题' } },
  },
  {
    type: 'grid',
    title: '栅格',
    icon: 'GridOutlined',
    defaultProps: { columns: 2 },
    isContainer: true,
    propsSchema: { columns: { type: 'number', title: '列数', minimum: 1, maximum: 4 } },
  },
];

const initialState: DesignerState = {
  fields: [],
  selectedId: null,
  history: [[]],
  historyIndex: 0,
  clipboard: null,
  lastValidFields: [],
  dslText: '',
  dslError: null,
  isOffline: false,
  lastSyncTime: null,
  pendingSync: false,
  revision: null,
  formId: null,
};

// 递归复制并替换节点ID
const cloneNodeWithNewId = (node: MaterialNode): MaterialNode => {
  const newId = `${node.type}_${Date.now()}_${Math.floor(Math.random() * 1000)}`;
  const cloned: MaterialNode = JSON.parse(JSON.stringify(node));
  cloned.id = newId;
  cloned.name = newId;
  if (cloned.children) {
    cloned.children = cloned.children.map(cloneNodeWithNewId);
  }
  return cloned;
};

/** 更新 lastValidFields 快照 */
function updateLastValid(state: DesignerState) {
  state.lastValidFields = JSON.parse(JSON.stringify(state.fields));
}

const designerSlice = createSlice({
  name: 'designer',
  initialState,
  reducers: {
    addField: (state, action: PayloadAction<{ node: MaterialNode; parentId?: string }>) => {
      const { node, parentId } = action.payload;
      if (parentId) {
        state.fields = updateNode(state.fields, parentId, {
          children: [...(findNode(state.fields, parentId)?.children || []), node],
        });
      } else {
        state.fields.push(node);
      }
      state.selectedId = node.id;
      pushHistory(state);
      updateLastValid(state);
    },
    updateField: (
      state,
      action: PayloadAction<{
        id: string;
        changes: Partial<MaterialNode>;
        merge?: boolean;
        mergeKey?: string;
      }>,
    ) => {
      const { id, changes, merge, mergeKey } = action.payload;
      state.fields = updateNode(state.fields, id, changes);
      if (!merge) {
        pushHistory(state);
        updateLastValid(state);
      } else {
        // 属性编辑时支持命令合并
        pushHistory(state, mergeKey ?? `${id}:${Object.keys(changes).join(',')}`);
        updateLastValid(state);
      }
    },
    deleteField: (state, action: PayloadAction<string>) => {
      state.fields = removeNode(state.fields, action.payload);
      if (state.selectedId === action.payload) state.selectedId = null;
      pushHistory(state);
      updateLastValid(state);
    },
    copyField: (state, action: PayloadAction<string>) => {
      const field = findNode(state.fields, action.payload);
      if (field) {
        state.clipboard = JSON.parse(JSON.stringify(field));
      }
    },
    pasteField: (state) => {
      if (state.clipboard) {
        const cloned = cloneNodeWithNewId(state.clipboard);
        cloned.label = `${state.clipboard.label} (副本)`;
        cloned.name = generateCopyName(state.clipboard.name, state.fields);

        state.fields.push(cloned);
        state.selectedId = cloned.id;
        pushHistory(state);
        updateLastValid(state);
      }
    },
    moveField: (state, action: PayloadAction<{ oldIndex: number; newIndex: number }>) => {
      const { oldIndex, newIndex } = action.payload;
      const [moved] = state.fields.splice(oldIndex, 1);
      if (!moved) return;
      state.fields.splice(newIndex, 0, moved);
      pushHistory(state);
      updateLastValid(state);
    },
    /**
     * 按 id 重排（拖拽结束后以 DOM 实际顺序为准，避免 oldIndex/newIndex 语义差异
     * 导致画布顺序与 Redux 状态不一致）
     */
    reorderFields: (state, action: PayloadAction<string[]>) => {
      const order = action.payload;
      if (order.length !== state.fields.length) return;
      const byId = new Map(state.fields.map((field) => [field.id, field]));
      const next = order.map((id) => byId.get(id));
      if (next.some((field) => !field)) return;
      const reordered = next as typeof state.fields;
      if (reordered.every((field, index) => field.id === state.fields[index]?.id)) return;
      state.fields = reordered;
      pushHistory(state);
      updateLastValid(state);
    },
    /** 发布成功后清空撤销/重做双栈 */
    clearHistory: (state) => {
      state.history = [JSON.parse(JSON.stringify(state.fields)) as MaterialNode[]];
      state.historyIndex = 0;
      resetMergeKey();
    },
    setSelectedId: (state, action: PayloadAction<string | null>) => {
      state.selectedId = action.payload;
    },
    clearCanvas: (state) => {
      state.fields = [];
      state.selectedId = null;
      resetMergeKey();
      pushHistory(state);
      updateLastValid(state);
    },
    loadFields: (state, action: PayloadAction<MaterialNode[]>) => {
      state.fields = withDefaultMaterialProps(action.payload);
      state.selectedId = null;
      resetMergeKey();
      pushHistory(state);
      updateLastValid(state);
    },
    openDraft: (
      state,
      action: PayloadAction<{
        fields: MaterialNode[];
        formId: number;
        revision: number;
      }>,
    ) => {
      const { formId, revision } = action.payload;
      const fields = withDefaultMaterialProps(action.payload.fields);
      state.fields = fields;
      state.formId = formId;
      state.revision = revision;
      state.history = [fields];
      state.historyIndex = 0;
      state.clipboard = null;
      state.selectedId = null;
      state.dslError = null;
      state.dslText = '';
      state.pendingSync = false;
      resetMergeKey();
      updateLastValid(state);
    },
    undo: (state) => {
      if (state.historyIndex > 0) {
        resetMergeKey();
        state.historyIndex--;
        state.fields = JSON.parse(JSON.stringify(state.history[state.historyIndex]));
        updateLastValid(state);
      }
    },
    redo: (state) => {
      if (state.historyIndex < state.history.length - 1) {
        resetMergeKey();
        state.historyIndex++;
        state.fields = JSON.parse(JSON.stringify(state.history[state.historyIndex]));
        updateLastValid(state);
      }
    },
    /** 设置 DSL 源码文本 */
    setDslText: (state, action: PayloadAction<string>) => {
      state.dslText = action.payload;
      state.dslError = null;
    },
    /** 设置 DSL 解析错误 */
    setDslError: (state, action: PayloadAction<DslError | null>) => {
      state.dslError = action.payload;
    },
    /** 从 DSL 恢复字段（合法时调用） */
    applyDsl: (state, action: PayloadAction<MaterialNode[]>) => {
      state.fields = withDefaultMaterialProps(action.payload);
      state.selectedId = null;
      state.dslError = null;
      resetMergeKey();
      pushHistory(state);
      updateLastValid(state);
    },
    /** 恢复到最后有效画布（非法 DSL 时调用） */
    restoreLastValid: (state) => {
      if (state.lastValidFields) {
        state.fields = JSON.parse(JSON.stringify(state.lastValidFields));
        state.dslError = null;
      }
    },
    /** 设置离线状态 */
    setOffline: (state, action: PayloadAction<boolean>) => {
      state.isOffline = action.payload;
    },
    /** 设置最后同步时间 */
    setLastSyncTime: (state, action: PayloadAction<number>) => {
      state.lastSyncTime = action.payload;
    },
    /** 设置待同步标记 */
    setPendingSync: (state, action: PayloadAction<boolean>) => {
      state.pendingSync = action.payload;
    },
    /** 强制拆分历史合并（失焦/保存时调用） */
    breakHistoryMerge: () => {
      resetMergeKey();
    },
    /** 记录服务端回执的 revision（保存/自动同步成功后调用） */
    setRevision: (state, action: PayloadAction<number | null>) => {
      state.revision = action.payload;
    },
    /** 记录服务端表单 id（保存/回读/首次创建回执） */
    setFormId: (state, action: PayloadAction<number | null>) => {
      state.formId = action.payload;
    },
  },
});

export const {
  addField,
  updateField,
  deleteField,
  copyField,
  pasteField,
  moveField,
  reorderFields,
  clearHistory,
  setSelectedId,
  clearCanvas,
  loadFields,
  openDraft,
  undo,
  redo,
  setDslText,
  setDslError,
  applyDsl,
  restoreLastValid,
  setOffline,
  setLastSyncTime,
  setPendingSync,
  breakHistoryMerge,
  setRevision,
  setFormId,
} = designerSlice.actions;

export default designerSlice.reducer;
