import { evaluate, getExpressionReferences } from '@lowcode/expression';
import Ajv, { type ErrorObject } from 'ajv';
import { createHash } from 'node:crypto';

import { ApiError, type ErrorDetail } from './api-error';

/**
 * 统一 DSL 校验（张馨悦：共享 Schema / Ajv + 非法输入定位）。
 *
 * 设计要点：
 * 1. 结构校验交给 Ajv，业务规则（重名、悬空连线、网关出口等）单独补充；
 * 2. 每条错误都带 field（字段路径）、line/column（源码行列）和 suggestion；
 * 3. 保存前校验失败直接抛 VALIDATION_ERROR，绝不覆盖上一有效草稿/发布版。
 */

const ajv = new Ajv({ strict: false, allErrors: true, allowUnionTypes: true });

const formSchema = {
  type: 'object',
  required: ['fields'],
  properties: {
    fields: {
      type: 'array',
      items: {
        type: 'object',
        required: ['name', 'type'],
        properties: {
          name: { type: 'string', minLength: 1 },
          type: { type: 'string', minLength: 1 },
          label: { type: 'string' },
          required: { type: 'boolean' },
          children: { type: 'array' },
          props: { type: 'object' },
        },
        additionalProperties: true,
      },
    },
  },
  additionalProperties: true,
};

const flowSchema = {
  type: 'object',
  required: ['nodes', 'edges'],
  properties: {
    nodes: {
      type: 'array',
      items: {
        type: 'object',
        required: ['id', 'type'],
        properties: {
          id: { type: 'string', minLength: 1 },
          type: { type: 'string', minLength: 1 },
          name: { type: 'string' },
          assignees: { type: 'array' },
        },
        additionalProperties: true,
      },
    },
    edges: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          from: { type: 'string' },
          to: { type: 'string' },
          source: { type: 'string' },
          target: { type: 'string' },
          condition: { type: 'string' },
          default: { type: 'boolean' },
        },
        additionalProperties: true,
      },
    },
  },
  additionalProperties: true,
};

const validateFormSchema = ajv.compile(formSchema);
const validateFlowSchema = ajv.compile(flowSchema);

const KEYWORD_TEXT: Record<string, string> = {
  type: '类型不合法',
  required: '缺少必填字段',
  minLength: '不能为空',
  pattern: '格式不匹配',
  additionalProperties: '存在不允许的字段',
  enum: '取值不在允许范围内',
};

interface SourceIndex {
  pointerToOffset: Map<string, number>;
  offsetToLineCol: (offset: number) => { line: number; column: number };
}

