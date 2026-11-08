/**
 * 表单 / 流程 DSL 共享包（第 1 周占位版）
 *
 * 定位：DSL 是各模块之间的"合同"。设计器产出它，渲染器、流程引擎、代码生成器只认它。
 * 现状：这里只是**骨架 + 草案类型**，用来让 monorepo 先能编译、测试和构建。
 * 第 2 周：A 交付 Schema v1（JSON Schema + Ajv），替换本文件的类型定义，并保证前后端都能引用。
 *
 * 约定：本包不依赖任何框架（不引 React、不引 Nest），只导出纯类型与常量。
 */

/** DSL 结构版本号。任何破坏性改动都必须升版本，并同步改 Ajv Schema。 */
export const DSL_SCHEMA_VERSION = 'v1-draft' as const;

/** 表单字段类型（第 2 周由 6 个基础物料覆盖） */
export type FormFieldType = 'text' | 'textarea' | 'number' | 'select' | 'date' | 'switch';

/** 表单字段定义草案 */
export interface FormFieldSchema {
  /** 物料名，对应 @lowcode/materials 注册的 name */
  type: FormFieldType | string;
  /** 数据键名，提交时作为 payload 的 key */
  name: string;
  label: string;
  required?: boolean;
  placeholder?: string;
  /** 联动：条件表达式为真时才显示（例：days > 7） */
  visibleWhen?: string;
  /** 联动：由其他字段计算得到（例：dateDiff(startDate, endDate)） */
  computed?: string;
  /** 物料私有属性，透传给物料组件 */
  props?: Record<string, unknown>;
}

/** 联动规则的作用 */
export type RuleEffect = 'show' | 'hide' | 'require' | 'optional' | 'readonly' | 'editable';

/**
 * 联动规则：`when` 为真时，对 `target` 字段执行 `effect`。
 * 例：{ when: 'days > 7', target: 'reason', effect: 'require' }
 */
export interface FormRule {
  /** 条件表达式，如 days > 7（由 @lowcode/expression 求值） */
  when: string;
  /** 目标字段 name */
  target: string;
  effect: RuleEffect;
  /** 可读描述，给属性面板和调试用 */
  description?: string;
}

/** 一张表单的 DSL */
export interface FormSchema {
  schemaVersion: string;
  id: string;
  name: string;
  description?: string;
  fields: FormFieldSchema[];
  /** 字段联动规则（第 4 周新增，可选，向后兼容） */
  rules?: FormRule[];
}

/** 流程节点类型：只做常用节点，不追求完整 BPMN 2.0 */
export type FlowNodeType = 'start' | 'approval' | 'countersign' | 'condition' | 'end';

/** 流程图节点草案（画布坐标供 React Flow 使用） */
export interface FlowNodeSchema {
  id: string;
  type: FlowNodeType;
  label: string;
  /** 审批人：用户名 / 角色 / 部门，第 4 周细化 */
  assignees?: string[];
  /** 条件分支节点的判断表达式 */
  condition?: string;
  position?: { x: number; y: number };
  props?: Record<string, unknown>;
}

/** 流程图连线草案 */
export interface FlowEdgeSchema {
  id: string;
  source: string;
  target: string;
  /** 连线上的条件（用于条件分支 / 网关出线） */
  condition?: string;
  label?: string;
}

/** 一条流程的 DSL */
export interface FlowSchema {
  schemaVersion: string;
  id: string;
  name: string;
  nodes: FlowNodeSchema[];
  edges: FlowEdgeSchema[];
}
