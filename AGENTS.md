# AGENTS.md

PathLab 是基于 Next.js 16、React 19、Cloudflare Pages Functions 和 D1 的中文探索工作台。[README](README.md) 提供产品介绍和体验入口。

## 仓库约定

- 使用 Node.js 22+ 和单一 npm 项目，提交 `package-lock.json`。本地配置从 `.env.example` 复制到 `.dev.vars`，生产和预览各用独立的 D1 和密钥。
- `app/` 存放静态路由和资源。客户端组件、状态与 hooks 分别放在 `components/`、`lib/client/` 和 `hooks/`。静态前端可以引用 `lib/` 中的共享类型。`lib/server/**` 和供应商凭证仅用于 Pages Functions 入口及服务端模块。
- 工作台保持单一 `experiences` 流程。旧模拟和画布会话由存储层拦截。旧的经历画布记录及未执行完毕的工具批次按[兼容契约](docs/canvas.md#探索与写入规则)处理。
- 用户可见文案和 Agent 提示词使用简体中文（`zh-CN`）。行为变更时同步更新下方对应的详细文档。

## 验证

- 本地代码检查运行 `npm.cmd run check`。它执行 TypeScript 检查和单元测试。
- 改动提示词、画布工具或 Probe API 时运行 `npm.cmd run smoke:probe -- --multi`。它使用模拟供应商和隔离的本地 D1。构建和冒烟都要运行时，先运行 `npm.cmd run build`。

## 按任务查文档

| 任务 | 详细文档 |
| --- | --- |
| 首页、教程、工作台、地图、收藏、分享 | [产品行为](docs/product.md) |
| Agent 提示词、来源绑定、画布工具、写入回执与兼容 | [画布与 Agent](docs/canvas.md) |
| Probe 请求体、NDJSON 事件、回放、账号与其他请求 | [HTTP API](docs/api.md) |
| 代码入口、D1 和离线缓存、运行恢复、供应商差异 | [架构与运行时](docs/architecture.md) |
| 安装、模型配置、测试、资源维护、后台与部署 | [开发与部署](docs/development.md) |
