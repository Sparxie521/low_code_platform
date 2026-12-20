import type { MaterialNode, DslError } from '../types/designer';

/** 将画布字段序列化为 DSL JSON 字符串 */
export function fieldsToDsl(fields: MaterialNode[]): string {
  return JSON.stringify({ fields }, null, 2);
}

function offsetToLineColumn(text: string, offset: number) {
  const before = text.slice(0, Math.max(0, offset));
  const lines = before.split('\n');
  return { line: lines.length, column: (lines.at(-1)?.length ?? 0) + 1 };
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** 在源码中找到某个节点 id 的声明位置（行列从 1 开始）。 */
function locateNodeInSource(text: string, node: unknown) {
  if (!node || typeof node !== 'object') return undefined;
  const id = (node as { id?: unknown }).id;
  if (typeof id !== 'string' || !id) return undefined;
  const pattern = new RegExp(`"id"\\s*:\\s*${escapeRegExp(JSON.stringify(id))}`);
  const matched = pattern.exec(text);
  return matched ? offsetToLineColumn(text, matched.index) : undefined;
}

function locateKeyInSource(text: string, key: string) {
  const matched = new RegExp(`"${escapeRegExp(key)}"\\s*:`).exec(text);
  return matched ? offsetToLineColumn(text, matched.index) : undefined;
}

/**
 * 按校验错误里的字段路径找到最近的节点对象。
 * 例如 fields[0].children[1].rules[0].operator → fields[0].children[1] 的节点。
 */
function nodeAtPath(root: unknown, path: string | undefined) {
  if (!path) return undefined;
  let current: unknown = root;
  let lastNode: MaterialNode | undefined;
  const segmentPattern = /([A-Za-z_$][\w$]*)|\[(\d+)\]/g;
  let matched: RegExpExecArray | null;
  while ((matched = segmentPattern.exec(path))) {
    const key = matched[1] ?? matched[2];
    if (key === undefined) continue;
    current =
      current && typeof current === 'object'
        ? (current as Record<string, unknown>)[key]
        : undefined;
    if (
      current &&
      typeof current === 'object' &&
      !Array.isArray(current) &&
      typeof (current as { id?: unknown }).id === 'string'
    ) {
      lastNode = current as MaterialNode;
    }
  }
  return lastNode;
}

/** 校验 DSL 结构并返回错误信息（含行列定位） */
export function validateDsl(text: string): { fields: MaterialNode[] } | { error: DslError } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (e) {
    const msg = e instanceof Error ? e.message : 'JSON 解析失败';
    let line: number | undefined;
    let column: number | undefined;
    const lineColumn = msg.match(/line (\d+) column (\d+)/);
    if (lineColumn) {
      line = Number(lineColumn[1]);
      column = Number(lineColumn[2]);
    } else {
      const position = msg.match(/at position (\d+)/);
      if (position?.[1]) {
        const point = offsetToLineColumn(text, Number(position[1]));
        line = point.line;
        column = point.column;
      }
    }
    return {
      error: {
        line,
        column,
        path: '$',
        reason: `JSON 语法错误: ${msg}`,
        suggestion: '请检查括号、引号、逗号是否配对，或使用「从画布同步」恢复',
      },
    };
  }

  const obj = parsed as Record<string, unknown>;
  if (!obj || typeof obj !== 'object') {
    return {
      error: {
        line: 1,
        column: 1,
        path: '$',
        reason: 'DSL 必须是 JSON 对象',
        suggestion: '请使用 { "fields": [...] } 格式',
      },
    };
  }

  if (!Array.isArray(obj.fields)) {
    const point = locateKeyInSource(text, 'fields');
    return {
      error: {
        line: point?.line,
        column: point?.column,
        path: 'fields',
        reason: '缺少 fields 数组',
        suggestion: '请添加 { "fields": [...] } 结构',
      },
    };
  }

  // 递归校验每个节点；把错误定位到最近节点，并补上精确行列与节点 id。
  for (let i = 0; i < obj.fields.length; i++) {
    const node = obj.fields[i];
    const err = validateNode(node, `fields[${i}]`);
    if (err) {
      const target = nodeAtPath(obj, err.path);
      const point = locateNodeInSource(text, target);
      return {
        error: {
          ...err,
          nodeId: target?.id,
          line: point?.line,
          column: point?.column,
        },
      };
    }
  }

  return { fields: obj.fields as MaterialNode[] };
}

