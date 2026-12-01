import type { FormFieldSchema } from '@lowcode/dsl-schema';

export interface ValidationError {
  /** 字段 name */
  field: string;
  label: string;
  message: string;
}

export interface ValidationResult {
  valid: boolean;
  errors: ValidationError[];
  values: Record<string, unknown>;
}

/** 空值判定：undefined / null / 空串 / 空数组 / 日期范围两头都空 */
export function isEmptyValue(value: unknown): boolean {
  if (value === undefined || value === null || value === '') return true;
  if (Array.isArray(value)) return value.every(isEmptyValue);
  if (typeof value === 'object') {
    const range = value as { start?: string; end?: string };
    return !range.start && !range.end;
  }
  return false;
}

function readNumberProp(field: FormFieldSchema, key: 'min' | 'max'): number | undefined {
  return typeof field.props?.[key] === 'number' ? field.props[key] : undefined;
}

/**
 * 表单校验（纯函数，不依赖 React / antd）。
 *
 * 覆盖本周范围：必填、数字 min/max、日期范围先后。
 * 联动（visibleWhen / computed）留到第 4 周，等 A 的表达式包。
 */
export function validateValues(
  fields: FormFieldSchema[],
  values: Record<string, unknown>,
): ValidationResult {
  const errors: ValidationError[] = [];

  for (const field of fields) {
    const value = values[field.name];

    if (field.required === true && isEmptyValue(value)) {
      errors.push({ field: field.name, label: field.label, message: `请填写${field.label}` });
      continue;
    }
    if (isEmptyValue(value)) continue;

    if (field.type === 'number') {
      if (typeof value !== 'number' || Number.isNaN(value)) {
        errors.push({ field: field.name, label: field.label, message: `${field.label}必须是数字` });
        continue;
      }
      const min = readNumberProp(field, 'min');
      const max = readNumberProp(field, 'max');
      if (min !== undefined && value < min) {
        errors.push({
          field: field.name,
          label: field.label,
          message: `${field.label}不能小于 ${min}`,
        });
      }
      if (max !== undefined && value > max) {
        errors.push({
          field: field.name,
          label: field.label,
          message: `${field.label}不能大于 ${max}`,
        });
      }
    }

    if (field.type === 'dateRange') {
      const range = value as { start?: string; end?: string };
      if ((range.start && !range.end) || (!range.start && range.end)) {
        errors.push({
          field: field.name,
          label: field.label,
          message: `请把${field.label}的开始和结束都填上`,
        });
      } else if (range.start && range.end && range.start > range.end) {
        errors.push({
          field: field.name,
          label: field.label,
          message: `${field.label}的结束日期不能早于开始日期`,
        });
      }
    }
  }

  return { valid: errors.length === 0, errors, values };
}
