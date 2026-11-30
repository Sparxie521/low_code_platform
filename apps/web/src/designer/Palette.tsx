import { Button, Card, Space, Typography } from 'antd';
import { useDraggable } from '@dnd-kit/core';

import { FIELD_MATERIALS } from '../materials';
import type { FieldMaterial } from '../materials/types';

interface PaletteProps {
  onAdd: (material: FieldMaterial) => void;
}

/**
 * 组件面板：每个组件既能拖到画布，也能点一下直接加到末尾。
 * 拖拽 id 用 `palette:<物料名>` 前缀，和画布里的字段 id 区分开。
 */
export function Palette({ onAdd }: PaletteProps) {
  return (
    <Card size="small" title="组件" className="panel">
      <Space direction="vertical" size={8} style={{ width: '100%' }}>
        {FIELD_MATERIALS.map((material) => (
          <PaletteItem key={material.name} material={material} onAdd={onAdd} />
        ))}
      </Space>
      <Typography.Paragraph type="secondary" className="panel-hint">
        拖到画布上的任意位置，或点一下加到末尾。加上去的字段可以在右侧改属性。
      </Typography.Paragraph>
    </Card>
  );
}

function PaletteItem({
  material,
  onAdd,
}: {
  material: FieldMaterial;
  onAdd: (material: FieldMaterial) => void;
}) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    id: `palette:${material.name}`,
    data: { material: material.name },
  });

  return (
    <Button
      ref={setNodeRef}
      block
      className="palette-item"
      style={{ opacity: isDragging ? 0.5 : 1 }}
      onClick={() => onAdd(material)}
      {...listeners}
      {...attributes}
    >
      {material.title}
    </Button>
  );
}
