import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { selectMaterial } from '../materials/fields/select';
import { textMaterial } from '../materials/fields/text';
import { createField, toFormSchema } from '../model/dsl';
import { DEVICE_BORROW_SCHEMA } from '../model/examples';
import { FormRenderer } from './FormRenderer';

describe('FormRenderer', () => {
  it('把 DSL 渲染成真实可填的表单（不依赖浏览器）', () => {
    let fields = [createField(textMaterial, [])];
    fields = [...fields, createField(selectMaterial, fields)];

    const html = renderToStaticMarkup(<FormRenderer schema={toFormSchema(fields)} />);

    expect(html).toContain('单行文本');
    expect(html).toContain('下拉选择');
    expect(html).toContain('ant-input');
    expect(html).toContain('ant-select');
    // 提交按钮（antd 会在两个汉字间插空格，所以断言 type）
    expect(html).toContain('type="submit"');
  });

  it('能把示例表单（设备借用申请）完整画出来', () => {
    const html = renderToStaticMarkup(<FormRenderer schema={DEVICE_BORROW_SCHEMA} />);

    for (const label of [
      '设备名称',
      '借用天数',
      '延期理由',
      '借用时间',
      '设备类型',
      '单价(元)',
      '数量',
      '总价(元)',
      '申请人',
      '需要培训',
    ]) {
      expect(html).toContain(label);
    }
    // 日期范围渲染出两个日期框
    expect(html.match(/type="date"/g)?.length).toBe(2);
    // 开关
    expect(html).toContain('ant-switch');
    // 计算字段是只读的，带「自动」标记
    expect(html).toContain('自动');
  });

  it('只读模式下不渲染提交按钮（审批详情页用）', () => {
    const html = renderToStaticMarkup(<FormRenderer schema={DEVICE_BORROW_SCHEMA} readOnly />);
    expect(html).not.toContain('type="submit"');
  });

  it('必填字段带校验规则标记', () => {
    const field = { ...createField(textMaterial, []), required: true };
    const html = renderToStaticMarkup(<FormRenderer schema={toFormSchema([field])} />);
    expect(html).toContain('ant-form-item-required');
  });

  it('遇到没注册的类型不崩，给出提示', () => {
    const schema = toFormSchema([
      { id: 'x', type: 'unknown-field', name: 'x_1', label: '未知字段' },
    ]);
    const html = renderToStaticMarkup(<FormRenderer schema={schema} />);
    expect(html).toContain('未注册的组件');
  });
});
