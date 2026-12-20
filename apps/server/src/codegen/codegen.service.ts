import { createHash } from 'node:crypto';

import { Injectable } from '@nestjs/common';
import JSZip from 'jszip';

import { ApiError } from '../common/api-error';
import { checksumOf } from '../common/dsl-validator';
import { PrismaService } from '../prisma/prisma.service';

interface CodegenBody {
  versionId?: number;
  appKey?: string;
  formId?: number;
  flowId?: number;
  formDsl?: { fields?: Array<Record<string, unknown>> };
  flowDsl?: {
    nodes?: Array<Record<string, unknown>>;
    edges?: Array<Record<string, unknown>>;
  };
}

interface RawRule {
  triggerField?: string;
  operator?: string;
  value?: string | number | boolean;
  action?: string;
}

interface RawField {
  name?: string;
  label?: string;
  type?: string;
  required?: boolean;
  visibleWhen?: string;
  defaultValue?: unknown;
  /** 字段联动规则（show/hide/required/readonly），R26：导出工程必须保留 */
  rules?: RawRule[];
  props?: Record<string, unknown>;
  children?: RawField[];
}

/** RT-04：导出代码生成支持的内置字段类型（其余视为动态插件字段，降级只读展示） */
const CODEGEN_KNOWN_TYPES = new Set([
  'input',
  'text',
  'textarea',
  'number',
  'inputNumber',
  'select',
  'date',
  'datePicker',
  'dateRange',
  'switch',
  'radio',
  'checkbox',
  'slider',
  'upload',
  'computed',
  'group',
  'grid',
]);

export interface CodegenResult {
  buffer: Buffer;
  zipSha256: string;
  filename: string;
  checksum: string;
  versionId: number | null;
  formVersion: number | null;
  flowVersion: number | null;
  summary: Record<string, unknown>;
}

@Injectable()
export class CodegenService {
  constructor(private readonly prisma: PrismaService) {}

  async generateProject(body: CodegenBody): Promise<CodegenResult> {
    const source = await this.resolveSource(body);
    const fields = (source.formDsl.fields ?? []) as RawField[];
    const nodes = (source.flowDsl.nodes ?? []) as Array<
      Record<string, unknown>
    >;
    const checksum = checksumOf({ form: source.formDsl, flow: source.flowDsl });
    const summary = {
      formId: source.formId,
      flowId: source.flowId,
      versionId: source.versionId,
      formVersion: source.formVersion,
      flowVersion: source.flowVersion,
      appKey: source.appKey,
      checksum,
      fieldCount: countFields(fields),
      nodeCount: nodes.length,
      generatedAt: new Date().toISOString(),
      generator: 'lowcode-codegen/1.0',
      notes: [
        '干净目录执行 npm install && npm run dev 即可启动',
        '字段、必填校验、visibleWhen 与联动规则（show/hide/required）与发布快照一致',
        'npm run lint / npm run format 分别执行 ESLint 与 Prettier',
      ],
    };

    const zip = new JSZip();
    const formCode = await this.formatTsx(this.renderFormPage(fields));
    zip.file('src/FormPage.tsx', formCode);
    zip.file('src/main.tsx', await this.formatTsx(this.renderMain()));
    zip.file(
      'src/flowDefinition.ts',
      await this.formatTs(this.renderFlowDefinition(source.flowDsl)),
    );
    zip.file(
      'src/styles.css',
      'body {\n  margin: 0;\n  background: #f5f5f5;\n}\n',
    );
    zip.file('index.html', this.renderHtml());
    zip.file('vite.config.ts', await this.formatTs(this.renderViteConfig()));
    // R26：tsconfig 也用 Prettier 格式化，保证 `npm run format:check` 对原包通过
    zip.file('tsconfig.json', await this.formatJson(this.tsconfig()));
    zip.file('tsconfig.node.json', await this.formatJson(this.tsconfigNode()));
    zip.file(
      'package.json',
      JSON.stringify(this.packageJson(source), null, 2) + '\n',
    );
    zip.file('eslint.config.js', this.renderEslint());
    zip.file(
      '.prettierrc',
      JSON.stringify(this.prettierConfig(), null, 2) + '\n',
    );
    zip.file('.gitignore', 'node_modules\ndist\n.DS_Store\n');
    zip.file('EXPORT_SUMMARY.json', JSON.stringify(summary, null, 2) + '\n');
    zip.file('README.md', this.renderReadme(summary));

    const buffer = await zip.generateAsync({ type: 'nodebuffer' });
    // ZIP 二进制的 SHA-256，供客户端校验下载完整性（FT-04a：响应头与压缩包一致）
    const zipSha256 = createHash('sha256').update(buffer).digest('hex');
    const slug = String(source.formName || 'lowcode-form')
      .replace(/[^\w\u4e00-\u9fa5-]+/g, '-')
      .slice(0, 40);
    return {
      buffer,
      zipSha256,
      filename: `${slug || 'lowcode-form'}-v${source.versionId ?? source.formVersion ?? 1}.zip`,
      checksum,
      versionId: source.versionId,
      formVersion: source.formVersion,
      flowVersion: source.flowVersion,
      summary,
    };
  }

