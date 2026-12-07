import type { MaterialNode, DslError } from '../types/designer';

/** 将画布字段序列化为 DSL JSON 字符串 */
export function fieldsToDsl(fields: MaterialNode[]): string {
  return JSON.stringify({ fields }, null, 2);
}

/** 校验 DSL 结构并返回错误信息（含行列定位） */
export function validateDsl(text: string): { fields: MaterialNode[] } | { error: DslError } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (e) {
    const msg = e instanceof Error ? e.message : 'JSON 解析失败';
    // 尝试提取行列信息
    const match = msg.match(/at position (\d+)/);
    let line: number | undefined;
    let column: number | undefined;
    if (match) {
      const pos = parseInt(match[1], 10);
      const lines = text.substring(0, pos).split('\n');
      line = lines.length;
      column = lines[lines.length - 1].length + 1;
    }
    return {
      error: {
        line,
        column,
        reason: `JSON 语法错误: ${msg}`,
        suggestion: '请检查括号、引号、逗号是否配对，或使用「从画布同步」恢复',
      },
    };
  }

  const obj = parsed as Record<string, unknown>;
  if (!obj || typeof obj !== 'object') {
    return {
      error: {
        reason: 'DSL 必须是 JSON 对象',
        suggestion: '请使用 { "fields": [...] } 格式',
      },
    };
  }

  if (!Array.isArray(obj.fields)) {
    return {
      error: {
        path: 'fields',
        reason: '缺少 fields 数组',
        suggestion: '请添加 { "fields": [...] } 结构',
      },
    };
  }

  // 递归校验每个节点
  for (let i = 0; i < obj.fields.length; i++) {
    const node = obj.fields[i];
    const err = validateNode(node, `fields[${i}]`);
    if (err) return { error: err };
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

/** 生成示例 DSL */
export function generateSampleDsl(): string {
  return JSON.stringify(
    {
      fields: [
        {
          id: 'input_001',
          type: 'input',
          name: 'username',
          label: '用户名',
          props: { placeholder: '请输入用户名', maxLength: 20 },
          required: true,
          minLength: 2,
        },
        {
          id: 'number_001',
          type: 'number',
          name: 'age',
          label: '年龄',
          props: { min: 0, max: 150 },
          min: 0,
          max: 150,
        },
        {
          id: 'select_001',
          type: 'select',
          name: 'department',
          label: '部门',
          props: {
            options: [
              { label: '技术部', value: 'tech' },
              { label: '产品部', value: 'product' },
            ],
          },
          required: true,
        },
      ],
    },
    null,
    2,
  );
}
