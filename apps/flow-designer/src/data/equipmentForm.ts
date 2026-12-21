import type { FormField } from './orgMock';

export const equipmentForm = {
  name: '设备借用申请',
  fields: [
    { name: 'deviceName', label: '设备名称', type: 'text' },
    { name: 'value', label: '设备价值', type: 'number' },
    { name: 'days', label: '借用天数', type: 'number' },
  ] satisfies (FormField & { type: string })[],
};

const legacyFields = [
  ...equipmentForm.fields,
  { name: 'amount', label: '设备金额', type: 'number' },
];

// 旧版示例额外包含 amount，已有流程的字段权限可能仍引用它。
export function isEquipmentExample(form?: { name: string; fields: FormField[] }) {
  const expected = form?.fields?.length === 4 ? legacyFields : equipmentForm.fields;
  return (
    form?.name === equipmentForm.name &&
    form.fields?.length === expected.length &&
    expected.every(({ name, label }, i) => {
      const field = form.fields[i];
      return field?.name === name && field.label === label;
    })
  );
}

export function restoreEquipmentTypes(form: { name: string; fields: FormField[] }) {
  if (!isEquipmentExample(form) || !form.fields.every((field) => !field.type)) return form;
  return {
    ...form,
    fields: form.fields.map((field, i) => ({ ...field, type: legacyFields[i]!.type })),
  };
}