function validateNode(node: unknown, path: string): DslError | null {
  if (!node || typeof node !== 'object') {
    return { path, reason: '节点必须是对象', suggestion: '每个字段应包含 id/type/name/label' };
  }
  const n = node as Record<string, unknown>;

  if (typeof n.id !== 'string' || !n.id) {
    return { path: `${path}.id`, reason: 'id 必须是非空字符串', suggestion: '请为字段添加唯一 id' };
  }
  if (typeof n.type !== 'string' || !n.type) {
    return {
      path: `${path}.type`,
      reason: 'type 必须是非空字符串',
      suggestion: '请指定组件类型，如 input/textarea/select',
    };
  }
  if (typeof n.name !== 'string' || !n.name) {
    return {
      path: `${path}.name`,
      reason: 'name 必须是非空字符串',
      suggestion: '请为字段添加唯一 name',
    };
  }
  if (typeof n.label !== 'string') {
    return {
      path: `${path}.label`,
      reason: 'label 必须是字符串',
      suggestion: '请为字段添加显示标签',
    };
  }
  if (
    n.props !== undefined &&
    (typeof n.props !== 'object' || n.props === null || Array.isArray(n.props))
  ) {
    return {
      path: `${path}.props`,
      reason: 'props 必须是对象',
      suggestion: '请使用 { "props": { ... } }',
    };
  }
  if (n.children !== undefined) {
    if (!Array.isArray(n.children)) {
      return {
        path: `${path}.children`,
        reason: 'children 必须是数组',
        suggestion: '容器类型的 children 应为字段数组',
      };
    }
    for (let i = 0; i < n.children.length; i++) {
      const err = validateNode(n.children[i], `${path}.children[${i}]`);
      if (err) return err;
    }
  }
  if (n.rules !== undefined) {
    if (!Array.isArray(n.rules)) {
      return {
        path: `${path}.rules`,
        reason: 'rules 必须是数组',
        suggestion: '联动规则应为数组格式',
      };
    }
    for (let i = 0; i < n.rules.length; i++) {
      const r = n.rules[i] as Record<string, unknown>;
      if (typeof r.triggerField !== 'string') {
        return {
          path: `${path}.rules[${i}].triggerField`,
          reason: 'triggerField 必须是字符串',
          suggestion: '请指定触发字段的 name',
        };
      }
      if (!['>', '<', '==', '!=', '>=', '<='].includes(r.operator as string)) {
        return {
          path: `${path}.rules[${i}].operator`,
          reason: 'operator 必须是 >, <, ==, !=, >=, <= 之一',
          suggestion: '请使用合法比较运算符',
        };
      }
      if (!['show', 'hide', 'required', 'readonly'].includes(r.action as string)) {
        return {
          path: `${path}.rules[${i}].action`,
          reason: 'action 必须是 show/hide/required/readonly 之一',
          suggestion: '请使用合法联动动作',
        };
      }
    }
  }
  if (n.computed !== undefined && typeof n.computed !== 'string') {
    return {
      path: `${path}.computed`,
      reason: 'computed 必须是字符串',
      suggestion: '计算表达式应为字符串，如 "price * count"',
    };
  }
  if (n.required !== undefined && typeof n.required !== 'boolean') {
    return {
      path: `${path}.required`,
      reason: 'required 必须是布尔值',
      suggestion: '请使用 true 或 false',
    };
  }
  if (n.pattern !== undefined && typeof n.pattern !== 'string') {
    return {
      path: `${path}.pattern`,
      reason: 'pattern 必须是字符串',
      suggestion: '正则表达式应为字符串',
    };
  }
  if (n.minLength !== undefined && typeof n.minLength !== 'number') {
    return {
      path: `${path}.minLength`,
      reason: 'minLength 必须是数字',
      suggestion: '最小长度应为数字',
    };
  }
  if (n.maxLength !== undefined && typeof n.maxLength !== 'number') {
    return {
      path: `${path}.maxLength`,
      reason: 'maxLength 必须是数字',
      suggestion: '最大长度应为数字',
    };
  }
  if (n.min !== undefined && typeof n.min !== 'number') {
    return { path: `${path}.min`, reason: 'min 必须是数字', suggestion: '最小值应为数字' };
  }
  if (n.max !== undefined && typeof n.max !== 'number') {
    return { path: `${path}.max`, reason: 'max 必须是数字', suggestion: '最大值应为数字' };
  }

  return null;
}