  // ---------- 数据来源 ----------
  private async resolveSource(body: CodegenBody) {
    if (body.versionId || body.appKey) {
      const published = body.versionId
        ? await this.prisma.publishedVersion.findUnique({
            where: { id: body.versionId },
          })
        : await this.currentPublished(body.appKey!);
      if (!published)
        throw new ApiError(
          'RESOURCE_NOT_FOUND',
          '发布版本不存在或应用尚未发布',
        );
      return {
        formDsl: published.formSnapshot as { fields?: RawField[] },
        flowDsl: published.flowSnapshot as {
          nodes?: Array<Record<string, unknown>>;
        },
        formId: published.formId,
        flowId: published.flowId,
        versionId: published.id,
        formVersion: published.formVersion,
        flowVersion: published.flowVersion,
        appKey: published.appKey,
        formName: `app-${published.appKey}`,
      };
    }
    if (body.formId && body.flowId) {
      const [form, flow] = await Promise.all([
        this.prisma.formDefinition.findUnique({ where: { id: body.formId } }),
        this.prisma.flowDefinition.findUnique({ where: { id: body.flowId } }),
      ]);
      if (!form) throw new ApiError('RESOURCE_NOT_FOUND', '表单不存在');
      if (!flow) throw new ApiError('FLOW_NOT_FOUND');
      return {
        formDsl: form.dslJson as { fields?: RawField[] },
        flowDsl: flow.dslJson as { nodes?: Array<Record<string, unknown>> },
        formId: form.id,
        flowId: flow.id,
        versionId: null,
        formVersion: form.version,
        flowVersion: flow.version,
        appKey: `flow:${flow.id}`,
        formName: form.name,
      };
    }
    if (body.formDsl && body.flowDsl) {
      return {
        formDsl: body.formDsl as { fields?: RawField[] },
        flowDsl: body.flowDsl as { nodes?: Array<Record<string, unknown>> },
        formId: null,
        flowId: null,
        versionId: null,
        formVersion: null,
        flowVersion: null,
        appKey: null,
        formName: 'lowcode-form',
      };
    }
    throw new ApiError('VALIDATION_ERROR', '缺少导出数据源', [
      {
        field: 'versionId',
        reason: '请传 versionId / appKey，或 formId+flowId，或 formDsl+flowDsl',
      },
    ]);
  }

  private async currentPublished(appKey: string) {
    const pointer = await this.prisma.appPointer.findUnique({
      where: { appKey },
    });
    if (!pointer) return null;
    return this.prisma.publishedVersion.findUnique({
      where: { id: pointer.publishedVersionId },
    });
  }

