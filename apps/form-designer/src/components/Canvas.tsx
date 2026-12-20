import React, { useState, useEffect, useMemo } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { useDrop } from 'react-dnd';
import { ReactSortable } from 'react-sortablejs';
import { CanvasItem } from './CanvasItem';
import { addField, reorderFields, setSelectedId } from '../store/designerSlice';
import type { RootState } from '../store';
import type { MaterialDragItem } from '../types/designer';

export const Canvas: React.FC = () => {
  const dispatch = useDispatch();
  const fields = useSelector((s: RootState) => s.designer.fields);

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

  // 交给 SortableJS 的列表副本（避免它改写 Redux 冻结对象）
  const sortableList = useMemo(() => fields.map((field) => ({ ...field })), [fields]);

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
        list={sortableList}
        setList={(next) => {
          // 以拖拽结束后的实际顺序回写 Redux：只取已知 id，避免 SortableJS 的哨兵项
          const known = new Set(fields.map((field) => field.id));
          const ids = next.map((item) => item.id).filter((id) => known.has(id));
          if (ids.length !== fields.length) return;
          dispatch(reorderFields(ids));
        }}
        animation={0}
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
