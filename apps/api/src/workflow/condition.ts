const FIELD = /^[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*$/;
const COMPARISON =
  /^([A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*)\s*(>=|<=|===|!==|>|<)\s*(-?\d+(?:\.\d+)?|true|false|'(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*")$/;

export function conditionField(expression: string): string | undefined {
  const text = expression.trim();
  return COMPARISON.exec(text)?.[1] ?? (FIELD.test(text) ? text : undefined);
}

/**
 * 极简条件求值：只支持 `<字段> <运算符> <值>`，例：days > 7、value >= 50000、category === "expensive"。
 *
 * 为什么不在后端直接复用 @lowcode/expression：
 * 那个包是 ESM + dist 产物，Nest 用 tsc 编 CJS 时引用会在 dev 阶段多一层构建依赖；
 * 这里先给演示用的最小实现，等 A 的 Schema 包统一编译方式后再替换（已记在 docs/week5-qa.md）。
 */
const OPERATORS = ['>=', '<=', '===', '!==', '>', '<'] as const;

export function evaluateCondition(
  expression: string | undefined,
  context: Record<string, unknown>,
): boolean {
  if (!expression) return false;

  for (const operator of OPERATORS) {
    const index = expression.indexOf(operator);
    if (index <= 0) continue;

    const field = expression.slice(0, index).trim();
    const rawValue = expression.slice(index + operator.length).trim();
    const left = readField(context, field);
    const right = parseLiteral(rawValue);

    switch (operator) {
      case '>':
        return Number(left) > Number(right);
      case '>=':
        return Number(left) >= Number(right);
      case '<':
        return Number(left) < Number(right);
      case '<=':
        return Number(left) <= Number(right);
      case '===':
        return String(left) === String(right);
      case '!==':
        return String(left) !== String(right);
      default:
        return false;
    }
  }

  // 纯布尔字段：visibleWhen 那种写法
  return Boolean(readField(context, expression.trim()));
}

function readField(context: Record<string, unknown>, path: string): unknown {
  const segments = path.split('.');
  let current: unknown = context;
  for (const segment of segments) {
    if (current === null || typeof current !== 'object') return undefined;
    if (!Object.prototype.hasOwnProperty.call(current, segment)) return undefined;
    current = (current as Record<string, unknown>)[segment];
  }
  return current;
}

function parseLiteral(raw: string): string | number | boolean {
  const text = raw.trim();
  if (
    (text.startsWith('"') && text.endsWith('"')) ||
    (text.startsWith("'") && text.endsWith("'"))
  ) {
    return text.slice(1, -1);
  }
  if (text === 'true') return true;
  if (text === 'false') return false;
  const asNumber = Number(text);
  return Number.isNaN(asNumber) ? text : asNumber;
}
