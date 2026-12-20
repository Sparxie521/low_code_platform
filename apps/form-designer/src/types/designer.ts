import type { ComponentType } from 'react';

export type FieldOption = { label: string; value: string | number };
export type MaterialProp = string | number | boolean | FieldOption[] | null;
export type MaterialDragItem = Pick<FormMaterial, 'type' | 'title' | 'defaultProps'>;

/** 插件物料自带的运行时渲染组件（用于预览/运行页渲染动态控件） */
export type MaterialRuntimeComponent = ComponentType<{
  node: MaterialNode;
  disabled?: boolean;
  isMobile?: boolean;
}>;

export interface PropSchemaField {
  type: 'string' | 'number' | 'boolean' | 'enum';
  title: string;
  enum?: FieldOption[];
  minimum?: number;
  maximum?: number;
}

export interface FieldRule {
  triggerField: string;
  operator: '>' | '<' | '==' | '!=' | '>=' | '<=';
  value: string | number | boolean;
  action: 'show' | 'hide' | 'required' | 'readonly';
}

export interface MaterialNode {
  id: string;
  type: string;
  name: string;
  label: string;
  props: Record<string, MaterialProp>;
  visibleWhen?: string;
  computed?: string;
  children?: MaterialNode[];
  rules?: FieldRule[];
  /** 独立必填配置（非联动规则触发） */
  required?: boolean;
  /** 最小值（number/slider） */
  min?: number;
  /** 最大值（number/slider） */
  max?: number;
  /** 正则表达式校验（input/textarea） */
  pattern?: string;
  /** 最小长度（input/textarea） */
  minLength?: number;
  /** 最大长度（input/textarea） */
  maxLength?: number;
  /** 默认值（所有字段类型都可能有） */
  defaultValue?: unknown;
}

export interface FormMaterial {
  type: string;
  title: string;
  icon: string;
  defaultProps: Record<string, MaterialProp>;
  propsSchema?: Record<string, PropSchemaField>;
  isContainer?: boolean;
  /** 物料版本，用于插件冲突检测 */
  version?: string;
  /** 插件物料自带运行时组件；内置物料走 FormRenderer 的默认实现 */
  Runtime?: MaterialRuntimeComponent;
}

export interface DesignerState {
  fields: MaterialNode[];
  selectedId: string | null;
  history: MaterialNode[][];
  historyIndex: number;
  clipboard: MaterialNode | null;
  /** 最后有效画布快照（用于非法 DSL 恢复） */
  lastValidFields: MaterialNode[] | null;
  /** 当前 DSL 编辑面板的源码文本 */
  dslText: string;
  /** DSL 解析错误信息 */
  dslError: DslError | null;
  /** 是否离线模式 */
  isOffline: boolean;
  /** 最后同步到服务端的时间戳 */
  lastSyncTime: number | null;
  /** 待补传的本地操作队列 */
  pendingSync: boolean;
  /** 服务端草稿 revision（保存回执返回，用于幂等与 409 版本冲突检测） */
  revision: number | null;
  /** 服务端表单 id（正整数；锁与 draft 都要求真实 id，首次同步前静默创建获得） */
  formId: number | null;
}

export interface DslError {
  line?: number;
  column?: number;
  path?: string;
  /** 可定位到画布中的具体字段（字段结构校验失败时提供） */
  nodeId?: string;
  reason: string;
  suggestion?: string;
}

export interface HistoryEntry {
  fields: MaterialNode[];
  timestamp: number;
  /** 被合并的命令数量 */
  mergedCount?: number;
}
