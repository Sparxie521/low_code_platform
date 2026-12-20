import React, { useState, useMemo } from 'react';
import { Modal, Button, Form, message, Space } from 'antd';
import { DesktopOutlined, MobileOutlined } from '@ant-design/icons';
import { useSelector } from 'react-redux';
import type { RootState } from '../store';
import { FormRenderer } from './FormRenderer';
import { evaluate } from '../utils/compute';
import type { MaterialNode } from '../types/designer';

/** 递归收集所有字段（包括 group/grid 内部） */
function collectAllFields(nodes: MaterialNode[]): MaterialNode[] {
  const result: MaterialNode[] = [];
  for (const n of nodes) {
    result.push(n);
    if (n.children) result.push(...collectAllFields(n.children));
  }
  return result;
}

/**
 * 把 Form.useWatch 拿到的扁平 values，转成支持点号访问的对象
 * { period: [dayjs, dayjs] } → { period_start: dayjs, period_end: dayjs }
 */
function buildComputedValues(
  fields: MaterialNode[],
  rawValues: Record<string, unknown> | undefined,
): Record<string, unknown> {
  const safeValues = rawValues ?? {};
  const values: Record<string, unknown> = { ...safeValues };
  for (const f of fields) {
    const v = safeValues[f.name];
    if (f.type === 'dateRange' && Array.isArray(v)) {
      values[`${f.name}.start`] = v[0];
      values[`${f.name}.end`] = v[1];
    }
  }
  return values;
}