/** 给 JSON 源码里的每个 JSON Pointer 记录字符偏移，用于把 Ajv 路径映射成行列。 */
function buildSourceIndex(value: unknown): SourceIndex {
  const text = JSON.stringify(value, null, 2) ?? '';
  const pointerToOffset = new Map<string, number>();
  const lineStarts = [0];
  for (let i = 0; i < text.length; i += 1) {
    if (text[i] === '\n') lineStarts.push(i + 1);
  }

  const offsetToLineCol = (offset: number) => {
    let low = 0;
    let high = lineStarts.length - 1;
    while (low <= high) {
      const mid = Math.floor((low + high) / 2);
      if (lineStarts[mid] <= offset) low = mid + 1;
      else high = mid - 1;
    }
    const lineIndex = Math.max(0, high);
    return { line: lineIndex + 1, column: offset - lineStarts[lineIndex] + 1 };
  };

  let cursor = 0;
  const skipWs = () => {
    while (cursor < text.length && /\s/.test(text[cursor])) cursor += 1;
  };

  const readString = (): string => {
    const start = cursor;
    cursor += 1;
    while (cursor < text.length) {
      if (text[cursor] === '\\') cursor += 2;
      else if (text[cursor] === '"') {
        cursor += 1;
        break;
      } else cursor += 1;
    }
    return JSON.parse(text.slice(start, cursor)) as string;
  };

  const parseValue = (pointer: string) => {
    skipWs();
    pointerToOffset.set(pointer, cursor);
    const ch = text[cursor];
    if (ch === '{') {
      cursor += 1;
      skipWs();
      if (text[cursor] === '}') {
        cursor += 1;
        return;
      }
      while (cursor < text.length) {
        skipWs();
        const key = readString();
        skipWs();
        if (text[cursor] === ':') cursor += 1;
        skipWs();
        parseValue(
          `${pointer}/${key.replace(/~/g, '~0').replace(/\//g, '~1')}`,
        );
        skipWs();
        if (text[cursor] === ',') {
          cursor += 1;
          continue;
        }
        if (text[cursor] === '}') cursor += 1;
        break;
      }
      return;
    }
    if (ch === '[') {
      cursor += 1;
      skipWs();
      if (text[cursor] === ']') {
        cursor += 1;
        return;
      }
      let index = 0;
      while (cursor < text.length) {
        parseValue(`${pointer}/${index}`);
        index += 1;
        skipWs();
        if (text[cursor] === ',') {
          cursor += 1;
          continue;
        }
        if (text[cursor] === ']') cursor += 1;
        break;
      }
      return;
    }
    if (ch === '"') {
      readString();
      return;
    }
    while (cursor < text.length && !/[\s,\]}]/.test(text[cursor])) cursor += 1;
  };

  parseValue('');
  return { pointerToOffset, offsetToLineCol };
}

function pointerToField(pointer: string): string {
  if (!pointer) return '(根对象)';
  const parts = pointer
    .split('/')
    .slice(1)
    .map((p) => p.replace(/~1/g, '/').replace(/~0/g, '~'));
  return parts.reduce((acc, part, index) => {
    if (/^\d+$/.test(part)) return `${acc}[${part}]`;
    return index === 0 ? part : `${acc}.${part}`;
  }, '');
}

function ajvErrorToDetail(error: ErrorObject, index: SourceIndex): ErrorDetail {
  const pointer = error.instancePath || '';
  const field = pointerToField(pointer);
  const offset = index.pointerToOffset.get(pointer);
  const pos = offset === undefined ? undefined : index.offsetToLineCol(offset);
  const keywordText =
    KEYWORD_TEXT[error.keyword] ?? error.message ?? '校验不通过';
  const extra =
    error.keyword === 'required'
      ? `：缺少 ${String((error.params as { missingProperty?: string }).missingProperty ?? '')}`
      : error.keyword === 'type'
        ? `：应为 ${String((error.params as { type?: string }).type ?? '')}`
        : '';
  return {
    field,
    reason: `${keywordText}${extra}`,
    keyword: error.keyword,
    ...(pos ? { line: pos.line, column: pos.column } : {}),
    suggestion: '请按提示修正该字段后重新保存；失败时服务端会保留上一有效版本',
  };
}

export interface DslValidationResult {
  valid: boolean;
  errors: ErrorDetail[];
}

function collectFieldNames(
  fields: unknown[],
  basePath: string,
  errors: ErrorDetail[],
  seen: Set<string>,
) {
  fields.forEach((raw, i) => {
    if (!raw || typeof raw !== 'object') return;
    const field = raw as Record<string, unknown>;
    const path = `${basePath}[${i}]`;
    const name = field.name;
    if (typeof name === 'string' && name.length > 0) {
      if (seen.has(name)) {
        errors.push({
          field: `${path}.name`,
          reason: `字段名 "${name}" 重复，同一表单内必须唯一`,
          keyword: 'uniqueFieldName',
          suggestion: '请修改重复的字段名，避免提交数据互相覆盖',
        });
      }
      seen.add(name);
    }
    if (Array.isArray(field.children)) {
      collectFieldNames(field.children, `${path}.children`, errors, seen);
    }
  });
}

