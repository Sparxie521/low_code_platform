import { useState } from 'react';
import { Button, Card, Input, Typography } from 'antd';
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
  const [query, setQuery] = useState('');
  const keyword = query.trim().toLowerCase();
  const materials = FIELD_MATERIALS.filter(
    (material) => material.title.includes(keyword) || material.name.toLowerCase().includes(keyword),
  );

  return (
    <Card size="small" title="组件库" className="panel">
      <Input
        allowClear
        placeholder="搜索组件"
        aria-label="搜索组件"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
      />
      <div className="palette-items">
        {materials.map((material) => (
          <PaletteItem key={material.name} material={material} onAdd={onAdd} />
        ))}
        {materials.length === 0 && (
          <Typography.Text type="secondary">没有匹配的组件</Typography.Text>
        )}
      </div>
      <Typography.Paragraph type="secondary" className="panel-hint">
        点击添加，也可拖入画布。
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
      <span className="palette-add" aria-hidden="true">
        +
      </span>
      {material.title}
    </Button>
  );
}
