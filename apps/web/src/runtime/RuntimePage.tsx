import { useState } from 'react';
import { Segmented, Space, Typography } from 'antd';

import { DemoRuntimePage } from './DemoRuntimePage';
import { MySQLRuntimePage } from './MySQLRuntimePage';

const { Text } = Typography;

/**
 * 运行页入口：默认接 MySQL 后端（/platform-api → 3001，Prisma 持久化）；
 * 需要看旧 JSON 文件演示时切到「演示后端」（/api → 3000）。
 */
export function RuntimePage() {
  const [backend, setBackend] = useState<'mysql' | 'demo'>('mysql');

  return (
    <Space direction="vertical" size={12} style={{ width: '100%' }}>
      <Space align="center" size={10} wrap>
        <Text strong>运行数据源</Text>
        <Segmented
          value={backend}
          onChange={(value) => setBackend(value as 'mysql' | 'demo')}
          options={[
            { label: 'MySQL 后端', value: 'mysql' },
            { label: '演示后端', value: 'demo' },
          ]}
        />
        <Text type="secondary">
          MySQL：/platform-api → 3001（Prisma 持久化）；演示：/api → 3000（JSON 文件）
        </Text>
      </Space>
      {backend === 'mysql' ? <MySQLRuntimePage /> : <DemoRuntimePage />}
    </Space>
  );
}