export function validateFormDsl(dsl: unknown): DslValidationResult {
  const errors: ErrorDetail[] = [];
  const index = buildSourceIndex(dsl);
  if (!validateFormSchema(dsl)) {
    for (const error of validateFormSchema.errors ?? [])
      errors.push(ajvErrorToDetail(error, index));
  }
  if (
    dsl &&
    typeof dsl === 'object' &&
    Array.isArray((dsl as { fields?: unknown }).fields)
  ) {
    const fieldNames = new Set<string>();
    collectFieldNames(
      (dsl as { fields: unknown[] }).fields,
      'fields',
      errors,
      fieldNames,
    );
    // R05：computed 表达式保存/发布前做安全校验（只放行算术/比较/逻辑/字段引用/白名单函数）
    collectComputedExpressions(
      (dsl as { fields: unknown[] }).fields,
      '/fields',
      errors,
      index,
      fieldNames,
    );
  }
  return { valid: errors.length === 0, errors };
}

/** R05：computed 静态安全校验（同 apps/api 的 expression-check 规则） */
const COMPUTED_ALLOWED_FUNCTIONS = new Set(['dateDiff', 'days', 'len', 'now']);
const COMPUTED_BANNED_IDENTIFIERS = new Set([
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
const COMPUTED_ALLOWED_CHAR = /^[\w\s.+\-*/%()<>=!&|,?:'"]+$/;

function computedExpressionError(source: string): string | undefined {
  const expr = source.trim();
  if (!expr) return undefined;
  if (expr.length > 300) return '计算表达式过长（超过 300 字符）';
  if (!COMPUTED_ALLOWED_CHAR.test(expr))
    return '计算表达式包含不允许的字符（只允许算术 / 比较 / 逻辑运算和字段引用）';
  const withoutOps = expr
    .replace(/===|!==|==|!=|>=|<=|&&|\|\|/g, ' ')
    .replace(/[!<>]/g, ' ');
  if (/(^|[^=])=/.test(withoutOps)) return '计算表达式不能包含赋值操作';
  let depth = 0;
  for (const ch of expr) {
    if (ch === '(') depth += 1;
    if (ch === ')') depth -= 1;
    if (depth < 0) return '括号不匹配';
  }
  if (depth !== 0) return '括号不匹配';
  for (const name of expr.match(/[A-Za-z_$][\w$]*/g) ?? []) {
    if (COMPUTED_BANNED_IDENTIFIERS.has(name))
      return `计算表达式不允许访问 ${name}`;
    const after = expr.slice(expr.indexOf(name) + name.length).trimStart();
    if (after.startsWith('(') && !COMPUTED_ALLOWED_FUNCTIONS.has(name))
      return `计算表达式不支持函数 ${name}()`;
  }
  if (/[+\-*/%<>=!&|,?:]\s*$/.test(expr))
    return '计算表达式不完整（末尾缺少操作数）';
  try {
    evaluate(expr);
  } catch {
    return '计算表达式语法无效或使用了不支持的函数';
  }
  return undefined;
}

function locateJsonPointer(index: SourceIndex, pointer: string) {
  const offset = index.pointerToOffset.get(pointer);
  if (offset === undefined) return {};
  const pos = index.offsetToLineCol(offset);
  return { line: pos.line, column: pos.column };
}

function collectComputedExpressions(
  fields: unknown[],
  pointerBase: string,
  errors: ErrorDetail[],
  index: SourceIndex,
  fieldNames: ReadonlySet<string>,
) {
  fields.forEach((raw, i) => {
    const pointer = `${pointerBase}/${i}/computed`;
    if (!raw || typeof raw !== 'object') return;
    const node = raw as { computed?: unknown; children?: unknown };
    if (node.computed !== undefined && node.computed !== null) {
      const where = locateJsonPointer(index, pointer);
      if (typeof node.computed !== 'string') {
        errors.push({
          field: pointer,
          reason: '计算表达式必须是字符串',
          ...where,
        });
      } else if (node.computed.trim()) {
        const syntax = computedExpressionError(node.computed);
        const unknown = syntax
          ? []
          : getExpressionReferences(node.computed).filter(
              (name) => !fieldNames.has(name),
            );
        const reason =
          syntax ??
          (unknown.length
            ? `计算表达式引用了未定义字段：${unknown.join('、')}`
            : undefined);
        if (reason)
          errors.push({
            field: pointer,
            reason,
            ...where,
          });
      }
    }
    if (Array.isArray(node.children))
      collectComputedExpressions(
        node.children,
        `${pointerBase}/${i}/children`,
        errors,
        index,
        fieldNames,
      );
  });
}

interface RawNode {
  id?: unknown;
  type?: unknown;
  name?: unknown;
  assignees?: unknown;
  countersign?: unknown;
  reject?: unknown;
}
interface RawEdge {
  from?: unknown;
  to?: unknown;
  source?: unknown;
  target?: unknown;
  condition?: unknown;
  default?: unknown;
}

function edgeFrom(edge: RawEdge): string | undefined {
  return typeof edge.from === 'string'
    ? edge.from
    : typeof edge.source === 'string'
      ? edge.source
      : undefined;
}
function edgeTo(edge: RawEdge): string | undefined {
  return typeof edge.to === 'string'
    ? edge.to
    : typeof edge.target === 'string'
      ? edge.target
      : undefined;
}

export function validateFlowDsl(dsl: unknown): DslValidationResult {
  const errors: ErrorDetail[] = [];
  const index = buildSourceIndex(dsl);
  if (!validateFlowSchema(dsl)) {
    for (const error of validateFlowSchema.errors ?? [])
      errors.push(ajvErrorToDetail(error, index));
  }

  const flow = (dsl ?? {}) as { nodes?: RawNode[]; edges?: RawEdge[] };
  const nodes = Array.isArray(flow.nodes) ? flow.nodes : [];
  const edges = Array.isArray(flow.edges) ? flow.edges : [];
  const ids = new Set<string>();

  nodes.forEach((node, i) => {
    const id = typeof node.id === 'string' ? node.id : '';
    if (id && ids.has(id)) {
      errors.push({
        field: `nodes[${i}].id`,
        reason: `节点 id "${id}" 重复`,
        keyword: 'duplicateNodeId',
        suggestion: '请为每个节点使用唯一 id',
      });
    }
    if (id) ids.add(id);
  });

  const known = (id: string) => id === 'start' || id === 'end' || ids.has(id);

  edges.forEach((edge, i) => {
    const from = edgeFrom(edge);
    const to = edgeTo(edge);
    if (!from || !to) {
      errors.push({
        field: `edges[${i}]`,
        reason: '连线缺少起点或终点',
        keyword: 'edgeEndpointRequired',
        suggestion: '请补全 from/to（或 source/target）',
      });
      return;
    }
    if (!known(from)) {
      errors.push({
        field: `edges[${i}].from`,
        reason: `连线起点 "${from}" 不存在于节点列表`,
        keyword: 'danglingEdge',
        suggestion: '请删除悬空连线或先创建对应节点',
      });
    }
    if (!known(to)) {
      errors.push({
        field: `edges[${i}].to`,
        reason: `连线终点 "${to}" 不存在于节点列表`,
        keyword: 'danglingEdge',
        suggestion: '请删除悬空连线或先创建对应节点',
      });
    }
  });

  return { valid: errors.length === 0, errors };
}

/** 发布前的完整检查：在结构校验之上补默认出口、会签配置、可达性。 */
export function validateFlowForPublish(dsl: unknown): DslValidationResult {
  const base = validateFlowDsl(dsl);
  const errors = [...base.errors];
  const flow = (dsl ?? {}) as { nodes?: RawNode[]; edges?: RawEdge[] };
  const nodes = Array.isArray(flow.nodes) ? flow.nodes : [];
  const edges = Array.isArray(flow.edges) ? flow.edges : [];
  const nodeById = new Map<string, RawNode>();
  nodes.forEach((n) => {
    if (typeof n.id === 'string') nodeById.set(n.id, n);
  });

  nodeById.forEach((node, id) => {
    const outgoing = edges.filter((e) => edgeFrom(e) === id);
    if (node.type === 'exclusiveGateway' || node.type === 'condition') {
      if (outgoing.length === 0) {
        errors.push({
          field: `nodes.${id}`,
          reason: '排他网关没有任何出口',
          keyword: 'gatewayNoOutlet',
          suggestion: '请至少配置一条默认出口',
        });
      } else if (!outgoing.some((e) => e.default === true)) {
        errors.push({
          field: `nodes.${id}`,
          reason: '排他网关缺少默认出口',
          keyword: 'gatewayNoDefault',
          suggestion: '请勾选一条默认出口，避免条件都不命中时流程中断',
        });
      }
    }
    if (node.type === 'countersign') {
      const assignees = Array.isArray(node.assignees) ? node.assignees : [];
      const csAssignees =
        node.countersign && typeof node.countersign === 'object'
          ? ((node.countersign as { assignees?: unknown })
              .assignees as unknown[])
          : undefined;
      if (
        assignees.length === 0 &&
        !(Array.isArray(csAssignees) && csAssignees.length > 0)
      ) {
        errors.push({
          field: `nodes.${id}.assignees`,
          reason: '会签节点没有配置会签人',
          keyword: 'countersignAssigneesRequired',
          suggestion: '请至少添加一名会签人',
        });
      }
    }
    if (node.type === 'userTask' || node.type === 'approval') {
      const assignee = (node as { assignee?: { value?: unknown } }).assignee;
      const assignees = Array.isArray(node.assignees) ? node.assignees : [];
      if (
        assignees.length === 0 &&
        !(typeof assignee?.value === 'string' && assignee.value.length > 0)
      ) {
        errors.push({
          field: `nodes.${id}.assignees`,
          reason: '审批节点没有配置审批人',
          keyword: 'assigneeRequired',
          suggestion: '请选择审批人或审批人来源',
        });
      }
    }
  });

  const hasStartEdge = edges.some((e) => edgeFrom(e) === 'start');
  if (!hasStartEdge) {
    errors.push({
      field: 'edges',
      reason: '缺少从 start 出发的连线',
      keyword: 'noStartEdge',
      suggestion: '请从开始节点连出第一条连线',
    });
  }
  const hasEndEdge = edges.some((e) => edgeTo(e) === 'end');
  if (!hasEndEdge) {
    errors.push({
      field: 'edges',
      reason: '没有连线指向 end',
      keyword: 'noEndEdge',
      suggestion: '请至少配置一条进入结束节点的连线',
    });
  }

  if (base.valid && hasStartEdge && hasEndEdge) {
    const forward = new Map<string, string[]>();
    const reverse = new Map<string, string[]>();
    for (const edge of edges) {
      const from = edgeFrom(edge)!;
      const to = edgeTo(edge)!;
      if (!forward.has(from)) forward.set(from, []);
      if (!reverse.has(to)) reverse.set(to, []);
      forward.get(from)!.push(to);
      reverse.get(to)!.push(from);
    }
    const visit = (start: string, links: Map<string, string[]>) => {
      const visited = new Set<string>([start]);
      const queue = [start];
      for (const id of queue) {
        for (const next of links.get(id) ?? []) {
          if (visited.has(next)) continue;
          visited.add(next);
          queue.push(next);
        }
      }
      return visited;
    };
    const reachable = visit('start', forward);
    const reachesEnd = visit('end', reverse);
    nodes.forEach((node, index) => {
      const id = node.id;
      if (typeof id !== 'string') return;
      if (!reachable.has(id)) {
        errors.push({
          field: `nodes[${index}]`,
          keyword: 'unreachableNode',
          reason: `节点 ${id} 无法从开始节点到达`,
          suggestion: '连接该节点或删除孤立节点',
        });
      } else if (!reachesEnd.has(id)) {
        errors.push({
          field: `nodes[${index}]`,
          keyword: 'noPathToEnd',
          reason: `节点 ${id} 无法到达结束节点`,
          suggestion: '补齐通往结束节点的出边',
        });
      }
    });
  }

  return { valid: errors.length === 0, errors };
}

export function assertValidFormDsl(dsl: unknown): void {
  const result = validateFormDsl(dsl);
  if (!result.valid) {
    throw new ApiError(
      'VALIDATION_ERROR',
      '表单 DSL 校验不通过',
      result.errors,
    );
  }
}

export function assertValidFlowDsl(dsl: unknown): void {
  const result = validateFlowDsl(dsl);
  if (!result.valid) {
    throw new ApiError(
      'VALIDATION_ERROR',
      '流程 DSL 校验不通过',
      result.errors,
    );
  }
}

export function assertPublishableFlowDsl(dsl: unknown): void {
  const result = validateFlowForPublish(dsl);
  if (!result.valid) {
    throw new ApiError(
      'INVALID_DSL',
      '流程定义校验不通过，暂不能发布',
      result.errors,
    );
  }
}

/** JS 保留字与表达式内置函数：从条件表达式抽取标识符时排除，避免误报为字段引用。 */
const EXPRESSION_NON_FIELD = new Set<string>([
  'true',
  'false',
  'null',
  'undefined',
  'NaN',
  'Infinity',
  'if',
  'else',
  'return',
  'var',
  'let',
  'const',
  'function',
  'new',
  'this',
  'typeof',
  'instanceof',
  'in',
  'of',
  'for',
  'while',
  'do',
  'switch',
  'case',
  'break',
  'continue',
  'throw',
  'try',
  'catch',
  'finally',
  'void',
  'delete',
  'yield',
  'await',
  'async',
  'class',
  'extends',
  'super',
  'import',
  'export',
  'default',
  'Math',
  'Date',
  'JSON',
  'Number',
  'String',
  'Boolean',
  'Array',
  'Object',
  'parseInt',
  'parseFloat',
  'isNaN',
  'isFinite',
  'abs',
  'floor',
  'ceil',
  'round',
  'min',
  'max',
  'sqrt',
  'pow',
  'log',
  'dateDiff',
  'days',
  'len',
  'now',
]);

/** 从表达式字符串抽取可能引用的字段标识符（先去除字符串字面量与注释，降低误报）。 */
function extractExpressionIdentifiers(expr: string): string[] {
  const stripped = expr
    .replace(/`(?:\\.|[^`\\])*`|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'/g, ' ')
    .replace(/\/\/[^\n]*/g, ' ')
    .replace(/\/\*[\s\S]*?\*\//g, ' ');
  const tokens = stripped.match(/[A-Za-z_$][A-Za-z0-9_$]*/g) ?? [];
  const seen = new Set<string>();
  for (const t of tokens) {
    if (EXPRESSION_NON_FIELD.has(t)) continue;
    seen.add(t);
  }
  return [...seen];
}

function collectAllFieldNames(fields: unknown[]): string[] {
  const names: string[] = [];
  const walk = (arr: unknown[]) => {
    for (const raw of arr) {
      if (!raw || typeof raw !== 'object') continue;
      const f = raw as Record<string, unknown>;
      if (typeof f.name === 'string' && f.name.length > 0) names.push(f.name);
      if (Array.isArray(f.children)) walk(f.children);
    }
  };
  walk(fields);
  return names;
}

/**
 * 跨 DSL 校验：流程引用的表单字段必须存在（H01：发布引用不存在字段的流程 → VALIDATION_ERROR 400）。
 * 扫描 edge.condition、node.visibleWhen 表达式，以及 node.fieldPermissions 显式声明的字段。
 */
export function validateFlowFieldReferences(
  formDsl: unknown,
  flowDsl: unknown,
): DslValidationResult {
  const errors: ErrorDetail[] = [];
  const form = formDsl as Record<string, unknown> | null;
  const flow = flowDsl as Record<string, unknown> | null;
  const fields = Array.isArray(form?.fields) ? (form!.fields as unknown[]) : [];
  const fieldNames = new Set(collectAllFieldNames(fields));

  const index = buildSourceIndex(flowDsl);
  const locate = (pointer: string) => {
    const offset = index.pointerToOffset.get(pointer);
    if (offset === undefined) return {};
    const pos = index.offsetToLineCol(offset);
    return { line: pos.line, column: pos.column };
  };

  const checkRef = (referenced: string, pointer: string, label: string) => {
    if (fieldNames.has(referenced)) return;
    const pos = locate(pointer);
    errors.push({
      field: pointerToField(pointer),
      reason: `${label}引用了不存在的表单字段 "${referenced}"`,
      keyword: 'unknownFieldReference',
      ...pos,
      suggestion: fieldNames.size
        ? `表单中不存在该字段；可选字段：${[...fieldNames].slice(0, 8).join('、')}${fieldNames.size > 8 ? ' 等' : ''}`
        : '请先在表单中定义该字段',
    });
  };

  const edges = Array.isArray(flow?.edges) ? (flow!.edges as unknown[]) : [];
  edges.forEach((raw, i) => {
    const e = raw as Record<string, unknown>;
    if (typeof e.condition === 'string' && e.condition.trim().length > 0) {
      try {
        evaluate(e.condition);
      } catch {
        const pointer = `/edges/${i}/condition`;
        errors.push({
          field: pointerToField(pointer),
          reason: '连线条件语法无效或使用了不支持的函数',
          ...locate(pointer),
        });
      }
      for (const ref of extractExpressionIdentifiers(e.condition)) {
        checkRef(ref, `/edges/${i}/condition`, '连线条件');
      }
    }
  });

  const nodes = Array.isArray(flow?.nodes) ? (flow!.nodes as unknown[]) : [];
  nodes.forEach((raw, i) => {
    const n = raw as Record<string, unknown>;
    if (typeof n.visibleWhen === 'string' && n.visibleWhen.trim().length > 0) {
      for (const ref of extractExpressionIdentifiers(n.visibleWhen)) {
        checkRef(ref, `/nodes/${i}/visibleWhen`, '节点显隐条件');
      }
    }
    if (Array.isArray(n.fieldPermissions)) {
      (n.fieldPermissions as unknown[]).forEach((fp, j) => {
        const p = fp as Record<string, unknown>;
        if (typeof p.field === 'string' && p.field.length > 0) {
          checkRef(
            p.field,
            `/nodes/${i}/fieldPermissions/${j}/field`,
            '节点字段权限',
          );
        }
      });
    }
  });

  return { valid: errors.length === 0, errors };
}

/** 发布前断言流程引用的表单字段都存在；不通过抛 VALIDATION_ERROR（H01）。 */
export function assertFlowFieldReferences(
  formDsl: unknown,
  flowDsl: unknown,
): void {
  const result = validateFlowFieldReferences(formDsl, flowDsl);
  if (!result.valid) {
    throw new ApiError(
      'VALIDATION_ERROR',
      '流程引用了不存在的表单字段',
      result.errors,
    );
  }
}

/** 稳定序列化并计算 sha256，用于发布摘要与幂等比对。 */
export function checksumOf(value: unknown): string {
  const text = JSON.stringify(sortKeys(value));
  return createHash('sha256').update(text).digest('hex');
}

function sortKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortKeys);
  if (value && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => a.localeCompare(b));
    return Object.fromEntries(entries.map(([k, v]) => [k, sortKeys(v)]));
  }
  return value;
}
