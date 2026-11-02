# 低代码平台 · 流程设计器原型（第 1-2 周）

> 第九组 · 于宏越 · 流程设计器方向
> React Flow 流程画布原型：节点面板、拖入、连线、缩放平移、画布转流程 DSL、导出并校验 JSON

## 运行方式

```bash
npm install
npm run dev
# 浏览器打开 http://localhost:5173
```

要求：Node.js 18+

## 功能清单（第 1-2 周验收项）

- 节点面板：开始 / 审批 / 会签 / 抄送 / 条件分支 / 并行分支 / 延时 / 结束，共 8 种
- 拖入画布、连线、选中删除（Delete 键）、缩放平移（React Flow）
- 画布内容 → 流程 DSL（JSON），一键导出下载
- 导出前自动校验，不合法拒绝导出并提示原因：
  - 必须有且仅有一个开始节点
  - 必须有结束节点，且从开始节点可达
  - 不允许出现环
  - 连线的两端节点必须存在
- 默认载入验收链路：开始 → 导师审批 → 结束

## 技术栈

React 18 · TypeScript · Vite · React Flow 12（@xyflow/react）

## 运行截图

![流程设计器界面](screenshots/initial-state.png)

![导出 DSL 校验通过](screenshots/after-export.png)

## 目录结构

```
src/
  App.tsx                 页面布局
  dsl.ts                  DSL 转换与校验器
  components/
    NodePanel.tsx         左侧节点面板（8 种节点）
    FlowCanvas.tsx        React Flow 画布（拖入、连线、缩放平移）
    DesignerNode.tsx      自定义节点渲染
    JsonPanel.tsx         右侧 DSL 预览与导出
```

## 说明

- 流程 DSL 结构遵循团队评审的 DSL Schema v1（冻结，如需新增字段请联系张婧怡统一修改共享包）
- 竞品交互笔记（钉钉宜搭）：见 [docs/竞品交互笔记.md](docs/竞品交互笔记.md)
