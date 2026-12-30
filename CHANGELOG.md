# Changelog

## 0.3.2

- README 的 DSH 最低要求与 `engines.dsh` 对齐为 `^0.4.0-rc.1`。

## 0.3.1 — 适配 DSH 0.4.0-rc.1

- `engines.dsh` 从 `^0.3.0-rc.4` 放开到 `^0.4.0-rc.1`（仅版本声明过期；插件用到的 slot、`conversation.createDrafts` 与内置浏览器工具栏 DOM 在 0.4.0 未变）。

## 0.3.0 — 首个公开版本

- 包名与插件标识：`dsh-annotate-review`；本地存储键前缀 `dsh-annotate-review:v2:`。
- README：功能、安装、用法、消息格式、截图规则、持久化与限制、兼容性、开发说明。
- `package.json`：描述同步当前能力，新增 `prepack`（自动 build + check）。
- `locale/*.json` 的 meta 描述同步当前能力。

## 0.2.4

- 重启后文字批注保留选中位置：`restore` 只对元素重算 `docY`/`rect`，文字沿用持久化几何。
- 会话切换 / 页面导航时关闭未保存的编辑框，避免草稿写进新桶。
- `acceptance.md` 清理过期验收项，修正截图策略描述。

## 0.2.3

- 持久化改为 `{ at, items }` 包装，最多保留最近 40 个会话×页面键，超出按时间淘汰。
- 发布材料：去掉 `private`，补 `engines.dsh`、`keywords`、README、LICENSE、CHANGELOG。
- `scripts/check.mjs` 增加 `client.js` 语法、README/LICENSE 存在性、`engines.dsh`、`private` 检查。

## 0.2.2

- 修复元素 pin 滚出视口粘顶、`docY` 被钳制改写。
- 删除 overlay 的 `hrefTimer`；SPA/锚点导航不再清空已存批注，旧页面事件被丢弃。
- 恢复批注时按现有 id 回填序号，新增批注不再覆盖第一条。
- 切会话时清空待发事件，避免串桶。
- React 19 `_debugInfo` 源码定位；区域坐标改文档坐标；图片编号独立累加。
- 删除 `/report`、`/shot`，仅保留 `/health`；`restore` 只对元素标 stale；iframe 只统计可见 http(s)。

## 0.2.1

- 元素/文字（有 selector）不再截图；只有区域或无 selector 的目标附裁图。
- 截图附件类型按真实 MIME 输出 JPEG，修复「仅支持 PNG/JPG…」报错。

## 0.2.0

- 截图管线重写：滚动居中、视口快照、DPR 裁剪、JPEG 0.85、最长边 900、单批 6 张、恢复滚动、失败原因。
- 区域/文字 pin 使用 `docY` 跟随滚动；40 条上限页面内提示；空态/注入失败提示与重试。
- 编辑/定位；React/Vue 源码定位；host 去掉 webServer 硬依赖；版本单一来源；构建校验与 check 脚本。

## 0.1.x

- 首个可用版本：Desktop 内置浏览器注入、元素/区域/文字三手势、编号列表、批量插入草稿、截图附件、按会话+页面持久化。
