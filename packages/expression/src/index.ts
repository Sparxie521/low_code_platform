/**
 * 表达式模块（第 1 周占位，第 2 周由 A 实现）
 *
 * 设计要点（写在这里，避免后面实现跑偏）：
 * 1. 用 jsep 把字符串解析成语法树，再自己遍历求值——**不允许 eval / new Function**。
 * 2. 支持：比较（> >= < <= == !=）、逻辑（&& || !）、四则运算、括号、字段引用。
 * 3. 内置函数：dateDiff(a, b) 返回相差天数，days(x) / len(x) / now() 等。
 * 4. 未知字段一律求值为 undefined，由调用方决定"不可见 / 校验失败"，不要抛异常。
 *
 * 本次只导出类型与函数清单，保证 monorepo 能编译、CI 能跑。
 */

/** 内置函数清单（与文档、属性面板提示保持一致） */
export const EXPRESSION_FUNCTIONS = ['dateDiff', 'days', 'len', 'now'] as const;

export type ExpressionFunctionName = (typeof EXPRESSION_FUNCTIONS)[number];

/** 求值上下文：字段名 -> 当前值 */
export type ExpressionContext = Record<string, unknown>;

/** 语法树节点（jsep 子集） */
export type ExprNode =
  | { type: 'Literal'; value: string | number | boolean | null }
  | { type: 'Identifier'; name: string }
  | { type: 'UnaryExpression'; operator: '!' | '-' | '+'; argument: ExprNode }
  | { type: 'BinaryExpression'; operator: string; left: ExprNode; right: ExprNode }
  | { type: 'CallExpression'; callee: { type: 'Identifier'; name: string }; arguments: ExprNode[] };

/**
 * 对表达式求值。
 * @throws 第 2 周实现前调用会抛错，避免有人误以为已经可用。
 */
export function evaluate(_source: string, _context: ExpressionContext = {}): unknown {
  throw new Error('表达式求值尚未实现：计划第 2 周由 A 交付（jsep + 自研求值器）');
}
