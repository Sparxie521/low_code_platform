import React, { memo } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { useDrop } from 'react-dnd';
import { ReactSortable } from 'react-sortablejs';
import { CopyOutlined, DeleteOutlined } from '@ant-design/icons';
import { FormRenderer } from './FormRenderer';
import {
  addField,
  copyField,
  deleteField,
  setSelectedId,
  updateField,
} from '../store/designerSlice';
import type { RootState } from '../store';
import type { MaterialDragItem, MaterialNode } from '../types/designer';
import { isContainerType } from '../utils/tree';

const CanvasItemComponent: React.FC<{ field: MaterialNode }> = ({ field }) => {
  const dispatch = useDispatch();
  const { selectedId } = useSelector((s: RootState) => s.designer);
  const isContainer = isContainerType(field.type);
  const children = field.children ?? [];

  const [{ isOver }, drop] = useDrop(() => ({
    accept: 'COMPONENT',
    drop: (item: MaterialDragItem, monitor) => {
      if (monitor.didDrop() || !isContainer) return;
      dispatch(
        addField({
          node: {
            id: `${item.type}_${Date.now()}`,
            type: item.type,
            name: `${item.type}_${Date.now()}`,
            label: item.title,
            props: {},
          },
          parentId: field.id,
        }),
      );
    },
    collect: (m) => ({ isOver: m.isOver({ shallow: true }) }),
  }));

  return (
    <div
      className="canvas-field-row"
      data-testid="canvas-field"
      data-field-id={field.id}
      ref={
        isContainer
          ? (element) => {
              drop(element);
            }
          : undefined
      }
      onClick={(e) => {
        e.stopPropagation();
        dispatch(setSelectedId(field.id));
      }}
      style={{
        position: 'relative',
        border: selectedId === field.id ? '2px solid #1890ff' : '1px dashed #e0e0e0',
        padding: 8,
        marginBottom: 8,
        background: isContainer ? (isOver ? '#e6f7ff' : '#fafafa') : '#fff',
      }}
    >
      <div style={{ fontSize: 12, color: '#666', marginBottom: 4 }}>
        {field.label} <span style={{ color: '#999' }}>({field.name})</span>
      </div>

      {isContainer ? (
        <ReactSortable
          // 必须传副本：react-sortablejs 会往元素上写 chosen/selected，直接传会改到 Redux 冻结对象
          list={children.map((child) => ({ ...child }))}
          setList={(next) => {
            const byId = new Map(children.map((child) => [child.id, child]));
            const ordered = next
              .map((item) => byId.get(String(item.id)))
              .filter((item): item is MaterialNode => Boolean(item));
            // 跨容器移动等场景由上层处理，这里只处理同容器排序
            if (ordered.length !== children.length) return;
            // 顺序没变就不写，避免污染撤销历史
            if (ordered.every((item, index) => item.id === children[index]?.id)) return;
            dispatch(updateField({ id: field.id, changes: { children: ordered }, merge: false }));
          }}
          group="nested"
          style={{ minHeight: 60, background: '#fff', border: '1px dashed #d9d9d9', padding: 8 }}
        >
          {children.map((child) => (
            <CanvasItem key={child.id} field={child} />
          ))}
        </ReactSortable>
      ) : (
        <FormRenderer node={field} disabled />
      )}

      {selectedId === field.id && (
        <div
          style={{
            position: 'absolute',
            top: 4,
            right: 4,
            background: '#1890ff',
            color: '#fff',
            padding: '2px 8px',
            borderRadius: 4,
            display: 'flex',
            gap: 8,
            zIndex: 10,
          }}
        >
          <span
            role="button"
            aria-label={`复制 ${field.label}`}
            title="复制"
            style={{ cursor: 'pointer' }}
            onClick={(e) => {
              e.stopPropagation();
              dispatch(copyField(field.id));
            }}
          >
            <CopyOutlined />
          </span>
          <span
            role="button"
            aria-label={`删除 ${field.label}`}
            title="删除"
            style={{ cursor: 'pointer' }}
            onClick={(e) => {
              e.stopPropagation();
              dispatch(deleteField(field.id));
            }}
          >
            <DeleteOutlined />
          </span>
        </div>
      )}
    </div>
  );
};

export const CanvasItem = memo(CanvasItemComponent);
