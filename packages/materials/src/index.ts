/**
 * 物料（组件 / 节点）插件协议与注册中心
 *
 * 现状：第 1 周先定"最小可用"的接口草案，第 2 周由 E 与 B 一起定稿，
 *       并补上 6 个基础组件（文本、多行文本、数字、下拉、日期、开关）。
 *
 * 一个物料 = 四样东西：
 * 1. propsSchema：属性面板按它自动生成表单，不为每个组件手写面板；
 * 2. designer / runtime：画布上长什么样、填表时长什么样；
 * 3. codegen：导出 React 工程时输出什么代码；
 * 4. execute：流程节点在引擎里怎么执行（字段类物料留空）。
 */

export type MaterialKind = 'field' | 'node';

export interface MaterialDefinition {
  /** 唯一名，写进 DSL 的 type 字段，例：text、number、approval */
  name: string;
  kind: MaterialKind;
  /** 面板上显示的名，例：单行文本 */
  title: string;
  /** 面板分组，例：基础组件 / 审批节点 */
  group?: string;
  /** 属性面板的字段描述（第 2 周接 JSON Schema + Ajv） */
  propsSchema?: Record<string, unknown>;
  /** 设计态渲染：画布上的占位 / 缩略 */
  designer?: unknown;
  /** 运行态渲染：填表时的真实组件 */
  runtime?: unknown;
  /** 导出代码片段，第 6 周启用 */
  codegen?: unknown;
  /** 流程节点执行逻辑，第 5 周启用 */
  execute?: unknown;
  defaultProps?: Record<string, unknown>;
}

const registry = new Map<string, MaterialDefinition>();

/** 注册一个物料。重名直接报错，避免"到底用了哪个"这种坑。 */
export function registerMaterial(definition: MaterialDefinition): void {
  if (registry.has(definition.name)) {
    throw new Error(`物料重名：${definition.name}`);
  }
  registry.set(definition.name, definition);
}

export function getMaterial(name: string): MaterialDefinition | undefined {
  return registry.get(name);
}

export function listMaterials(kind?: MaterialKind): MaterialDefinition[] {
  const all = Array.from(registry.values());
  return kind ? all.filter((material) => material.kind === kind) : all;
}

/** 仅供测试与热更新使用 */
export function clearMaterials(): void {
  registry.clear();
}
