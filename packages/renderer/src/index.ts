/**
 * 运行时渲染器（第 1 周占位，第 3 周由 E 实现）
 *
 * 输入：表单 DSL；输出：用户真正填写的那张表单（含联动显隐、校验、提交）。
 * 关键约束：运行态和设计态读同一份 DSL，避免"设计器里看着对、跑起来不一样"。
 *
 * 实现顺序（第 3 周）：
 * 1. 按 fields 顺序渲染 6 个基础物料；
 * 2. 订阅 values，用 @lowcode/expression 求 visibleWhen / computed；
 * 3. 必填与格式校验；
 * 4. 提交时产出 { schemaId, values }。
 */

/** 运行态单个字段的状态 */
export interface RuntimeFieldState {
  name: string;
  value: unknown;
  visible: boolean;
  required: boolean;
  error?: string;
}

/** 运行态表单的整体状态 */
export interface RuntimeFormState {
  schemaId: string;
  fields: RuntimeFieldState[];
  dirty: boolean;
}

/**
 * 根据 DSL 构建运行态表单的初始状态。
 * @throws 第 3 周实现前调用会抛错，避免被误当成已完成功能。
 */
export function createRuntimeForm(_schemaId: string): RuntimeFormState {
  throw new Error('运行时渲染器尚未实现：计划第 3 周由 E 交付');
}
