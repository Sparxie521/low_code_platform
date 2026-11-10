import type { ComponentType } from 'react';

import type { MaterialDefinition } from '@lowcode/materials';

/** 下拉选项（暂存在字段的 props.options 里，等 A 的 Schema v1 定稿再搬到正式位置） */
export interface SelectOption {
  label: string;
  value: string;
}

/** 日期范围的值：两个 YYYY-MM-DD 字符串 */
export interface DateRangeValue {
  start?: string;
  end?: string;
}

/** 每个物料在「运行态」和「设计态」都只接收这几个属性，由 Form.Item 注入 value / onChange */
export interface FieldControlProps {
  value?: unknown;
  onChange?: (value: unknown) => void;
  placeholder?: string;
  options?: SelectOption[];
  min?: number;
  max?: number;
  disabled?: boolean;
}

/**
 * 字段物料：在 packages/materials 的通用协议上，补上前端需要的两个渲染函数。
 * 新增一个组件 = 加一个文件 + 在 index.ts 里注册，不需要改画布和渲染器。
 */
export interface FieldMaterial extends MaterialDefinition {
  kind: 'field';
  /** 运行态：用户在预览里填表时用的真实组件 */
  runtime: ComponentType<FieldControlProps>;
  /** 设计态：画布上的缩略展示 */
  designer: ComponentType<FieldControlProps>;
  defaultProps: {
    label: string;
    placeholder?: string;
    options?: SelectOption[];
    required?: boolean;
    min?: number;
    max?: number;
  };
}
