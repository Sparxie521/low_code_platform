import { evaluate } from '@lowcode/expression';

/**
 * 计算字段求值：表达式出错或算出来是 NaN（比如日期只填了一头）就当没有值。
 * 放在这里是为了能脱离 React 单测。
 */
export function computeValue(
  expression: string | undefined,
  values: Record<string, unknown>,
): unknown {
  if (!expression) return undefined;
  try {
    const result = evaluate(expression, values);
    if (typeof result === 'number' && Number.isNaN(result)) return undefined;
    return result;
  } catch {
    return undefined;
  }
}
