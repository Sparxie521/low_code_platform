import { Button, Card, Space, Typography } from 'antd';

import { FIELD_MATERIALS } from '../materials';
import type { FieldMaterial } from '../materials/types';

interface PaletteProps {
  onAdd: (material: FieldMaterial) => void;
}

export function Palette({ onAdd }: PaletteProps) {
  return (
    <Card size="small" title="组件" className="panel">
      <Space direction="vertical" size={8} style={{ width: '100%' }}>
        {FIELD_MATERIALS.map((material) => (
          <Button key={material.name} block onClick={() => onAdd(material)}>
            {material.title}
          </Button>
        ))}
      </Space>
      <Typography.Paragraph type="secondary" className="panel-hint">
        第 2 周先做成点击添加；第 3 周 B 接上 React-DnD 后换成拖拽，组件本身不用改。
      </Typography.Paragraph>
    </Card>
  );
}
