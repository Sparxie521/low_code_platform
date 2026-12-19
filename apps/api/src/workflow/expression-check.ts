/**
 * 表达式安全校验（NFT-01）：保存 / 发布前先做静态检查，只放行
 * 算术、比较、逻辑运算、字符串/数字字面量和白名单函数（dateDiff / days / len / now）。
 * 拒绝脚本调用、系统对象访问和原型链访问；求值仍由 packages/expression 的语法树求值器完成，不使用 eval。
 */

const ALLOWED_FUNCTIONS = new Set(['dateDiff', 'days', 'len', 'now']);

const BANNED_IDENTIFIERS = new Set([
  'eval',
  'Function',
  'constructor',
  'prototype',
  '__proto__',
  'this',
  'window',
  'document',
  'globalThis',
  'global',
  'process',
  'require',
  'import',
  'alert',
  'confirm',
  'prompt',
  'fetch',
  'XMLHttpRequest',
  'setTimeout',
  'setInterval',
  'localStorage',
  'sessionStorage',
  'cookie',
  'location',
]);

const ALLOWED_CHAR = /^[\w\s.+\-*/%()<>=!&|,?:'"]+$/;

/** 返回 undefined 表示通过；否则返回可读的错误原因 */
export function validateExpression(source: string | undefined): string | undefined {
  if (typeof source !== 'string' || !source.trim()) return '表达式为空';
  if (source.length > 300) return '表达式过长（超过 300 字符）';
  if (!ALLOWED_CHAR.test(source)) {
    return '表达式包含不允许的字符（只允许算术 / 比较 / 逻辑运算和字段引用）';
  }

  // 去掉允许的二元运算符后不应再有单独的 '='（拒绝赋值）
  const withoutOps = source.replace(/===|!==|==|!=|>=|<=|&&|\|\|/g, ' ').replace(/[!<>]/g, ' ');
  if (/(^|[^=])=/.test(withoutOps)) {
    return '表达式不能包含赋值操作';
  }

  // 括号配对
  let depth = 0;
  for (const ch of source) {
    if (ch === '(') depth += 1;
    if (ch === ')') depth -= 1;
    if (depth < 0) return '括号不匹配';
  }
  if (depth !== 0) return '括号不匹配';

  // 标识符检查
  const identifiers = source.match(/[A-Za-z_$][\w$]*/g) ?? [];
  for (const name of identifiers) {
    if (BANNED_IDENTIFIERS.has(name)) return `不允许访问 ${name}`;
    const after = source.slice(source.indexOf(name) + name.length).trimStart();
    if (after.startsWith('(')) {
      if (!ALLOWED_FUNCTIONS.has(name)) return `不支持的函数 ${name}()`;
    } else if (name.includes('$') && BANNED_IDENTIFIERS.has(name)) {
      return `不允许访问 ${name}`;
    }
  }

  // 前缀 / 后缀运算符不能残缺：末尾不能是二元运算符
  if (/[+\-*/%<>=!&|,?:]\s*$/.test(source)) {
    return '表达式不完整（末尾缺少操作数）';
  }
  return undefined;
}

/** 校验并返回错误列表（用于 form.rules.when 这类条件表达式） */
export function validateCondition(expression: string | undefined): string | undefined {
  if (typeof expression !== 'string' || !expression.trim()) return '条件为空';
  return validateExpression(expression);
}
