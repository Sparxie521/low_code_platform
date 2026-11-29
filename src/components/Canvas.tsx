import React, { useState, useEffect } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { useDrop } from 'react-dnd';
import { ReactSortable } from 'react-sortablejs';
import { CanvasItem } from './CanvasItem';
import { addField, moveField, setSelectedId } from '../store/designerSlice';
import type { RootState } from '../store';

export const Canvas: React.FC = () => {
  const dispatch = useDispatch();
  const { fields } = useSelector((s: RootState) => s.designer);

  const [visibleCount, setVisibleCount] = useState(20);

  useEffect(() => {
    if (fields.length > visibleCount) {
      const timer = setTimeout(() => {
        setVisibleCount(prev => Math.min(prev + 10, fields.length));
      }, 50);
      return () => clearTimeout(timer);
    } else if (fields.length < visibleCount) {
      // 如果删除了字段，重置渲染数量
      setVisibleCount(Math.max(20, fields.length));
    }
  }, [fields.length, visibleCount]);

  const [{ isOver }, drop] = useDrop(() => ({
    accept: 'COMPONENT',
    drop: (item: any, monitor) => {
      if (monitor.didDrop()) return;
      dispatch(addField({
        node: {
          id: `${item.type}_${Date.now()}`,
          type: item.type,
          name: `${item.type}_${Date.now()}`,
          label: item.title,
          props: {},
        },
      }));
    },
    collect: (m) => ({ isOver: m.isOver({ shallow: true }) }),
  }));

  return (
    <div
      ref={drop as any}
      style={{
        flex: 1, padding: 24, background: isOver ? '#e6f7ff' : '#fff',
        border: '1px solid #f0f0f0', borderRadius: 8, minHeight: 600, overflow: 'auto',
      }}
      onClick={() => dispatch(setSelectedId(null))}
    >
      <ReactSortable
        list={fields}
        setList={() => {}}
        onChange={(evt: any) => {
          const { oldIndex, newIndex } = evt;
          if (oldIndex !== undefined && newIndex !== undefined && oldIndex !== newIndex) {
            dispatch(moveField({ oldIndex, newIndex }));
          }
        }}
        style={{ minHeight: 400 }}
      >
        {/* 只渲染前 visibleCount 个 */}
        {fields.slice(0, visibleCount).map((field) => (
          <CanvasItem key={field.id} field={field} />
        ))}
      </ReactSortable>

      {/* 如果还有没渲染的，显示加载提示 */}
      {fields.length > visibleCount && (
        <div style={{ textAlign: 'center', padding: 20, color: '#999' }}>
          正在加载剩余组件...
        </div>
      )}

      {fields.length === 0 && (
        <div style={{ textAlign: 'center', color: '#999', paddingTop: 100 }}>
          请从左侧拖拽或点击添加组件
        </div>
      )}
    </div>
  );
};
