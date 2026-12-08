import Ajv, { type ErrorObject } from 'ajv';
import { createHash } from 'node:crypto';

import { ApiError, type ErrorDetail } from './api-error';

/**
 * 统一 DSL 校验（张馨悦：共享 Schema / Ajv + 非法输入定位）。
 *
 * 设计要点：
 * 1. 结构校验交给 Ajv，业务规则（重名、悬空连线、网关出口等）单独补充；
 * 2. 每条错误都带 field（字段路径）、line/column（源码行列）和 suggestion；
 * 3. 保存前校验失败直接抛 VALIDATION_FAILED，绝不覆盖上一有效草稿/发布版。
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
    collectFieldNames(
      (dsl as { fields: unknown[] }).fields,
      'fields',
      errors,
      new Set<string>(),
    );
  }
  return { valid: errors.length === 0, errors };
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

  return { valid: errors.length === 0, errors };
}

export function assertValidFormDsl(dsl: unknown): void {
  const result = validateFormDsl(dsl);
  if (!result.valid) {
    throw new ApiError(
      'VALIDATION_FAILED',
      '表单 DSL 校验不通过',
      result.errors,
    );
  }
}

export function assertValidFlowDsl(dsl: unknown): void {
  const result = validateFlowDsl(dsl);
  if (!result.valid) {
    throw new ApiError(
      'VALIDATION_FAILED',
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
