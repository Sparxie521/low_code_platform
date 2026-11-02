import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { selectMaterial } from '../materials/fields/select';
import { textMaterial } from '../materials/fields/text';
import { createField, toFormSchema } from '../model/dsl';
import { FormRenderer } from './FormRenderer';

describe('FormRenderer', () => {
  it('把 DSL 渲染成真实可填的表单（不依赖浏览器）', () => {
    let fields = [createField(textMaterial, [])];
    fields = [...fields, createField(selectMaterial, fields)];

    const html = renderToStaticMarkup(<FormRenderer schema={toFormSchema(fields)} />);

    // 标签出来了
    expect(html).toContain('单行文本');
    expect(html).toContain('下拉选择');
    // 控件出来了
    expect(html).toContain('ant-input');
    expect(html).toContain('ant-select');
    // 提交按钮出来了（antd 会在两个汉字之间插空格，所以断言 type）
    expect(html).toContain('type="submit"');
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
