import { Button, Card, Empty, Typography } from 'antd';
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
  onDuplicate: (field: DesignerField, index: number) => void;
  onMove: (from: number, to: number) => void;
}

/** 画布：整块区域是放置区，字段行可以拖动排序（dnd-kit） */
export function Canvas({
  fields,
  selectedId,
  onSelect,
  onRemove,
  onDuplicate,
  onMove,
}: CanvasProps) {
  const { setNodeRef, isOver } = useDroppable({ id: 'canvas' });

  return (
    <Card size="small" title="表单画布" className="panel">
      <div ref={setNodeRef} className={`canvas-drop${isOver ? ' is-over' : ''}`}>
        {fields.length === 0 ? (
          <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="从组件库添加字段到画布" />
        ) : (
          <SortableContext
            items={fields.map((field) => field.id)}
            strategy={verticalListSortingStrategy}
          >
            <div className="field-list">
              {fields.map((field, index) => (
                <SortableFieldRow
                  key={field.id}
                  field={field}
                  index={index}
                  total={fields.length}
                  selected={field.id === selectedId}
                  onSelect={onSelect}
                  onRemove={onRemove}
                  onDuplicate={onDuplicate}
                  onMove={onMove}
                />
              ))}
            </div>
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
  onDuplicate: (field: DesignerField, index: number) => void;
  onMove: (from: number, to: number) => void;
}

function SortableFieldRow({
  field,
  index,
  total,
  selected,
  onSelect,
  onRemove,
  onDuplicate,
  onMove,
}: RowProps) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: field.id,
  });
  const typeLabel = FIELD_MATERIAL_MAP[field.type]?.title ?? field.type;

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
      <span
        className="drag-handle"
        {...attributes}
        {...listeners}
        aria-label="拖动排序"
        tabIndex={-1}
      >
        ⋮⋮
      </span>
      <button type="button" className="field-meta" aria-pressed={selected} title={field.label}>
        <Typography.Text strong>
          {field.label}
          {field.required && (
            <span className="field-required" aria-label="必填">
              {' '}
              *
            </span>
          )}
        </Typography.Text>
        <code title={typeLabel}>{field.name}</code>
      </button>
      <div className="field-actions">
        <Button
          size="small"
          aria-label="上移"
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
          aria-label="下移"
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
        <Button
          size="small"
          onClick={(event) => {
            event.stopPropagation();
            onDuplicate(field, index);
          }}
        >
          复制
        </Button>
      </div>
    </div>
  );
}