  // ---------- 代码生成 ----------
  private renderFormPage(fields: RawField[]): string {
    const used = collectComponents(fields);
    const importNames = ['Button', 'Card', 'Form', 'message'];
    if (used.has('Input')) importNames.splice(3, 0, 'Input');
    if (used.has('InputNumber')) importNames.push('InputNumber');
    if (used.has('Select')) importNames.push('Select');
    if (used.has('DatePicker')) importNames.push('DatePicker');
    if (used.has('Switch')) importNames.push('Switch');
    const hasVisibility = hasVisibleWhen(fields) || hasRules(fields);
    const imports = [
      "import React from 'react';",
      `import { ${importNames.join(', ')} } from 'antd';`,
      "import flowDefinition from './flowDefinition';",
    ];
    const lines: string[] = [];
    lines.push(imports.join('\n'));
    lines.push('');
    lines.push('interface FormValues {');
    lines.push('  [key: string]: unknown;');
    lines.push('}');
    lines.push('');
    if (hasVisibleWhen(fields)) {
      lines.push(
        'const evalVisible = (values: FormValues, expression?: string): boolean => {',
      );
      lines.push('  if (!expression) return true;');
      lines.push('  try {');
      lines.push('    const keys = Object.keys(values);');
      lines.push(
        '    const fn = new Function(...keys, `return ${expression};`) as (...args: unknown[]) => unknown;',
      );
      lines.push('    return fn(...keys.map((key) => values[key])) === true;');
      lines.push('  } catch {');
      lines.push('    return true;');
      lines.push('  }');
      lines.push('};');
      lines.push('');
    }
    if (hasRules(fields)) {
      // R26：联动规则（show / hide / required）运行时求值，与设计器预览语义一致
      lines.push('interface FieldRule {');
      lines.push('  triggerField: string;');
      lines.push('  operator: string;');
      lines.push('  value: string | number | boolean;');
      lines.push('  action: string;');
      lines.push('}');
      lines.push('');
      lines.push(
        'const ruleMatches = (values: FormValues, rule: FieldRule): boolean => {',
      );
      lines.push('  const left = values[rule.triggerField];');
      lines.push('  if (left === undefined || left === null) return false;');
      lines.push('  const right = rule.value;');
      lines.push('  switch (rule.operator) {');
      lines.push("    case '>': return Number(left) > Number(right);");
      lines.push("    case '<': return Number(left) < Number(right);");
      lines.push("    case '>=': return Number(left) >= Number(right);");
      lines.push("    case '<=': return Number(left) <= Number(right);");
      lines.push(
        "    case '==': return left === right || String(left) === String(right);",
      );
      lines.push(
        "    case '!=': return !(left === right || String(left) === String(right));",
      );
      lines.push('    default: return false;');
      lines.push('  }');
      lines.push('};');
      lines.push('');
      lines.push(
        'const evalRules = (values: FormValues, rules: FieldRule[]): { hidden: boolean; required: boolean } => {',
      );
      lines.push(
        "  let hidden = rules.some((rule) => rule.action === 'show');",
      );
      lines.push('  let required = false;');
      lines.push('  for (const rule of rules) {');
      lines.push('    if (!ruleMatches(values, rule)) continue;');
      lines.push("    if (rule.action === 'hide') hidden = true;");
      lines.push("    else if (rule.action === 'required') required = true;");
      lines.push("    else if (rule.action === 'show') hidden = false;");
      lines.push('  }');
      lines.push('  return { hidden, required };');
      lines.push('};');
      lines.push('');
    }
    lines.push('const FormPage: React.FC = () => {');
    lines.push('  const [form] = Form.useForm<FormValues>();');
    if (hasVisibility) {
      lines.push(
        '  const values = (Form.useWatch([], form) ?? {}) as FormValues;',
      );
      lines.push('');
    }
    lines.push('  const onFinish = (payload: FormValues) => {');
    lines.push("    message.success('提交成功，即将发起流程');");
    lines.push("    console.log('表单快照:', payload);");
    lines.push(
      "    console.log('流程定义版本:', (flowDefinition as { version?: number }).version ?? 1);",
    );
    lines.push('  };');
    lines.push('');
    lines.push('  return (');
    lines.push(
      '    <Card title="低代码导出表单" style={{ maxWidth: 720, margin: \'40px auto\' }}>',
    );
    lines.push(
      '      <Form form={form} layout="vertical" onFinish={onFinish}>',
    );
    lines.push(
      this.renderFields(fields, { values: 'values', path: 'fields', depth: 0 }),
    );
    lines.push('        <Form.Item>');
    lines.push('          <Button type="primary" htmlType="submit" block>');
    lines.push('            提交审批');
    lines.push('          </Button>');
    lines.push('        </Form.Item>');
    lines.push('      </Form>');
    lines.push('    </Card>');
    lines.push('  );');
    lines.push('};');
    lines.push('');
    lines.push('export default FormPage;');
    lines.push('');
    return lines.join('\n');
  }

