import { registerMaterial } from '@lowcode/materials';

import { computedMaterial } from './fields/computed';
import { dateMaterial } from './fields/date';
import { dateRangeMaterial } from './fields/dateRange';
import { numberMaterial } from './fields/number';
import { selectMaterial } from './fields/select';
import { switchMaterial } from './fields/switch';
import { textMaterial } from './fields/text';
import { textareaMaterial } from './fields/textarea';
import { userSelectMaterial } from './fields/userSelect';
import type { FieldMaterial } from './types';

/**
 * 字段物料清单，顺序就是组件面板里的顺序。
 * 第 2 周 6 个；第 3 周补日期范围 / 人员选择；第 4 周补计算字段。
 */
export const FIELD_MATERIALS: FieldMaterial[] = [
  textMaterial,
  textareaMaterial,
  numberMaterial,
  selectMaterial,
  dateMaterial,
  dateRangeMaterial,
  userSelectMaterial,
  switchMaterial,
  computedMaterial,
];

/** name -> 物料，渲染器按 DSL 里的 type 查它 */
export const FIELD_MATERIAL_MAP: Record<string, FieldMaterial> = Object.fromEntries(
  FIELD_MATERIALS.map((material) => [material.name, material]),
);

let registered = false;

/**
 * 把所有字段物料注册进共享注册中心。
 * 渲染器 / 代码生成器以后只认注册中心，不直接 import 具体组件。
 */
export function registerFieldMaterials(): void {
  if (registered) return;
  FIELD_MATERIALS.forEach((material) => {
    registerMaterial(material);
  });
  registered = true;
}
