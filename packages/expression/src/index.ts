/**
 * 表达式模块：把 "days > 7" 这类字符串解析成语法树再求值，**不使用 eval / new Function**。
 *
 * 支持：
 * - 比较（> >= < <= == !=）、逻辑（&& || !）、四则（+ - * / %）、括号
 * - 字段引用（支持 a.b 点路径）；未知字段求值为 undefined
 * - 内置函数：dateDiff(a, b)、len(x)、days(x)、now()
 *
 * 解析失败抛 ExpressionError；规则引擎这类地方请用 safeEvaluate，不要让它把页面炸掉。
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

export class ExpressionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ExpressionError';
  }
}

type Token =
  | { kind: 'number'; value: number }
  | { kind: 'string'; value: string }
  | { kind: 'ident'; value: string }
  | { kind: 'op'; value: string }
  | { kind: 'eof' };

const OPERATORS = [
  '||',
  '&&',
  '==',
  '!=',
  '>=',
  '<=',
  '>',
  '<',
  '+',
  '-',
  '*',
  '/',
  '%',
  '!',
  '(',
  ')',
  ',',
];

function tokenize(source: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;

  while (i < source.length) {
    const char = source[i];
    if (char === undefined) break;

    if (/\s/.test(char)) {
      i += 1;
      continue;
    }

    if (/[0-9]/.test(char) || (char === '.' && /[0-9]/.test(source[i + 1] ?? ''))) {
      const match = /^\d*\.?\d+/.exec(source.slice(i));
      if (!match) throw new ExpressionError(`无法解析数字：${source.slice(i, i + 8)}`);
      tokens.push({ kind: 'number', value: Number(match[0]) });
      i += match[0].length;
      continue;
    }

    if (char === '"' || char === "'") {
      const quote = char;
      let value = '';
      i += 1;
      while (i < source.length && source[i] !== quote) {
        if (source[i] === '\\' && i + 1 < source.length) {
          i += 1;
          value += source[i] ?? '';
        } else {
          value += source[i] ?? '';
        }
        i += 1;
      }
      if (source[i] !== quote) throw new ExpressionError('字符串没有闭合');
      i += 1;
      tokens.push({ kind: 'string', value });
      continue;
    }

    const identMatch = /^[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*/.exec(source.slice(i));
    if (identMatch) {
      tokens.push({ kind: 'ident', value: identMatch[0] });
      i += identMatch[0].length;
      continue;
    }

    const op = OPERATORS.find((candidate) => source.startsWith(candidate, i));
    if (op) {
      tokens.push({ kind: 'op', value: op });
      i += op.length;
      continue;
    }

    throw new ExpressionError(`无法识别的字符：${char}`);
  }

  tokens.push({ kind: 'eof' });
  return tokens;
}

/** 返回表达式中引用的顶层字段名，忽略字面量和函数名。 */
export function getExpressionReferences(source: string): string[] {
  const tokens = tokenize(source);
  const references = new Set<string>();
  tokens.forEach((token, index) => {
    if (token.kind !== 'ident' || token.value === 'true' || token.value === 'false') return;
    const next = tokens[index + 1];
    if (next?.kind === 'op' && next.value === '(') return;
    references.add(token.value.split('.', 1)[0]!);
  });
  return [...references];
}

const BUILT_INS: Record<string, (...args: unknown[]) => unknown> = {
  dateDiff: (a, b) => {
    const start = Date.parse(String(a ?? ''));
    const end = Date.parse(String(b ?? ''));
    if (Number.isNaN(start) || Number.isNaN(end)) return undefined;
    return Math.round((end - start) / 86400000);
  },
  days: (value) => {
    const num = Number(value);
    return Number.isNaN(num) ? undefined : num;
  },
  len: (value) => {
    if (typeof value === 'string' || Array.isArray(value)) return value.length;
    return undefined;
  },
  now: () => new Date().toISOString(),
};

function isTruthy(value: unknown): boolean {
  return Boolean(value);
}

function looseEquals(left: unknown, right: unknown): boolean {
  if (typeof left === typeof right) return left === right;
  if (left === null || right === null || left === undefined || right === undefined) {
    return left === right;
  }
  if (typeof left === 'number' && typeof right === 'string') return left === Number(right);
  if (typeof right === 'number' && typeof left === 'string') return right === Number(left);
  return false;
}

function readPath(context: ExpressionContext, path: string): unknown {
  const segments = path.split('.');
  let current: unknown = context;
  for (const segment of segments) {
    if (current === null || typeof current !== 'object') return undefined;
    // 只认自有属性：避免 constructor / __proto__ 这类原型链上的东西被当成字段
    if (!Object.prototype.hasOwnProperty.call(current, segment)) return undefined;
    current = (current as Record<string, unknown>)[segment];
  }
  return current;
}

class Parser {
  private index = 0;

  constructor(private readonly tokens: Token[]) {}

  private peek(): Token {
    return this.tokens[this.index] ?? { kind: 'eof' };
  }

  private next(): Token {
    const token = this.peek();
    this.index += 1;
    return token;
  }

