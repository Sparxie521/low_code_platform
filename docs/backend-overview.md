# 后端架构与接口规范 (v0.1)

## 1. 技术栈
- Node.js + NestJS + TypeScript
- Prisma 7 + MySQL 8
- Ajv (JSON 格式校验)
- Swagger UI (接口文档: `http://localhost:3000/api-docs`)

## 2. 领域对象
- **FormDefinition**: 表单定义（包含表单 JSON 配置）。
- **FlowDefinition**: 流程定义（包含流程节点、连线 JSON 配置）。
- **FlowInstance**: 流程运行实例（记录发起人、当前节点、表单数据快照）。
- **Task**: 审批任务（记录审批人、同意/驳回状态）。

## 3. DSL 结构 (v0)
- **表单**: `{ "fields": [{ "type": "input", "name": "device_name" }] }`
- **流程**: `{ "nodes": [...], "edges": [...] }`

## 4. 接口目录
- `/api/forms` (表单 CRUD)
- `/api/flows` (流程 CRUD)
- `/api/engine` (流程流转：发起、审批)