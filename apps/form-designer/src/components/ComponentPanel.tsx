import React, { useSyncExternalStore } from 'react';
import { useDispatch } from 'react-redux';
import { DraggableMaterial } from './DraggableMaterial';
import { addField } from '../store/designerSlice';
import { materialRegistry } from '../utils/materialRegistry';

export const ComponentPanel: React.FC = () => {
  const dispatch = useDispatch();
  // 订阅注册表版本号：动态注册插件后组件面板立即刷新
  useSyncExternalStore(materialRegistry.subscribe, materialRegistry.getSnapshot);
  const materials = materialRegistry.getAll();

  const handleClickAdd = (type: string, title: string) => {
    dispatch(
      addField({
        node: {
          id: `${type}_${Date.now()}`,
          type,
          name: `${type}_${Date.now()}`,
          label: title,
          props: {},
        },
      }),
    );
  };

  return (
    <div style={{ padding: 16 }}>
      <h3>组件库</h3>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
        {materials.map((m) => (
          <DraggableMaterial
            key={`${m.type}@${m.version ?? 'default'}`}
            material={m}
            onClick={handleClickAdd}
          />
        ))}
      </div>
    </div>
  );
};
