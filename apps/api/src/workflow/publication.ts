import { BadRequestException } from '@nestjs/common';

import type { FlowEdge, FlowNode } from './flow-types';
import { conditionField } from './condition';
import { validateCondition, validateExpression } from './expression-check';

const materials = new Set([
  'text',
  'textarea',
  'number',
  'select',
  'date',
  'dateRange',
  'userSelect',
  'switch',
  'computed',
]);
const nodeTypes = new Set(['start', 'end', 'userTask', 'countersign', 'exclusiveGateway', 'cc']);
const effects = new Set(['show', 'hide', 'require', 'optional', 'readonly', 'editable']);
const fieldName = /^[A-Za-z_$][\w$]*$/;

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function requireValid(valid: unknown, message: string): asserts valid {
  if (!valid) throw new BadRequestException(message);
}

function nonempty(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

export function readPublication(input: unknown) {
  requireValid(isRecord(input) && nonempty(input.name), '请输入应用名称');
  const { form, flow, name } = input;
  requireValid(
    isRecord(form) &&
      form.schemaVersion === 'v1-draft' &&
      nonempty(form.id) &&
      nonempty(form.name) &&
      Array.isArray(form.fields) &&
      form.fields.length > 0,
    '请选择有效的表单 DSL',
  );
  const fields = new Set<string>();
  for (const field of form.fields as unknown[]) {
    requireValid(
      isRecord(field) &&
        nonempty(field.name) &&
        fieldName.test(field.name) &&
        !Object.hasOwn(Object.prototype, field.name) &&
        field.name !== 'prototype' &&
        !fields.has(field.name) &&
        nonempty(field.label) &&
        typeof field.type === 'string' &&
        materials.has(field.type) &&
        (field.required === undefined || typeof field.required === 'boolean') &&
        (field.placeholder === undefined || typeof field.placeholder === 'string') &&
        (field.computed === undefined || typeof field.computed === 'string') &&
        (field.props === undefined || isRecord(field.props)),
      '表单包含无效字段或重复字段名',
    );
    fields.add(field.name);
    if (typeof field.computed === 'string') {
      const reason = validateExpression(field.computed);
      requireValid(!reason, `字段「${String(field.label)}」的计算表达式无效：${reason ?? ''}`);
    }
  }
  requireValid(
    form.rules === undefined ||
      (Array.isArray(form.rules) &&
        form.rules.every(
          (rule: unknown) =>
            isRecord(rule) &&
            typeof rule.target === 'string' &&
            fields.has(rule.target) &&
            nonempty(rule.when) &&
            validateCondition(String(rule.when)) === undefined &&
            typeof rule.effect === 'string' &&
            effects.has(rule.effect) &&
            conditionField(String(rule.when)) !== undefined,
        )),
    '表单联动规则无效',
  );

  requireValid(
    isRecord(flow) &&
      Array.isArray(flow.nodes) &&
      Array.isArray(flow.edges) &&
      flow.nodes.length <= 100 &&
      flow.edges.length <= 500,
    '流程最多支持 100 个节点和 500 条连线',
  );
  const nodes = new Map<string, FlowNode>();
  for (const entry of flow.nodes as unknown[]) {
    requireValid(
      isRecord(entry) &&
        nonempty(entry.id) &&
        !nodes.has(entry.id) &&
        nonempty(entry.name) &&
        typeof entry.type === 'string' &&
        nodeTypes.has(entry.type),
      '流程包含重复节点或尚不能运行的节点类型',
    );
    const { id, name: nodeName } = entry;
    const type = entry.type as FlowNode['type'];
    const node: FlowNode = { id, name: nodeName, type };
    if (isRecord(entry.reject) && entry.reject.enabled) {
      const { target, nodeId } = entry.reject;
      requireValid(
        target === 'initiator' || target === 'previous' || (target === 'node' && nonempty(nodeId)),
        '驳回目标无效',
      );
      node.reject = {
        enabled: true,
        target,
        nodeId: typeof nodeId === 'string' ? nodeId : undefined,
      };
    }
    if (Array.isArray(entry.fieldPermissions)) {
      node.fieldPermissions = entry.fieldPermissions.map((item: unknown) => {
        requireValid(
          isRecord(item) &&
            nonempty(item.field) &&
            fields.has(item.field) &&
            (item.readonly === undefined || typeof item.readonly === 'boolean') &&
            (item.hidden === undefined || typeof item.hidden === 'boolean') &&
            (typeof item.readonly === 'boolean' || typeof item.hidden === 'boolean'),
          '字段权限无效',
        );
        return {
          field: item.field,
          readonly: item.readonly === true,
          hidden: item.hidden === true,
        };
      });
    }
    if (type === 'cc') {
      requireValid(Array.isArray(entry.ccTo) && entry.ccTo.length, '缺少抄送人');
      node.ccTo = entry.ccTo.map((item: unknown) => {
        requireValid(
          isRecord(item) && item.source === 'user' && nonempty(item.value),
          '抄送人无效',
        );
        return { source: 'user', value: item.value };
      });
    }
    if (type === 'userTask') {
      const assignee = entry.assignee;
      requireValid(
        isRecord(assignee) && assignee.source === 'user' && nonempty(assignee.value),
        `「${nodeName}」需要指定审批人`,
      );
      node.assignee = { source: 'user', value: assignee.value };
    }
    if (type === 'countersign') {
      const config = entry.countersign;
      const policy = isRecord(config) ? config.policy : undefined;
      requireValid(
        isRecord(config) &&
          Array.isArray(config.assignees) &&
          config.assignees.length > 0 &&
          isRecord(policy) &&
          (policy.mode === 'all' || policy.mode === 'any' || policy.mode === 'percentage') &&
          policy.rejectPolicy === 'oneVoteVeto',
        `「${nodeName}」会签规则无效`,
      );
      const ids = config.assignees.map((person: unknown) => {
        requireValid(
          isRecord(person) && person.source === 'user' && nonempty(person.value),
          `「${nodeName}」的会签人必须是指定用户`,
        );
        return person.value;
      });
      node.assignees = [...new Set(ids)];
      const threshold = policy.threshold;
      requireValid(
        policy.mode !== 'percentage' ||
          (typeof threshold === 'number' &&
            Number.isFinite(threshold) &&
            threshold >= 0 &&
            threshold <= 100),
        '会签阈值无效',
      );
      node.countersign = {
        mode: policy.mode,
        rejectPolicy: 'oneVoteVeto',
        threshold: typeof threshold === 'number' ? threshold : undefined,
      };
    }
    nodes.set(id, node);
  }
  const start = [...nodes.values()].filter((node) => node.type === 'start');
  requireValid(start.length === 1, '流程需要一个开始节点');
  requireValid(
    [...nodes.values()].some((node) => node.type === 'end'),
    '流程需要结束节点',
  );
  requireValid(
    [...nodes.values()].some((node) => node.type === 'userTask' || node.type === 'countersign'),
    '流程至少需要一个人工审批节点',
  );
  const outgoing = new Map<string, FlowEdge[]>();
  const edges: FlowEdge[] = [];
  for (const entry of flow.edges as unknown[]) {
    requireValid(
      isRecord(entry) &&
        typeof entry.from === 'string' &&
        typeof entry.to === 'string' &&
        nodes.has(entry.from) &&
        nodes.has(entry.to) &&
        entry.to !== start[0]?.id &&
        (entry.condition === undefined || nonempty(entry.condition)) &&
        (entry.default === undefined || typeof entry.default === 'boolean'),
      '存在无效的流程连线',
    );
    const edge: FlowEdge = {
      from: entry.from,
      to: entry.to,
      default: entry.default,
      condition: entry.condition,
    };
    const bucket = outgoing.get(edge.from) ?? [];
    requireValid(!bucket.some((other) => other.to === edge.to), '存在重复的流程连线');
    bucket.push(edge);
    outgoing.set(edge.from, bucket);
    edges.push(edge);
  }
  for (const node of nodes.values()) {
    const exits = outgoing.get(node.id) ?? [];
    if (node.type === 'exclusiveGateway') {
      requireValid(
        exits.length >= 2 && exits.filter((edge) => edge.default).length === 1,
        `「${node.name}」需要条件分支和一条默认分支`,
      );
      for (const edge of exits) {
        const expression = edge.condition;
        if (edge.default) {
          requireValid(!expression, '默认分支不能附带条件');
          continue;
        }
        const field = expression && conditionField(expression);
        requireValid(
          field && fields.has(field.split('.')[0] ?? ''),
          '分支需使用已绑定的字段和单一比较条件',
        );
      }
    } else {
      requireValid(
        exits.length === (node.type === 'end' ? 0 : 1) &&
          exits.every((edge) => !edge.condition && !edge.default),
        `「${node.name}」的出线无效`,
      );
    }
  }
  const visited = new Set<string>();
  const active = new Set<string>();
  const walk = (id: string) => {
    requireValid(!active.has(id), '流程不能成环');
    if (visited.has(id)) return;
    active.add(id);
    for (const branch of outgoing.get(id) ?? []) walk(branch.to);
    active.delete(id);
    visited.add(id);
  };
  if (start[0]) walk(start[0].id);
  requireValid(visited.size === nodes.size, '画布存在从开始节点不可达的节点');
  return { name: name.trim(), form, nodes: [...nodes.values()], edges };
}
