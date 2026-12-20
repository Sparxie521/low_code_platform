import React from 'react';
import { useDrag } from 'react-dnd';
import type { FormMaterial, MaterialDragItem } from '../types/designer';

export const DraggableMaterial: React.FC<{
  material: FormMaterial;
  onClick: (material: MaterialDragItem) => void;
}> = ({ material, onClick }) => {
  const [{ isDragging }, drag] = useDrag<MaterialDragItem, unknown, { isDragging: boolean }>(
    () => ({
      type: 'COMPONENT',
      item: { type: material.type, title: material.title, defaultProps: material.defaultProps },
      collect: (monitor) => ({ isDragging: monitor.isDragging() }),
    }),
    [material],
  );

  return (
    <div
      role="button"
      aria-label={material.title}
      data-testid="palette-item"
      ref={(element) => {
        drag(element);
      }}
      onClick={() => onClick(material)}
      style={{
        border: '1px solid #d9d9d9',
        padding: 8,
        textAlign: 'center',
        cursor: 'grab',
        background: '#fafafa',
        borderRadius: 4,
        opacity: isDragging ? 0.5 : 1,
      }}
    >
      {material.title}
    </div>
  );
};
