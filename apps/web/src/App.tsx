import { Alert, Button, Card, Col, Divider, Layout, Row, Space, Tag, Typography } from 'antd';

import { addField, clearFields, removeField } from './store/designerSlice';
import { useAppDispatch, useAppSelector } from './store/hooks';

const { Header, Content, Footer } = Layout;
const { Title, Paragraph, Text } = Typography;

interface ModuleStatus {
  name: string;
  owner: string;
  status: string;
  color: string;
  note: string;
}

const moduleStatus: ModuleStatus[] = [
  {
    name: '仓库与工程化',
    owner: 'E',
    status: '第 1 周已完成',
    color: 'green',
    note: 'pnpm monorepo、ESLint / Prettier / Husky、GitHub Actions',
  },
  {
    name: '表单 DSL / 流程 DSL',
    owner: 'A',
    status: '第 2 周交付',
    color: 'blue',
    note: '当前是草案类型，在 packages/dsl-schema',
  },
  {
    name: '表单设计器',
    owner: 'B',
    status: '第 2–3 周',
    color: 'default',
    note: 'React-DnD 画布，替换本页的占位画布',
  },
  {
    name: '流程设计器',
    owner: 'C',
    status: '第 2–3 周',
    color: 'default',
    note: 'React Flow 画布，节点 + 连线 + 条件',
  },
  {
    name: '后端服务',
    owner: 'D',
    status: '第 2 周',
    color: 'default',
    note: 'NestJS + Prisma + MySQL，DSL 校验与版本',
  },
  {
    name: '运行时 / 测试',
    owner: 'E',
    status: '第 3 周起',
    color: 'default',
    note: '渲染器、待办审批页、Playwright 端到端',
  },
];

export function App() {
  const dispatch = useAppDispatch();
  const fieldIds = useAppSelector((state) => state.designer.fieldIds);
  const selectedId = useAppSelector((state) => state.designer.selectedId);

  return (
    <Layout className="app-shell">
      <Header className="app-header">
        <Space size="middle" align="center">
          <Title level={4} style={{ margin: 0 }}>
            低代码表单与流程设计器
          </Title>
          <Tag color="geekblue">v0.1.0 · 第 1 周脚手架</Tag>
        </Space>
      </Header>

      <Content className="app-content">
        <Alert
          type="info"
          showIcon
          message="这是第 1 周的工程骨架页"
          description="它只用来验证 pnpm install / dev / build / CI 这条链路是通的。真正的表单设计器（B）、流程设计器（C）、运行时（E）会在第 2–3 周替换掉这里的占位内容。"
        />

        <Divider orientation="left" plain>
          模块状态
        </Divider>
        <Row gutter={[16, 16]}>
          {moduleStatus.map((item) => (
            <Col key={item.name} xs={24} sm={12} lg={8}>
              <Card
                size="small"
                title={item.name}
                extra={<Tag color={item.color}>{item.status}</Tag>}
              >
                <Paragraph style={{ marginBottom: 4 }}>
                  <Text type="secondary">负责人：{item.owner}</Text>
                </Paragraph>
                <Text>{item.note}</Text>
              </Card>
            </Col>
          ))}
        </Row>

        <Divider orientation="left" plain>
          画布占位 · Redux 自检
        </Divider>
        <Card
          size="small"
          title="字段列表"
          extra={
            <Space>
              <Button
                size="small"
                onClick={() => dispatch(addField(`field-${fieldIds.length + 1}`))}
              >
                添加一个字段
              </Button>
              <Button
                size="small"
                disabled={fieldIds.length === 0}
                onClick={() => dispatch(clearFields())}
              >
                清空
              </Button>
            </Space>
          }
        >
          {fieldIds.length === 0 ? (
            <Text type="secondary">画布是空的。点「添加一个字段」验证 Redux 状态流转。</Text>
          ) : (
            <Space wrap>
              {fieldIds.map((id) => (
                <Tag
                  key={id}
                  color={id === selectedId ? 'blue' : undefined}
                  closable
                  onClose={() => {
                    dispatch(removeField(id));
                  }}
                >
                  {id}
                </Tag>
              ))}
            </Space>
          )}
        </Card>
      </Content>

      <Footer className="app-footer">软件设计与体系结构 · 2026 秋 · 低代码表单与流程设计器</Footer>
    </Layout>
  );
}
