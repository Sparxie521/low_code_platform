const FIELD = /^[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*$/;
const COMPARISON =
  /^([A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*)\s*(>=|<=|===|!==|>|<)\s*(-?\d+(?:\.\d+)?|true|false|'(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*")$/;

export function conditionField(expression: string): string | undefined {
  const text = expression.trim();
  return COMPARISON.exec(text)?.[1] ?? (FIELD.test(text) ? text : undefined);
}

/** 运行发布流程所支持的单一比较或布尔字段条件。 */
export function evaluateCondition(
  expression: string | undefined,
  context: Record<string, unknown>,
): boolean {
  if (!expression) return false;
  const text = expression.trim();
  const match = COMPARISON.exec(text);
  if (!match) return FIELD.test(text) && Boolean(readField(context, text));
  const [, field, operator, literal] = match;
  if (!field || !literal) return false;
  const left = readField(context, field);
  if (left === undefined || left === null) return false;
  const right = /^['"]/.test(literal)
    ? literal.slice(1, -1).replace(/\\(['"\\])/g, '$1')
    : literal === 'true' || literal === 'false'
      ? literal === 'true'
      : Number(literal);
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
      return left === right;
    case '!==':
      return left !== right;
    default:
      return false;
  }
}

function readField(context: Record<string, unknown>, path: string): unknown {
  let current: unknown = context;
  for (const segment of path.split('.')) {
    if (current === null || typeof current !== 'object' || !Object.hasOwn(current, segment))
      return undefined;
    current = (current as Record<string, unknown>)[segment];
  }
  return current;
}
