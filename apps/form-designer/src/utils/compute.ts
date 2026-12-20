/**
 * 安全的表达式求值器 —— 不用 eval
 * 支持：字段引用、算术运算、括号、dateDiff 函数
 *
 * 示例：
 *   "price * count"               → 7200
 *   "dateDiff(period.start, period.end) + 1"  → 11
 *   "(a + b) * 2"                 → 30
 */

export type FormValues = Record<string, unknown>;

/** 从日期值中提取毫秒时间戳 */
function toMs(val: unknown): number | null {
  if (val == null) return null;
  if (val instanceof Date) return val.getTime();
  // dayjs / moment 对象
  const anyVal = val as { valueOf?: () => number; toDate?: () => Date };
  if (typeof anyVal?.valueOf === 'function') return anyVal.valueOf();
  if (typeof anyVal?.toDate === 'function') return anyVal.toDate().getTime();
  if (typeof val === 'string' && val.trim()) {
    const ms = Date.parse(val);
    return isNaN(ms) ? null : ms;
  }
  return null;
}

/** 内置函数 */
const fnTable: Record<string, (args: number[]) => unknown> = {
  /** 两个日期值相差的天数（含两端） */
  dateDiff: (args) => {
    if (args.length < 2) return 0;
    const start = toMs(args[0]);
    const end = toMs(args[1]);
    if (start == null || end == null) return 0;
    return Math.round(Math.abs(end - start) / (24 * 60 * 60 * 1000));
  },
  /** 最大值 */
  max: (args) => (args.length ? Math.max(...args) : 0),
  /** 最小值 */
  min: (args) => (args.length ? Math.min(...args) : 0),
  /** 求和 */
  sum: (args) => args.reduce((a, b) => a + b, 0),
};

/** token 类型 */
type Token =
  | { type: 'num'; value: number }
  | { type: 'ident'; value: string }
  | { type: 'op'; value: string }
  | { type: 'lparen' }
  | { type: 'rparen' }
  | { type: 'comma' };

/** 词法分析 */
function tokenize(src: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  const s = src.replace(/\s+/g, '');

  while (i < s.length) {
    const ch = s.charAt(i);

    if (/[0-9.]/.test(ch)) {
      let j = i;
      while (j < s.length && /[0-9.]/.test(s.charAt(j))) j++;
      tokens.push({ type: 'num', value: parseFloat(s.slice(i, j)) });
      i = j;
      continue;
    }

    if (/[a-zA-Z_]/.test(ch)) {
      let j = i;
      while (j < s.length && /[a-zA-Z0-9_.]/.test(s.charAt(j))) j++;
      tokens.push({ type: 'ident', value: s.slice(i, j) });
      i = j;
      continue;
    }

    if ('+-*/%'.includes(ch)) {
      tokens.push({ type: 'op', value: ch });
      i++;
      continue;
    }

    if (ch === '(') {
      tokens.push({ type: 'lparen' });
      i++;
      continue;
    }
    if (ch === ')') {
      tokens.push({ type: 'rparen' });
      i++;
      continue;
    }
    if (ch === ',') {
      tokens.push({ type: 'comma' });
      i++;
      continue;
    }

    throw new Error(`未知字符: ${ch}`);
  }

  return tokens;
}

/**
 * 递归下降解析器
 * 语法: expr = term (('+'|'-') term)*
 *       term = factor (('*'|'/'|'%') factor)*
 *       factor = number | ident | fn '(' arglist ')' | '(' expr ')' | ('+'|'-') factor
 */
function parse(tokens: Token[], values: FormValues, pos = { i: 0 }): number {
  const peek = () => tokens[pos.i];
  const consume = () => tokens[pos.i++];

  function evalIdent(name: string): number {
    const v = values[name];
    if (typeof v === 'number') return v;
    if (typeof v === 'boolean') return v ? 1 : 0;
    const ms = toMs(v);
    if (ms != null) return ms;
    return 0;
  }

  function parseExpr(): number {
    let left = parseTerm();
    while (
      (peek()?.type === 'op' && (peek() as { value: string }).value === '+') ||
      (peek()?.type === 'op' && (peek() as { value: string }).value === '-')
    ) {
      const op = (consume() as { value: string }).value;
      const right = parseTerm();
      left = op === '+' ? left + right : left - right;
    }
    return left;
  }

  function parseTerm(): number {
    let left = parseFactor();
    while (peek()?.type === 'op' && ['*', '/', '%'].includes((peek() as { value: string }).value)) {
      const op = (consume() as { value: string }).value;
      const right = parseFactor();
      if (op === '*') left = left * right;
      else if (op === '/') left = right === 0 ? 0 : left / right;
      else left = left % right;
    }
    return left;
  }

  function parseFactor(): number {
    const t = peek();
    if (!t) throw new Error('表达式意外结束');

    // 一元正负
    if (t.type === 'op' && (t.value === '+' || t.value === '-')) {
      consume();
      const v = parseFactor();
      return t.value === '-' ? -v : v;
    }

    if (t.type === 'num') {
      consume();
      return t.value;
    }

    if (t.type === 'ident') {
      consume();
      // 函数调用？
      if (peek()?.type === 'lparen') {
        consume(); // (
        const args: number[] = [];
        if (peek()?.type !== 'rparen') {
          args.push(parseExpr());
          while (peek()?.type === 'comma') {
            consume();
            args.push(parseExpr());
          }
        }
        if (peek()?.type === 'rparen') consume();
        const fn = fnTable[t.value];
        if (!fn) throw new Error(`未知函数: ${t.value}`);
        return fn(args) as number;
      }
      // 字段引用（支持 a.b.c 点号访问）
      return evalIdent(t.value);
    }

    if (t.type === 'lparen') {
      consume();
      const v = parseExpr();
      if (peek()?.type === 'rparen') consume();
      return v;
    }

    throw new Error(`意外 token: ${JSON.stringify(t)}`);
  }

  return parseExpr();
}

/** 只做语法检查：返回错误信息，合法则返回 null（值不求，字段引用一律按 0 处理） */
export function validateExpression(expression: string | undefined): string | null {
  if (!expression?.trim()) return null;
  try {
    const tokens = tokenize(expression);
    if (tokens.length === 0) return '表达式为空';
    parse(tokens, {});
    return null;
  } catch (err) {
    return err instanceof Error ? err.message : '表达式无法解析';
  }
}

/** 对外入口：计算表达式，出错返回原值或 0 */
export function evaluate(expression: string | undefined, values: FormValues): number | string {
  if (!expression?.trim()) return '';
  try {
    const tokens = tokenize(expression);
    if (tokens.length === 0) return '';
    const result = parse(tokens, values);
    // 整数去掉 .0
    return Number.isInteger(result) ? result : Math.round(result * 1e10) / 1e10;
  } catch {
    return '';
  }
}
