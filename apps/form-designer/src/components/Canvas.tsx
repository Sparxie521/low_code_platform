import React, { useState, useEffect } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { useDrop } from 'react-dnd';
import { ReactSortable } from 'react-sortablejs';
import { CanvasItem } from './CanvasItem';
import { addField, moveField, setSelectedId } from '../store/designerSlice';
import type { RootState } from '../store';
import type { MaterialDragItem } from '../types/designer';

export const Canvas: React.FC = () => {
  const dispatch = useDispatch();
  const { fields } = useSelector((s: RootState) => s.designer);

  const [visibleCount, setVisibleCount] = useState(20);

  useEffect(() => {
    const target = Math.max(20, fields.length);
    if (target === visibleCount) return;
    const timer = setTimeout(
      () => {
        setVisibleCount((previous) => Math.min(previous + 10, target));
      },
      target > visibleCount ? 50 : 0,
    );
    return () => clearTimeout(timer);
  }, [fields.length, visibleCount]);

  const [{ isOver }, drop] = useDrop(() => ({
    accept: 'COMPONENT',
    drop: (item: MaterialDragItem, monitor) => {
      if (monitor.didDrop()) return;
      dispatch(
        addField({
          node: {
            id: `${item.type}_${Date.now()}`,
            type: item.type,
            name: `${item.type}_${Date.now()}`,
            label: item.title,
            props: {},
          },
        }),
      );
    },
    collect: (m) => ({ isOver: m.isOver({ shallow: true }) }),
  }));

  return (
    <div
      data-testid="canvas-drop"
      ref={(element) => {
        drop(element);
      }}
      style={{
        flex: 1,
        padding: 24,
        background: isOver ? '#e6f7ff' : '#fff',
        border: '1px solid #f0f0f0',
        borderRadius: 8,
        minHeight: 600,
        overflow: 'auto',
      }}
      onClick={() => dispatch(setSelectedId(null))}
    >
      <ReactSortable
        // react-sortablejs 会直接往 list 元素上写 chosen/selected 字段，
        // 不能把 Redux(Immer 冻结) 的对象交给它，否则报 state mutation
        list={fields.map((field) => ({ ...field }))}
        setList={() => {}}
        onChange={(evt) => {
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
        <div style={{ textAlign: 'center', padding: 20, color: '#999' }}>正在加载剩余组件...</div>
      )}

      {fields.length === 0 && (
        <div style={{ textAlign: 'center', color: '#999', paddingTop: 100 }}>
          请从左侧拖拽或点击添加组件
        </div>
      )}
    </div>
  );
};