  private renderFields(
    fields: RawField[],
    ctx: { values: string; path: string; depth: number },
  ): string {
    const pad = '        ';
    const items: string[] = [];
    fields.forEach((field, index) => {
      const type = field.type || 'input';
      const name = field.name || `field_${index}`;
      const label = escapeJs(field.label || name);
      const labelAttr = label.replace(/"/g, '&quot;');
      const fieldPath = `${ctx.path}[${index}]`;
      if (type === 'group') {
        items.push(
          `${pad}<Card size="small" title="${labelAttr}" style={{ marginBottom: 16 }}>`,
        );
        items.push(
          this.renderFields(field.children ?? [], {
            ...ctx,
            path: `${fieldPath}.children`,
            depth: ctx.depth + 1,
          }),
        );
        items.push(`${pad}</Card>`);
        return;
      }
      // RT-04：动态插件字段（非内置类型）——导出的 React 工程无法携带插件 Runtime，
      // 降级为只读展示其最新值（如评分 4），且不绑定 Form.Item name（避免被表单值覆盖）
      if (!CODEGEN_KNOWN_TYPES.has(type)) {
        const rawProps = (field.props ?? {}) as Record<string, unknown>;
        const rawValue = rawProps.value ?? field.defaultValue;
        const valueAttr =
          rawValue !== undefined && rawValue !== null
            ? ` value={${JSON.stringify(String(rawValue))}}`
            : '';
        items.push(`${pad}<Form.Item label="${labelAttr}">`);
        items.push(
          `${pad}  <Input readOnly${valueAttr} placeholder="插件字段 ${escapeJs(type)}（导出降级只读）" />`,
        );
        items.push(`${pad}</Form.Item>`);
        return;
      }
      // R26：字段联动规则（show/hide → 显隐；required → 动态必填）
      const fieldRules =
        Array.isArray(field.rules) && field.rules.length > 0
          ? field.rules
          : null;
      const rulesJson = fieldRules ? JSON.stringify(fieldRules) : '';
      let requiredExpr: string;
      if (fieldRules) {
        const dynamicRequired = field.required
          ? 'true'
          : `evalRules(${ctx.values}, ${rulesJson}).required`;
        requiredExpr = `[{ required: ${dynamicRequired}, message: '请填写${label}' }]`;
      } else {
        requiredExpr = field.required
          ? `[{ required: true, message: '请填写${label}' }]`
          : '[]';
      }
      const rules = requiredExpr;
      const control = this.renderControl(type, label, field);
      const jsx = [
        `${pad}  <Form.Item`,
        `${pad}    label="${labelAttr}"`,
        `${pad}    name="${name}"`,
        `${pad}    rules={${rules}}`,
        `${pad}  >`,
        `${pad}    ${control}`,
        `${pad}  </Form.Item>`,
      ].join('\n');
      const conditions: string[] = [];
      if (field.visibleWhen) {
        conditions.push(
          `evalVisible(${ctx.values}, '${escapeJs(field.visibleWhen)}')`,
        );
      }
      if (fieldRules) {
        conditions.push(`!evalRules(${ctx.values}, ${rulesJson}).hidden`);
      }
      if (conditions.length > 0) {
        items.push(`${pad}{${conditions.join(' && ')} ? (`);
        items.push(jsx);
        items.push(`${pad}) : null}`);
      } else {
        items.push(jsx);
      }
    });
    return items.join('\n');
  }

  private renderControl(type: string, label: string, field: RawField): string {
    const props = (field.props ?? {}) as Record<string, unknown>;
    if (type === 'number' || type === 'inputNumber') {
      const extra = [
        props.min !== undefined ? `min={${Number(props.min)}}` : '',
        props.max !== undefined ? `max={${Number(props.max)}}` : '',
      ]
        .filter(Boolean)
        .join(' ');
      return `<InputNumber style={{ width: '100%' }} ${extra} placeholder="请输入${label}" />`;
    }
    if (type === 'textarea') {
      return `<Input.TextArea rows={3} placeholder="请输入${label}" />`;
    }
    if (type === 'select') {
      const rawOptions = Array.isArray(props.options)
        ? (props.options as unknown[])
        : [];
      const options = rawOptions.map((option) => {
        if (typeof option === 'string') return { label: option, value: option };
        const obj = option as Record<string, unknown>;
        return {
          label: String(obj.label ?? obj.value ?? ''),
          value: obj.value ?? obj.label ?? '',
        };
      });
      return `<Select options={${JSON.stringify(options)}} placeholder="请选择${label}" />`;
    }
    if (type === 'date' || type === 'datePicker') {
      return `<DatePicker style={{ width: '100%' }} placeholder="请选择${label}" />`;
    }
    if (type === 'switch') {
      return '<Switch />';
    }
    // RT-04：动态插件字段在导出工程里无法序列化 Runtime，降级为只读展示其 props.value（如评分 4）
    if (!['input', 'text'].includes(type)) {
      const rawProps = (field.props ?? {}) as Record<string, unknown>;
      const pluginValue = rawProps.value ?? field.defaultValue ?? undefined;
      if (pluginValue !== undefined && pluginValue !== null) {
        return `<Input readOnly value={${JSON.stringify(String(pluginValue))}} placeholder="插件字段 ${escapeJs(type)}（导出降级只读）" />`;
      }
      return `<Input readOnly placeholder="插件字段 ${escapeJs(type)}（导出降级只读）" />`;
    }
    return `<Input placeholder="请输入${label}" />`;
  }

  private renderMain(): string {
    return [
      "import React from 'react';",
      "import ReactDOM from 'react-dom/client';",
      "import 'antd/dist/reset.css';",
      "import FormPage from './FormPage';",
      "import './styles.css';",
      '',
      "ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(",
      '  <React.StrictMode>',
      '    <FormPage />',
      '  </React.StrictMode>,',
      ');',
      '',
    ].join('\n');
  }

  private renderFlowDefinition(flowDsl: unknown): string {
    return `const flowDefinition = ${JSON.stringify(flowDsl, null, 2)} as const;\n\nexport default flowDefinition;\n`;
  }

  private renderHtml(): string {
    return `<!doctype html>
<html lang="zh-CN">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>低代码导出表单</title>
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="/src/main.tsx"></script>
  </body>
</html>
`;
  }

  private renderViteConfig(): string {
    return `import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: { port: 5173, host: true },
});
`;
  }

  private renderEslint(): string {
    return `import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import reactHooks from 'eslint-plugin-react-hooks';

export default tseslint.config(
  { ignores: ['dist'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['**/*.{ts,tsx}'],
    plugins: { 'react-hooks': reactHooks },
    rules: {
      ...reactHooks.configs.recommended.rules,
      '@typescript-eslint/no-explicit-any': 'off',
    },
  },
);
`;
  }

  private packageJson(source: { formName?: string }) {
    return {
      name:
        (source.formName || 'lowcode-export')
          .replace(/[^\w-]+/g, '-')
          .toLowerCase() || 'lowcode-export',
      version: '1.0.0',
      private: true,
      type: 'module',
      scripts: {
        dev: 'vite',
        build: 'tsc -b && vite build',
        preview: 'vite preview',
        lint: 'eslint . --max-warnings=0',
        format: 'prettier --write .',
        'format:check': 'prettier --check .',
      },
      dependencies: {
        antd: '^5.21.0',
        dayjs: '^1.11.13',
        react: '^18.3.1',
        'react-dom': '^18.3.1',
      },
      devDependencies: {
        '@eslint/js': '^9.15.0',
        '@types/react': '^18.3.12',
        '@types/react-dom': '^18.3.1',
        '@vitejs/plugin-react': '^4.3.3',
        eslint: '^9.15.0',
        'eslint-plugin-react-hooks': '^5.0.0',
        prettier: '^3.3.3',
        typescript: '^5.6.3',
        'typescript-eslint': '^8.15.0',
        vite: '^5.4.11',
      },
    };
  }

  private tsconfig() {
    return {
      compilerOptions: {
        target: 'ES2020',
        useDefineForClassFields: true,
        lib: ['ES2020', 'DOM', 'DOM.Iterable'],
        module: 'ESNext',
        skipLibCheck: true,
        moduleResolution: 'bundler',
        allowImportingTsExtensions: true,
        resolveJsonModule: true,
        isolatedModules: true,
        noEmit: true,
        jsx: 'react-jsx',
        strict: true,
        noUnusedLocals: true,
        noUnusedParameters: true,
      },
      include: ['src'],
      references: [{ path: './tsconfig.node.json' }],
    };
  }

  private tsconfigNode() {
    return {
      compilerOptions: {
        composite: true,
        skipLibCheck: true,
        module: 'ESNext',
        moduleResolution: 'bundler',
        allowSyntheticDefaultImports: true,
        strict: true,
      },
      include: ['vite.config.ts'],
    };
  }

  private prettierConfig() {
    return {
      printWidth: 100,
      tabWidth: 2,
      useTabs: false,
      semi: true,
      singleQuote: true,
      trailingComma: 'all',
      bracketSpacing: true,
      arrowParens: 'always',
      endOfLine: 'lf',
    };
  }

  private renderReadme(summary: Record<string, unknown>): string {
    return `# 低代码导出工程

由低代码平台自动生成，数据来自发布快照。

## 启动

\`\`\`bash
npm install
npm run dev
\`\`\`

浏览器打开终端提示的地址（默认 http://localhost:5173）。

## 校验

\`\`\`bash
npm run format:check
npm run lint
npm run build
\`\`\`

## 导出摘要

- 表单版本：${summary.formVersion ?? '-'}
- 流程版本：${summary.flowVersion ?? '-'}
- 发布版本 id：${summary.versionId ?? '-'}
- 校验和：${summary.checksum}
- 字段数：${summary.fieldCount}
- 节点数：${summary.nodeCount}
`;
  }

  private async formatTs(code: string): Promise<string> {
    return this.tryPrettier(code, 'typescript');
  }

  private async formatTsx(code: string): Promise<string> {
    return this.tryPrettier(code, 'typescript');
  }

  private async formatJson(value: unknown): Promise<string> {
    return this.tryPrettier(JSON.stringify(value, null, 2) + '\n', 'json');
  }

  private async tryPrettier(code: string, parser: string): Promise<string> {
    try {
      const prettier = await import('prettier');
      return await prettier.format(code, {
        parser,
        singleQuote: true,
        printWidth: 100,
        trailingComma: 'all',
      });
    } catch {
      return code;
    }
  }
}

function countFields(fields: RawField[]): number {
  return fields.reduce(
    (total, field) =>
      total + 1 + (field.children ? countFields(field.children) : 0),
    0,
  );
}

function hasVisibleWhen(fields: RawField[]): boolean {
  return fields.some(
    (field) =>
      Boolean(field.visibleWhen) || hasVisibleWhen(field.children ?? []),
  );
}

/** R26：存在联动规则时生成的表单需要订阅 values 并动态求值 */
function hasRules(fields: RawField[]): boolean {
  return fields.some(
    (field) =>
      (Array.isArray(field.rules) && field.rules.length > 0) ||
      hasRules(field.children ?? []),
  );
}

function collectComponents(fields: RawField[]): Set<string> {
  const used = new Set<string>();
  for (const field of fields) {
    const type = field.type || 'input';
    if (type === 'number' || type === 'inputNumber') used.add('InputNumber');
    else if (type === 'select') used.add('Select');
    else if (type === 'date' || type === 'datePicker') used.add('DatePicker');
    else if (type === 'switch') used.add('Switch');
    else used.add('Input');
    for (const child of collectComponents(field.children ?? []))
      used.add(child);
  }
  return used;
}

function escapeJs(text: string): string {
  return text.replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/\n/g, ' ');
}
