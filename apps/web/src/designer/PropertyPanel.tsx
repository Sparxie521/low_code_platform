import { useState } from 'react';
import { Card, Empty, Input, Space, Switch, Tag, Typography } from 'antd';

import type { DesignerField } from '../model/dsl';
import { FIELD_MATERIAL_MAP } from '../materials';
import type { SelectOption } from '../materials/types';

interface PropertyPanelProps {
  field: DesignerField | undefined;
  onChange: (patch: Partial<DesignerField>) => void;
  validateName?: (name: string) => string | undefined;
}

/** 属性面板：选中字段后在这里改 label / name / 必填 / 占位符 / 选项 / 范围 / 计算表达式 */
export function PropertyPanel({ field, onChange, validateName }: PropertyPanelProps) {
  if (!field) {
    return (
      <Card size="small" title="属性" className="panel">
        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="选中画布上的字段，在这里改属性" />
      </Card>
    );
  }

  return (
    <Card
      size="small"
      title="属性"
      extra={<Tag>{FIELD_MATERIAL_MAP[field.type]?.title ?? field.type}</Tag>}
      className="panel property-panel"
    >
      {/* key 换字段时重置本地输入，避免把上一个字段的草稿带过来 */}
      <FieldEditor key={field.id} field={field} onChange={onChange} validateName={validateName} />
    </Card>
  );
}

function FieldEditor({
  field,
  onChange,
  validateName,
}: {
  field: DesignerField;
  onChange: (patch: Partial<DesignerField>) => void;
  validateName?: (name: string) => string | undefined;
}) {
  return (
    <Space direction="vertical" size={10} style={{ width: '100%' }}>
      <CommitInput
        label="标题"
        value={field.label}
        validate={(label) => (label ? undefined : '请输入字段标题')}
        onCommit={(label) => {
          onChange({ label });
        }}
      />
      <CommitInput
        label="字段名（提交时的 key）"
        value={field.name}
        validate={validateName}
        onCommit={(name) => {
          onChange({ name });
        }}
      />
      <CommitInput
        label="占位提示"
        value={field.placeholder ?? ''}
        onCommit={(placeholder) => {
          onChange({ placeholder: placeholder.trim() || undefined });
        }}
      />

      <Space align="center" size={8}>
        <Typography.Text>必填</Typography.Text>
        <Switch
          checked={field.required === true}
          onChange={(checked) => {
            onChange({ required: checked });
          }}
        />
      </Space>

      {(field.type === 'select' || field.type === 'userSelect') && (
        <CommitTextArea
          label="选项（一行一个，label=value）"
          value={formatOptions(readOptions(field))}
          onCommit={(text) => {
            const options = parseOptions(text);
            onChange({ props: { ...field.props, options } });
          }}
        />
      )}

      {field.type === 'number' && (
        <>
          <CommitInput
            label="最小值"
            value={field.props?.min === undefined ? '' : String(field.props.min)}
            validate={(text) => validateBound(text, field.props?.max, 'min')}
            onCommit={(text) => {
              onChange({ props: { ...field.props, min: parseNumber(text) } });
            }}
          />
          <CommitInput
            label="最大值"
            value={field.props?.max === undefined ? '' : String(field.props.max)}
            validate={(text) => validateBound(text, field.props?.min, 'max')}
            onCommit={(text) => {
              onChange({ props: { ...field.props, max: parseNumber(text) } });
            }}
          />
        </>
      )}

      {field.type === 'computed' && (
        <CommitInput
          label="计算表达式（如 price * qty）"
          value={field.computed ?? ''}
          onCommit={(text) => {
            onChange({ computed: text.trim() || undefined });
          }}
        />
      )}

      <Typography.Paragraph type="secondary" className="panel-hint">
        改完按 Enter 或点空白处生效；Ctrl+Z 可以撤销。
      </Typography.Paragraph>
    </Space>
  );
}

function readOptions(field: DesignerField): SelectOption[] {
  const raw = field.props?.options;
  return Array.isArray(raw) ? (raw as SelectOption[]) : [];
}

function formatOptions(options: SelectOption[]): string {
  return options.map((option) => `${option.label}=${option.value}`).join('\n');
}

function parseOptions(text: string): SelectOption[] {
  return text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const separator = line.indexOf('=');
      if (separator === -1) return { label: line, value: line };
      return { label: line.slice(0, separator).trim(), value: line.slice(separator + 1).trim() };
    });
}

function parseNumber(text: string): number | undefined {
  return text === '' ? undefined : Number(text);
}

function validateBound(text: string, other: unknown, bound: 'min' | 'max'): string | undefined {
  const value = parseNumber(text);
  if (value === undefined) return;
  if (!Number.isFinite(value)) return '请输入有效数字';
  if (typeof other !== 'number') return;
  if (bound === 'min' && value > other) return '最小值不能大于最大值';
  if (bound === 'max' && value < other) return '最大值不能小于最小值';
}

/** 输入框：本地编辑，失焦或回车才提交（一次编辑 = 一步撤销） */
function CommitInput({
  label,
  value,
  onCommit,
  validate,
}: {
  label: string;
  value: string;
  onCommit: (value: string) => void;
  validate?: (value: string) => string | undefined;
}) {
  const [draft, setDraft] = useState(value);
  const trimmed = draft.trim();
  const error = trimmed === value ? undefined : validate?.(trimmed);
  const commit = () => {
    if (error) return;
    setDraft(trimmed);
    if (trimmed !== value) onCommit(trimmed);
  };

  return (
    <label className="property-field">
      <Typography.Text type="secondary">{label}</Typography.Text>
      <Input
        size="small"
        value={draft}
        status={error ? 'error' : undefined}
        aria-invalid={Boolean(error)}
        onChange={(event) => {
          setDraft(event.target.value);
        }}
        onBlur={commit}
        onPressEnter={commit}
      />
      {error && <Typography.Text type="danger">{error}</Typography.Text>}
    </label>
  );
}

function CommitTextArea({
  label,
  value,
  onCommit,
}: {
  label: string;
  value: string;
  onCommit: (value: string) => void;
}) {
  const [draft, setDraft] = useState(value);

  return (
    <label className="property-field">
      <Typography.Text type="secondary">{label}</Typography.Text>
      <Input.TextArea
        rows={4}
        size="small"
        value={draft}
        onChange={(event) => {
          setDraft(event.target.value);
        }}
        onBlur={() => {
          if (draft !== value) onCommit(draft);
        }}
      />
    </label>
  );
}