  private matchOp(...values: string[]): string | undefined {
    const token = this.peek();
    if (token.kind === 'op' && values.includes(token.value)) {
      this.index += 1;
      return token.value;
    }
    return undefined;
  }

  parse(): unknown {
    const value = this.parseOr();
    if (this.peek().kind !== 'eof') throw new ExpressionError('表达式结尾有多余内容');
    return value;
  }

  private parseOr(): unknown {
    let left = this.parseAnd();
    while (this.matchOp('||')) {
      const right = this.parseAnd();
      left = isTruthy(left) || isTruthy(right);
    }
    return left;
  }

  private parseAnd(): unknown {
    let left = this.parseEquality();
    while (this.matchOp('&&')) {
      const right = this.parseEquality();
      left = isTruthy(left) && isTruthy(right);
    }
    return left;
  }

  private parseEquality(): unknown {
    let left = this.parseComparison();
    for (;;) {
      const op = this.matchOp('==', '!=');
      if (!op) return left;
      const right = this.parseComparison();
      left = op === '==' ? looseEquals(left, right) : !looseEquals(left, right);
    }
  }

  private parseComparison(): unknown {
    let left = this.parseAdditive();
    for (;;) {
      const op = this.matchOp('>', '>=', '<', '<=');
      if (!op) return left;
      const right = this.parseAdditive();
      left = compare(op, left, right);
    }
  }

  private parseAdditive(): unknown {
    let left = this.parseMultiplicative();
    for (;;) {
      const op = this.matchOp('+', '-');
      if (!op) return left;
      const right = this.parseMultiplicative();
      left = op === '+' ? add(left, right) : Number(left) - Number(right);
    }
  }

  private parseMultiplicative(): unknown {
    let left = this.parseUnary();
    for (;;) {
      const op = this.matchOp('*', '/', '%');
      if (!op) return left;
      const right = this.parseUnary();
      if (op === '*') left = Number(left) * Number(right);
      else if (op === '/') left = Number(left) / Number(right);
      else left = Number(left) % Number(right);
    }
  }

  private parseUnary(): unknown {
    const op = this.matchOp('!', '-', '+');
    if (op === '!') return !isTruthy(this.parseUnary());
    if (op === '-') return -Number(this.parseUnary());
    if (op === '+') return Number(this.parseUnary());
    return this.parsePrimary();
  }

  private parsePrimary(): unknown {
    const token = this.next();

    if (token.kind === 'number' || token.kind === 'string') return token.value;

    if (token.kind === 'ident') {
      if (token.value === 'true') return true;
      if (token.value === 'false') return false;

      if (this.matchOp('(')) {
        const args: unknown[] = [];
        if (!this.matchOp(')')) {
          do {
            args.push(this.parseOr());
          } while (this.matchOp(','));
          if (!this.matchOp(')')) throw new ExpressionError('函数调用缺少右括号');
        }
        if (!Object.hasOwn(BUILT_INS, token.value)) {
          throw new ExpressionError(`未知函数：${token.value}`);
        }
        const fn = BUILT_INS[token.value]!;
        return fn(...args);
      }

      const context = this.context;
      if (!context) throw new ExpressionError('缺少求值上下文');
      return readPath(context, token.value);
    }

    if (token.kind === 'op' && token.value === '(') {
      const value = this.parseOr();
      if (!this.matchOp(')')) throw new ExpressionError('括号没有闭合');
      return value;
    }

    throw new ExpressionError(`意外的标记：${token.kind === 'op' ? token.value : token.kind}`);
  }

  /** 由 evaluate 注入，供标识符解析使用 */
  context: ExpressionContext | undefined;
}

function add(left: unknown, right: unknown): unknown {
  if (typeof left === 'string' || typeof right === 'string') {
    return `${String(left ?? '')}${String(right ?? '')}`;
  }
  return Number(left) + Number(right);
}

function compare(op: string, left: unknown, right: unknown): boolean {
  const leftNumber = typeof left === 'number' ? left : Number(left);
  const rightNumber = typeof right === 'number' ? right : Number(right);

  if (!Number.isNaN(leftNumber) && !Number.isNaN(rightNumber) && left !== null && right !== null) {
    if (op === '>') return leftNumber > rightNumber;
    if (op === '>=') return leftNumber >= rightNumber;
    if (op === '<') return leftNumber < rightNumber;
    return leftNumber <= rightNumber;
  }

  const a = String(left ?? '');
  const b = String(right ?? '');
  if (op === '>') return a > b;
  if (op === '>=') return a >= b;
  if (op === '<') return a < b;
  return a <= b;
}

/** 对表达式求值；语法或函数错误抛 ExpressionError */
export function evaluate(source: string, context: ExpressionContext = {}): unknown {
  const parser = new Parser(tokenize(source));
  parser.context = context;
  return parser.parse();
}

/** 不会抛错的版本：出错时返回 fallback（规则引擎、渲染过程用这个） */
export function safeEvaluate(
  source: string,
  context: ExpressionContext = {},
  fallback: unknown = false,
): unknown {
  try {
    return evaluate(source, context);
  } catch {
    return fallback;
  }
}
