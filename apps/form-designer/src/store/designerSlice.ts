import { createSlice } from '@reduxjs/toolkit';
import type { PayloadAction } from '@reduxjs/toolkit';
import type { DesignerState, FormMaterial, MaterialNode } from '../types/designer';
import { findNode, removeNode, updateNode, generateCopyName } from '../utils/tree';
import { pushHistory } from '../utils/history';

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
    },
    updateField: (
      state,
      action: PayloadAction<{ id: string; changes: Partial<MaterialNode>; merge?: boolean }>,
    ) => {
      const { id, changes, merge } = action.payload;
      state.fields = updateNode(state.fields, id, changes);
      if (!merge) pushHistory(state);
    },
    deleteField: (state, action: PayloadAction<string>) => {
      state.fields = removeNode(state.fields, action.payload);
      if (state.selectedId === action.payload) state.selectedId = null;
      pushHistory(state);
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
      }
    },
    moveField: (state, action: PayloadAction<{ oldIndex: number; newIndex: number }>) => {
      const { oldIndex, newIndex } = action.payload;
      const [moved] = state.fields.splice(oldIndex, 1);
      state.fields.splice(newIndex, 0, moved);
      pushHistory(state);
    },
    setSelectedId: (state, action: PayloadAction<string | null>) => {
      state.selectedId = action.payload;
    },
    clearCanvas: (state) => {
      state.fields = [];
      state.selectedId = null;
      pushHistory(state);
    },

    loadFields: (state, action: PayloadAction<MaterialNode[]>) => {
      state.fields = action.payload;
      state.selectedId = null;
      pushHistory(state);
    },
    undo: (state) => {
      if (state.historyIndex > 0) {
        state.historyIndex--;
        state.fields = JSON.parse(JSON.stringify(state.history[state.historyIndex]));
      }
    },
    redo: (state) => {
      if (state.historyIndex < state.history.length - 1) {
        state.historyIndex++;
        state.fields = JSON.parse(JSON.stringify(state.history[state.historyIndex]));
      }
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
  setSelectedId,
  clearCanvas,
  loadFields,
  undo,
  redo,
} = designerSlice.actions;

export default designerSlice.reducer;
