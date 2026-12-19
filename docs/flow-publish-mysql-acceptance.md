# MySQL 后端下的流程发布复测（C 于宏越）

本记录对应 MySQL 集成后的流程设计器复测。仅验证流程设计器对接与发布快照；不替代后端单测、运行页验收或部署冒烟。

## 代码接口核对

- 表单设计器把 `api=/platform-api` 传入流程设计器；`apps/web/vite.config.ts` 将 `/platform-api` 代理到 `apps/server:3001`。
- MySQL 后端 `FlowsController` 同时支持 `/api/flows` 和 `/api/flow-definitions`；流程设计器调用的保存路径因此可用。
- 表单创建使用 `/api/forms`，发布使用 `/api/publish`；后端发布服务会校验表单与流程 DSL、创建版本快照并更新应用指针。
- 注意：流程编辑器通过 `x-user-id` 发送当前用户，必须使用 MySQL 种子中存在且有权编辑/发布的身份。

## 联调前提

1. 启动专用 MySQL 数据库、迁移后的 `apps/server:3001` 和主应用 `apps/web:5173`；勿将本机共享/已有数据库用于临时验收。
2. 打开主应用的新版表单设计器，先添加至少一个字段并保存草稿；在同一表单上下文进入「流程」页签。
3. 确认流程设计器可见表单字段，且请求走 `/platform-api`，不是旧演示 API `/api` → 3000。

## 执行步骤与判定

1. 用新建的专用表单/流程进行测试，名称加唯一后缀，例如 `flow-publish-check-<日期时间>`；添加开始、审批、结束节点并保存。
   - 保存成功提示出现；网络请求 `POST /platform-api/api/flow-definitions` 返回流程数字 ID。
   - 修改流程名称或审批人再保存，使用 `PUT /platform-api/api/flow-definitions/:id`，返回成功且刷新后草稿仍可读取。
2. 绑定刚才保存的表单，打开发布检查；无阻断问题时发布。
   - 表单首次绑定时创建 `POST /platform-api/api/forms`；发布请求 `POST /platform-api/api/publish` 返回发布版本信息。
   - 对照响应核对 `formId`、`flowId`、`formVersion`、`flowVersion`、`appKey` 和递增的 `version`。
3. 读回 `GET /platform-api/api/publish/current?appKey=flow:<flowId>`，确认当前版本的表单与流程快照包含刚才发布的字段、节点和连线。
4. 对专用流程作一处可见修改再发布一次；确认版本号递增、旧版本仍可读，当前指针指向新版本。
5. 对缺少审批节点或未绑定表单的流程打开发布检查；应阻止发布并显示可定位的问题，不应创建新发布版本。
6. 记录浏览器 Network 请求 / 响应状态、发布版本 ID 与版本号、页面提示和截图。只清理本轮创建的专用数据；保留审计记录，不按纯数字 ID 跨表清理。

## 当前状态

- 代码路径已静态核对。
- 真实 MySQL 页面联调：待执行。当前工作机未运行 3001 后端或专用测试库；不使用本机现有 3306 数据库代替。
- 执行后在此补记日期、构建提交、flowId/formId、版本号和证据路径，再登记通过/失败。
