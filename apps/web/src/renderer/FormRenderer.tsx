import { useEffect, useMemo, useState } from 'react';
import { Button, Form, Typography } from 'antd';

import type { FormSchema } from '@lowcode/dsl-schema';

import { materialRegistry } from '@lowcode/form-designer/utils/materialRegistry';
import { FormRenderer as DesignerControl } from '@lowcode/form-designer/components/FormRenderer';
import type { MaterialNode } from '@lowcode/form-designer/types/designer';
import { materialNodesToSchema } from '../templates/templateMapping';
import { FIELD_MATERIAL_MAP } from '../materials';
import type { SelectOption } from '../materials/types';
import { computeValue } from './compute';
import { applyFieldStates, resolveFieldStates } from './rules';
import { validateValues, type ValidationResult } from './validate';

interface FormRendererProps {
  schema: FormSchema;
  /** 提交（或校验失败）后回传结果，页面拿它展示「校验结果」 */
  onResult?: (result: ValidationResult) => void;
  /** 审批详情页用：全部只读，不显示提交按钮 */
  readOnly?: boolean;
  /** 提交按钮文案，例：发起申请 */
  submitText?: string;
  /** 当前节点的字段权限（来自实例详情）：readonly 置灰、hidden 不显示、readonly:false 可编辑 */
  fieldPermissions?: { field: string; readonly?: boolean; hidden?: boolean }[];
  /** 回显已提交的数据（实例详情用） */
  initialValues?: Record<string, unknown>;
  /** 隐藏内置提交按钮（审批页用抽屉里的同意 / 驳回按钮提交） */
  hideSubmit?: boolean;
  /** 表单值变化时回传，审批页用来把可编辑字段的最新值随审批一起提交 */
  onValuesChange?: (values: Record<string, unknown>) => void;
}

function readNumberProp(
  props: Record<string, unknown> | undefined,
  key: string,
): number | undefined {
  const value = props?.[key];
  return typeof value === 'number' ? value : undefined;
}

/**
 * 表单渲染器 v2：在 v1 基础上加联动与计算字段。
 *
 * - `rules` 里 when 成立时改目标字段的 显示 / 必填 / 只读，实时生效
 * - `computed` 字段按表达式自动算，用户不可编辑
 * - 提交时**过滤掉隐藏字段**，避免隐藏的必填项挡住提交
 */