/** 将 DSL 文本解析为字段数组（带完整校验） */
export function dslToFields(text: string): { fields: MaterialNode[]; error?: DslError } {
  const result = validateDsl(text);
  if ('error' in result) {
    return { fields: [], error: result.error };
  }
  return { fields: result.fields };
}

/** 生成示例 DSL —— 设备借用申请表单，使用分组容器和栅格布局 */
export function generateSampleDsl(): string {
  return JSON.stringify(
    {
      fields: [
        // ===== 基础信息分组 =====
        {
          id: 'grp_basic',
          type: 'group',
          name: 'grp_basic',
          label: '基础信息',
          props: { title: '基础信息' },
          children: [
            {
              id: 'input_name',
              type: 'input',
              name: 'deviceName',
              label: '设备名称',
              props: { placeholder: '请输入设备名称' },
              required: true,
            },
            {
              id: 'number_days',
              type: 'number',
              name: 'borrowDays',
              label: '借用天数',
              props: { min: 1, max: 90, defaultValue: 1 },
              min: 1,
              max: 90,
              defaultValue: 1,
            },
            {
              id: 'textarea_reason',
              type: 'textarea',
              name: 'delayReason',
              label: '延期理由',
              props: { placeholder: '超过 7 天需要说明原因', rows: 3 },
              rules: [
                { triggerField: 'borrowDays', operator: '>', value: 7, action: 'show' },
                { triggerField: 'borrowDays', operator: '>', value: 7, action: 'required' },
              ],
              minLength: 0,
            },
          ],
        },

        // ===== 借用时间（2 列栅格） =====
        {
          id: 'grid_time',
          type: 'grid',
          name: 'grid_time',
          label: '借用时间',
          props: { columns: 2 },
          children: [
            {
              id: 'dateStart',
              type: 'dateRange',
              name: 'borrowRange',
              label: '借用时间',
              props: { placeholder: '开始日期', placeholderEnd: '结束日期' },
            },
          ],
        },

        // ===== 设备详情分组（栅格布局） =====
        {
          id: 'grp_device',
          type: 'group',
          name: 'grp_device',
          label: '设备详情',
          props: { title: '设备详情' },
          children: [
            {
              id: 'grid_device',
              type: 'grid',
              name: 'grid_device',
              label: '设备信息',
              props: { columns: 2 },
              children: [
                {
                  id: 'select_type',
                  type: 'select',
                  name: 'deviceType',
                  label: '设备类型',
                  props: {
                    placeholder: '请选择设备类型',
                    options: [
                      { label: '投影仪', value: 'projector' },
                      { label: '示波器', value: 'oscilloscope' },
                      { label: '3D 打印机', value: '3dprinter' },
                      { label: '笔记本电脑', value: 'laptop' },
                      { label: '其他', value: 'other' },
                    ],
                  },
                  required: true,
                },
                {
                  id: 'number_price',
                  type: 'number',
                  name: 'unitPrice',
                  label: '单价(元)',
                  props: { min: 0, defaultValue: 0 },
                  min: 0,
                  defaultValue: 0,
                },
                {
                  id: 'number_qty',
                  type: 'number',
                  name: 'quantity',
                  label: '数量',
                  props: { min: 1, max: 100, defaultValue: 1 },
                  min: 1,
                  max: 100,
                  defaultValue: 1,
                },
                {
                  id: 'number_total',
                  type: 'number',
                  name: 'totalPrice',
                  label: '总价(元)',
                  props: { min: 0, readOnly: true },
                  min: 0,
                  computed: 'unitPrice * quantity',
                },
              ],
            },
          ],
        },

        // ===== 申请人信息分组 =====
        {
          id: 'grp_applicant',
          type: 'group',
          name: 'grp_applicant',
          label: '申请人信息',
          props: { title: '申请人信息' },
          children: [
            {
              id: 'select_applicant',
              type: 'select',
              name: 'applicant',
              label: '申请人',
              props: {
                placeholder: '请选择申请人',
                options: [
                  { label: '成员甲', value: 'member-a' },
                  { label: '成员乙', value: 'member-b' },
                  { label: '成员丙', value: 'member-c' },
                ],
              },
              required: true,
            },
            {
              id: 'switch_training',
              type: 'switch',
              name: 'needTraining',
              label: '需要培训',
              props: { checkedChildren: '是', unCheckedChildren: '否' },
              rules: [
                { triggerField: 'deviceType', operator: '==', value: '3dprinter', action: 'show' },
              ],
            },
          ],
        },
      ],
    },
    null,
    2,
  );
}
