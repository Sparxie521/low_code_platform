import React from 'react';
import { useDrag } from 'react-dnd';

export const DraggableMaterial: React.FC<{
  material: any;
  onClick: (type: string, title: string) => void;
}> = ({ material, onClick }) => {
  const [{ isDragging }, drag] = useDrag(() => ({
    type: 'COMPONENT',
    item: { type: material.type, title: material.title },
    collect: (m) => ({ isDragging: !!m.isDragging() }),
  }));

  return (
    <div
      ref={drag as any}
      onClick={() => onClick(material.type, material.title)}
      style={{
        border: '1px solid #d9d9d9', padding: 8, textAlign: 'center',
        cursor: 'grab', background: '#fafafa', borderRadius: 4,
        opacity: isDragging ? 0.5 : 1,
      }}
    >
      {material.title}
    </div>
  );
};