<p align="center">
  <img src="./public/xiaofu.png" width="96" alt="小肤" />
</p>

<h1 align="center">某种皮肤 · 小肤</h1>

<p align="center">一个会聊天、会看脸的 AI 护肤管家 —— 记录 → 拍照测肤 → 趋势追踪 → 个性化建议，一条闭环。</p>

---

## 这是什么

「小肤」是一个面向日常护肤的 AI 小助手。它帮你把每天的饮食作息和皮肤状态记下来，拍张照片看看当天的皮肤问题，再用趋势曲线和针对性建议告诉你：**哪些习惯在悄悄影响你的皮肤**。

## 功能

- **每日轻记录**：吃喝（按「清淡 / 平时 / 重口」分类）、睡眠、护肤，点两下就能记完。
- **拍照测肤**：上传脸部照片，多模态大模型分析当天的皮肤问题并给出护理建议，结果自动并入当日记录。
- **趋势追踪**：皮肤状态曲线、变化对比、每日测肤记录一目了然。
- **习惯归因**：把「当天记了什么」和「第二天皮肤变化」关联，直观显示哪些习惯让皮肤变好或变差。
- **AI 对话**：几个固定场景快捷入口 + 自由对话。
- **多端同步**：注册账号后数据存在云端，换设备登录同一账号即可继续。

## 隐私与成本：BYOK

- **自带 API Key**：在网页里填写你自己的大模型 Key，**只保存在浏览器本地**，不上传服务器。
- **照片不落盘**：皮肤照片仅经服务端转发给模型，用完即弃，不存储。
- **不填也能用**：没有提供 Key 时会自动降级为本地规则，保证核心功能可用。
- **完全开源**：代码可审计、可自行部署，数据掌握在你自己手里。

## 技术栈

- 前端：React + TypeScript + Vite（可安装的 PWA）
- 后端：Node.js 单文件服务（`server.mjs`，零 Web 框架）
- 数据库：默认本地 SQLite（`node:sqlite`）；设置 `DATABASE_URL` 后使用 PostgreSQL（如 Supabase）
- 认证：服务端账号体系，密码 scrypt 加盐哈希，HttpOnly Cookie 维持登录态

> 需要 Node.js **24 或以上**（使用了内置的 `node:sqlite`）。

## 本地运行

```bash
npm install
```

开发模式（需要两个终端）：

```bash
npm run api   # 启动后端，默认 http://127.0.0.1:8787
npm run dev   # 启动前端，Vite 会把 /api 代理到后端
```

生产模式：

```bash
npm run build
npm start     # 由 server.mjs 同时提供接口和静态文件
```

## 环境变量

| 变量 | 说明 | 默认 |
| --- | --- | --- |
| `PORT` | 服务端口 | `8787` |
| `DATABASE_URL` | PostgreSQL 连接串；不填则用本地 SQLite | 空 |
| `DATA_DIR` | SQLite 数据目录 | `data` |
| `LLM_MOCK` | 设为 `1` 时使用模拟回复，便于无 Key 演示 | 空 |

> 生产部署时**不要把** `DATA_DIR` 或数据库文件提交进仓库；SQLite 数据与 `.env` 已在 `.gitignore` 中排除。

## 部署

托管在 [Render](https://render.com)，数据库使用 [Supabase](https://supabase.com)（免费）：

1. Build Command：`npm install && npm run build`
2. Start Command：`node server.mjs`
3. 环境变量：`DATABASE_URL` 填 Supabase 的 Postgres 连接串（Session Pooler）

也可以部署到任何支持 Node 的平台；若使用本地 SQLite，请挂载一块持久磁盘并把 `DATA_DIR` 指向它。

## 开源协议

[MIT](./LICENSE)