export function FormRenderer({
  schema: source,
  onResult,
  readOnly = false,
  submitText = '提交',
  fieldPermissions,
  initialValues,
  hideSubmit = false,
  onValuesChange,
}: FormRendererProps) {
  const [form] = Form.useForm();
  const [values, setValues] = useState<Record<string, unknown>>({});
  const schema = useMemo(() => {
    const nodes = source.fields as unknown as MaterialNode[];
    if (!nodes.some((node) => ['input', 'group', 'grid'].includes(node.type) || node.rules?.length))
      return source;
    const mapped = materialNodesToSchema(nodes);
    return {
      ...source,
      fields: mapped.fields.filter((field) => !['group', 'grid'].includes(field.type)),
      rules: [...(source.rules ?? []), ...(mapped.rules ?? [])],
    };
  }, [source]);

  const states = useMemo(
    () => resolveFieldStates(schema.fields, schema.rules ?? [], values),
    [schema, values],
  );

  // 回显：只在首次或换实例时灌一次，避免覆盖用户编辑
  useEffect(() => {
    if (!initialValues) return;
    form.setFieldsValue(initialValues);
    setValues(initialValues);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialValues]);

  const permissionMap = useMemo(() => {
    const map = new Map<string, { readonly?: boolean; hidden?: boolean }>();
    for (const item of fieldPermissions ?? []) map.set(item.field, item);
    return map;
  }, [fieldPermissions]);

  // 传了 fieldPermissions 时按节点权限控制：只有明确 readonly:false 的字段可编辑，其余置灰；hidden 不显示
  const useNodePermissions = fieldPermissions !== undefined;

  const hiddenByPermission = (name: string) => permissionMap.get(name)?.hidden === true;

  const visibleFields = useMemo(
    () =>
      schema.fields.filter(
        (field) => states[field.name]?.visible !== false && !hiddenByPermission(field.name),
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [schema, states, permissionMap],
  );

  // 计算字段：值一变就重算并写回表单（不触发 onValuesChange，不会死循环）
  useEffect(() => {
    const patch: Record<string, unknown> = {};
    for (const field of visibleFields) {
      // 新设计器用 number + computed 表示自动计算的数值（如设备总价）。
      if (!field.computed) continue;
      const next = computeValue(field.computed, values);
      if (next !== values[field.name]) patch[field.name] = next;
    }
    if (Object.keys(patch).length === 0) return;
    form.setFieldsValue(patch);
    setValues((prev) => ({ ...prev, ...patch }));
  }, [values, visibleFields, form]);

  const pickVisible = (source: Record<string, unknown>): Record<string, unknown> => {
    const result: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(source)) {
      if (states[key]?.visible !== false && !hiddenByPermission(key)) result[key] = value;
    }
    return result;
  };

  const handleFinish = (formValues: Record<string, unknown>) => {
    const effective = applyFieldStates(visibleFields, states);
    onResult?.(validateValues(effective, pickVisible(formValues)));
  };

  const handleFinishFailed = () => {
    const current = form.getFieldsValue() as Record<string, unknown>;
    const effective = applyFieldStates(visibleFields, states);
    const result = validateValues(effective, pickVisible(current));
    onResult?.(
      result.valid
        ? {
            valid: false,
            errors: [{ field: '', label: '', message: '有字段未通过校验' }],
            values: pickVisible(current),
          }
        : result,
    );
  };

  return (
    <Form
      form={form}
      layout="vertical"
      onFinish={handleFinish}
      onFinishFailed={handleFinishFailed}
      onValuesChange={(_changed, all) => {
        setValues(all as Record<string, unknown>);
        onValuesChange?.(all as Record<string, unknown>);
      }}
    >
      {visibleFields.map((field) => {
        const material = FIELD_MATERIAL_MAP[field.computed ? 'computed' : field.type];
        if (!material) {
          if (['radio', 'checkbox', 'rate', 'slider'].includes(field.type)) {
            const disabled =
              readOnly ||
              states[field.name]?.readonly === true ||
              (useNodePermissions && permissionMap.get(field.name)?.readonly !== false);
            return (
              <Form.Item
                key={field.name}
                name={field.name}
                label={field.label}
                rules={[
                  {
                    required: states[field.name]?.required === true,
                    message: '请填写' + field.label,
                  },
                ]}
              >
                <DesignerControl node={field as unknown as MaterialNode} disabled={disabled} />
              </Form.Item>
            );
          }
          // RT-04：动态注册的插件物料（带 Runtime）在运行页/审批详情同样按插件组件渲染
          const plugin = materialRegistry.get(field.type);
          if (plugin?.Runtime) {
            const PluginRuntime = plugin.Runtime;
            const pluginNode = {
              id: field.name,
              type: field.type,
              name: field.name,
              label: field.label,
              props: (field.props ?? {}) as MaterialNode['props'],
            } as MaterialNode;
            return (
              <Form.Item key={field.name} name={field.name} label={field.label}>
                <PluginRuntime node={pluginNode} isMobile={false} />
              </Form.Item>
            );
          }
          return (
            <Typography.Text key={field.name} type="danger">
              未注册的组件：{field.type}
            </Typography.Text>
          );
        }

        const state = states[field.name];
        const Runtime = material.runtime;
        const options = Array.isArray(field.props?.options)
          ? (field.props.options as SelectOption[])
          : undefined;
        const min = readNumberProp(field.props, 'min');
        const max = readNumberProp(field.props, 'max');

        const rules: Array<Record<string, unknown>> = [];
        if (state?.required === true) {
          rules.push({ required: true, message: `请填写${field.label}` });
        }
        if (field.type === 'number' && min !== undefined) {
          rules.push({ type: 'number', min, message: `${field.label}不能小于 ${min}` });
        }
        if (field.type === 'number' && max !== undefined) {
          rules.push({ type: 'number', max, message: `${field.label}不能大于 ${max}` });
        }

        return (
          <Form.Item
            key={field.name}
            name={field.name}
            label={field.label}
            rules={rules.length > 0 ? rules : undefined}
          >
            <Runtime
              placeholder={field.placeholder}
              options={options}
              min={min}
              max={max}
              disabled={
                readOnly ||
                state?.readonly === true ||
                (useNodePermissions && permissionMap.get(field.name)?.readonly !== false)
              }
            />
          </Form.Item>
        );
      })}
      {readOnly || hideSubmit ? null : (
        <Form.Item>
          <Button type="primary" htmlType="submit">
            {submitText}
          </Button>
        </Form.Item>
      )}
    </Form>
  );
}