export const PreviewPanel: React.FC<{
  visible: boolean;
  onClose: () => void;
  fields?: MaterialNode[];
  onSubmit?: (values: Record<string, unknown>) => Promise<void>;
  submitting?: boolean;
}> = ({ visible, onClose, fields: publishedFields, onSubmit, submitting }) => {
  const { fields: designerFields } = useSelector((s: RootState) => s.designer);
  const fields = publishedFields ?? designerFields;
  const [device, setDevice] = useState<'pc' | 'mobile'>('pc');
  const [form] = Form.useForm();

  // 实时监听整个表单的值（首次渲染为 undefined，需要兜底）
  const watchedValues = Form.useWatch([], form) as Record<string, unknown> | undefined;
  const rawValues = useMemo<Record<string, unknown>>(() => watchedValues ?? {}, [watchedValues]);

  // 收集所有字段（嵌套的也要）
  const allFields = useMemo(() => collectAllFields(fields), [fields]);

  // 构造 initialValues：把所有 defaultValue 塞进去
  const initialValues = useMemo<Record<string, unknown>>(() => {
    const init: Record<string, unknown> = {};
    for (const f of allFields) {
      if (f.defaultValue !== undefined && f.defaultValue !== null && f.defaultValue !== '') {
        init[f.name] = f.defaultValue;
      }
    }
    return init;
  }, [allFields]);

  // 构造 computed 用的值对象（含 dateRange 的 start/end）
  const computedValues = useMemo(
    () => buildComputedValues(allFields, rawValues),
    [allFields, rawValues],
  );

  // 预先算出所有 computed 字段的值
  const computedResults = useMemo(() => {
    const map: Record<string, number | string> = {};
    for (const f of allFields) {
      if (f.computed) {
        map[f.name] = evaluate(f.computed, computedValues);
      }
    }
    return map;
  }, [allFields, computedValues]);

  /**
   * 联动规则取值：先取原始表单值，再用 computed 结果覆盖，
   * 这样规则 triggerField 指向一个 computed 字段时也能匹配
   */
  const ruleValues = useMemo(
    () => ({ ...computedValues, ...computedResults }),
    [computedValues, computedResults],
  );

  /**
   * 渲染单个字段，处理 computed（只读展示）、联动规则和基础校验
   */
  const renderField = (field: MaterialNode) => {
    const isComputed = !!field.computed;

    // 容器类型：递归渲染子字段（不管嵌套多深都要处理）
    if (field.type === 'group' || field.type === 'grid') {
      const cols = device === 'mobile' ? 1 : Number(field.props.columns ?? 2);
      return (
        <div key={field.id} style={{ marginBottom: 16 }}>
          {field.type === 'group' && (
            <div style={{ border: '1px solid #e0e0e0', padding: 12, borderRadius: 4 }}>
              <div style={{ fontWeight: 'bold', marginBottom: 8 }}>
                {typeof field.props.title === 'string' && field.props.title
                  ? field.props.title
                  : '分组'}
              </div>
              {field.children?.map((child) => renderField(child))}
            </div>
          )}
          {field.type === 'grid' && (
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: `repeat(${cols}, 1fr)`,
                gap: 12,
              }}
            >
              {field.children?.map((child) => renderField(child))}
            </div>
          )}
        </div>
      );
    }

    // 联动规则：hidden / required / readonly
    let isHidden = false;
    let isRequired = !!field.required;
    let isReadonly = false;

    if (field.rules && field.rules.length > 0) {
      // 如果有 show 规则，默认隐藏（匹配到条件才显示）
      const hasShowRule = field.rules.some((r) => r.action === 'show');
      if (hasShowRule) isHidden = true;

      for (const rule of field.rules) {
        const triggerValue = ruleValues[rule.triggerField];
        if (triggerValue === undefined) continue;
        let matched = false;
        if (rule.operator === '==') matched = triggerValue == rule.value;
        else if (rule.operator === '!=') matched = triggerValue != rule.value;
        else if (rule.operator === '>') matched = Number(triggerValue) > Number(rule.value);
        else if (rule.operator === '<') matched = Number(triggerValue) < Number(rule.value);
        else if (rule.operator === '>=') matched = Number(triggerValue) >= Number(rule.value);
        else if (rule.operator === '<=') matched = Number(triggerValue) <= Number(rule.value);

        if (matched) {
          if (rule.action === 'hide') isHidden = true;
          if (rule.action === 'required') isRequired = true;
          if (rule.action === 'show') isHidden = false;
          if (rule.action === 'readonly') isReadonly = true;
        }
      }
    }

    if (isHidden) return null;

    // computed 字段：直接显示计算结果（只读）
    if (isComputed) {
      return (
        <Form.Item key={field.id} name={field.name} label={field.label}>
          <div
            style={{
              padding: '4px 11px',
              background: '#fafafa',
              border: '1px solid #d9d9d9',
              borderRadius: 6,
              color: '#333',
            }}
          >
            {computedResults[field.name] ?? '—'}
          </div>
        </Form.Item>
      );
    }

    // 构建校验规则
    const formRules: Array<Record<string, unknown>> = [];
    if (isRequired) {
      formRules.push({ required: true, message: `请输入${field.label}` });
    }
    if (field.minLength !== undefined) {
      formRules.push({ min: field.minLength, message: `最少输入 ${field.minLength} 个字符` });
    }
    if (field.maxLength !== undefined) {
      formRules.push({ max: field.maxLength, message: `最多输入 ${field.maxLength} 个字符` });
    }
    if (field.pattern) {
      try {
        formRules.push({
          pattern: new RegExp(field.pattern),
          message: `${field.label} 格式不正确`,
        });
      } catch {
        // 非法正则，跳过
      }
    }
    if (field.min !== undefined) {
      formRules.push({
        validator: (_: unknown, value: unknown) => {
          if (value !== undefined && value !== null && Number(value) < field.min!) {
            return Promise.reject(new Error(`不能小于 ${field.min}`));
          }
          return Promise.resolve();
        },
      });
    }
    if (field.max !== undefined) {
      formRules.push({
        validator: (_: unknown, value: unknown) => {
          if (value !== undefined && value !== null && Number(value) > field.max!) {
            return Promise.reject(new Error(`不能大于 ${field.max}`));
          }
          return Promise.resolve();
        },
      });
    }

    return (
      <Form.Item key={field.id} name={field.name} label={field.label} rules={formRules}>
        <FormRenderer node={field} isMobile={device === 'mobile'} disabled={isReadonly} />
      </Form.Item>
    );
  };

  return (
    <Modal
      title="表单预览"
      open={visible}
      onCancel={onClose}
      destroyOnHidden
      width={device === 'pc' ? 800 : 400}
      footer={
        <Space style={{ width: '100%', justifyContent: 'flex-end' }}>
          <Button
            onClick={() => {
              form.resetFields();
              message.success('已重置为默认值');
            }}
          >
            重置
          </Button>
          <Button
            type="primary"
            loading={submitting}
            onClick={async () => {
              try {
                const values = await form.validateFields();
                if (onSubmit) {
                  await onSubmit({ ...values, ...computedResults });
                  return;
                }
                // eslint-disable-next-line no-console
                console.log('[Preview] 表单提交值:', values);
                message.success('校验通过，打开浏览器控制台查看值');
              } catch {
                // validateFields 失败时 antd 会自动标红
              }
            }}
          >
            {onSubmit ? '发起申请' : '验证 & 提交'}
          </Button>
        </Space>
      }
    >
      <div style={{ textAlign: 'center', marginBottom: 16 }}>
        <Button
          type={device === 'pc' ? 'primary' : 'default'}
          icon={<DesktopOutlined />}
          onClick={() => setDevice('pc')}
          style={{ marginRight: 8 }}
        >
          PC端
        </Button>
        <Button
          type={device === 'mobile' ? 'primary' : 'default'}
          icon={<MobileOutlined />}
          onClick={() => setDevice('mobile')}
        >
          移动端
        </Button>
      </div>

      <div
        style={{
          border: '1px solid #ddd',
          padding: 20,
          width: device === 'pc' ? '100%' : 320,
          margin: '0 auto',
          minHeight: 400,
          transition: 'width 0.3s',
        }}
      >
        <Form form={form} layout="vertical" initialValues={initialValues} preserve={false}>
          {fields.map((field) => renderField(field))}
        </Form>
      </div>
    </Modal>
  );
};
