import { Button, Card, Checkbox, Empty, Space, Tag, Typography } from 'antd';

import { FIELD_MATERIAL_MAP } from '../materials';
import type { DesignerField } from '../model/dsl';

interface CanvasProps {
  fields: DesignerField[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  onRemove: (id: string) => void;
  onMove: (from: number, to: number) => void;
  onToggleRequired: (id: string, required: boolean) => void;
}

export function Canvas({
  fields,
  selectedId,
  onSelect,
  onRemove,
  onMove,
  onToggleRequired,
}: CanvasProps) {
  return (
    <Card size="small" title={`画布（${fields.length} 个字段）`} className="panel">
      {fields.length === 0 ? (
        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="点左边的组件，把字段加到画布上" />
      ) : (
        <Space direction="vertical" size={8} style={{ width: '100%' }}>
          {fields.map((field, index) => {
            const Designer = FIELD_MATERIAL_MAP[field.type]?.designer;
            return (
              <div
                key={field.id}
                className={`field-row${field.id === selectedId ? ' is-selected' : ''}`}
                onClick={() => onSelect(field.id)}
              >
                <div className="field-preview">{Designer ? <Designer /> : null}</div>
                <div className="field-meta">
                  <Typography.Text strong>{field.label}</Typography.Text>
                  <Tag>{field.name}</Tag>
                </div>
                <Space size={4}>
                  <Checkbox
                    checked={field.required === true}
                    onClick={(event) => {
                      event.stopPropagation();
                    }}
                    onChange={(event) => {
                      onToggleRequired(field.id, event.target.checked);
                    }}
                  >
                    必填
                  </Checkbox>
                  <Button
                    size="small"
                    disabled={index === 0}
                    onClick={(event) => {
                      event.stopPropagation();
                      onMove(index, index - 1);
                    }}
                  >
                    ↑
                  </Button>
                  <Button
                    size="small"
                    disabled={index === fields.length - 1}
                    onClick={(event) => {
                      event.stopPropagation();
                      onMove(index, index + 1);
                    }}
                  >
                    ↓
                  </Button>
                  <Button
                    size="small"
                    danger
                    onClick={(event) => {
                      event.stopPropagation();
                      onRemove(field.id);
                    }}
                  >
                    删除
                  </Button>
                </Space>
              </div>
            );
          })}
        </Space>
      )}
    </Card>
  );
}
