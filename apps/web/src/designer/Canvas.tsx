import { Button, Card, Checkbox, Empty, Space, Tag, Typography } from 'antd';
import { useDroppable } from '@dnd-kit/core';
import { SortableContext, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';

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

/** 画布：整块区域是放置区，字段行可以拖动排序（dnd-kit） */
export function Canvas({
  fields,
  selectedId,
  onSelect,
  onRemove,
  onMove,
  onToggleRequired,
}: CanvasProps) {
  const { setNodeRef, isOver } = useDroppable({ id: 'canvas' });

  return (
    <Card size="small" title={`画布（${fields.length} 个字段）`} className="panel">
      <div ref={setNodeRef} className={`canvas-drop${isOver ? ' is-over' : ''}`}>
        {fields.length === 0 ? (
          <Empty
            image={Empty.PRESENTED_IMAGE_SIMPLE}
            description="把左边的组件拖进来，或点一下加到画布"
          />
        ) : (
          <SortableContext
            items={fields.map((field) => field.id)}
            strategy={verticalListSortingStrategy}
          >
            <Space direction="vertical" size={8} style={{ width: '100%' }}>
              {fields.map((field, index) => (
                <SortableFieldRow
                  key={field.id}
                  field={field}
                  index={index}
                  total={fields.length}
                  selected={field.id === selectedId}
                  onSelect={onSelect}
                  onRemove={onRemove}
                  onMove={onMove}
                  onToggleRequired={onToggleRequired}
                />
              ))}
            </Space>
          </SortableContext>
        )}
      </div>
    </Card>
  );
}

interface RowProps {
  field: DesignerField;
  index: number;
  total: number;
  selected: boolean;
  onSelect: (id: string) => void;
  onRemove: (id: string) => void;
  onMove: (from: number, to: number) => void;
  onToggleRequired: (id: string, required: boolean) => void;
}

function SortableFieldRow({
  field,
  index,
  total,
  selected,
  onSelect,
  onRemove,
  onMove,
  onToggleRequired,
}: RowProps) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: field.id,
  });
  const Designer = FIELD_MATERIAL_MAP[field.type]?.designer;

  return (
    <div
      ref={setNodeRef}
      style={{
        transform: CSS.Transform.toString(transform),
        transition,
        opacity: isDragging ? 0.4 : 1,
      }}
      className={`field-row${selected ? ' is-selected' : ''}`}
      onClick={() => onSelect(field.id)}
      data-field-id={field.id}
    >
      <span className="drag-handle" {...attributes} {...listeners} title="拖动排序">
        ⋮⋮
      </span>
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
          disabled={index === total - 1}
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
}
