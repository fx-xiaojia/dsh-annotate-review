# dsh-annotate-review

在 DeepSeek Harness 桌面版（DSH Desktop）的**内置浏览器**里给网页做批注：点元素或框区域，写下修改意见，攒成一批后一次性插入输入框，由你确认后再发给 Agent。

## 功能

- **两种手势**：元素单击（悬停高亮）、区域拖拽（矩形）。
- **每条批注独立评论**，页面留下编号 pin；可查看列表、编辑、定位、删除、清空。
- **批量审阅**：输入框上方出现「批注 · N 条」，点「插入输入框」写进草稿；插件**不会**自动发送消息。
- **区域截图**：滚动到区域居中再截、按设备像素比裁剪；JPEG 0.85、最长边 900px、单批最多 6 张，截完恢复原滚动位置。
- **定位信息**：selector、DOM 路径、元素文本、命中元素；React / Vue 源码位置（仅 dev 构建）与组件链。
- **按会话保存**：批注按「会话 + 页面 URL」存在本地，刷新或重启后恢复；截图不持久化。
- 适配 DSH 主题色；注入失败、跨域 iframe 等状态有提示与重试。

## 安装

要求 **DSH Desktop `^0.4.0-rc.1`**（见 `engines.dsh`）。仅桌面版可用：依赖 Electron `<webview>`，Web 版右侧浏览器是跨域 iframe，无法注入。

从 npm 安装：

```powershell
dsh plugin add dsh-annotate-review
```

或在 DSH 侧栏 **Plugins → Add plugin** 填 `dsh-annotate-review` 后安装。装完**完全退出并重启 DSH**，右侧栏打开内置浏览器。

本地目录（开发）：

```powershell
dsh plugin add D:\path\to\app
```

## 用法

1. 右侧栏打开内置浏览器，访问任意网页。
2. 浏览器工具栏（刷新按钮与地址栏之间）出现「批注」按钮，点它进入批注模式；`Esc` 退出。如果当前 DSH 版本的工具栏结构无法挂载按钮，会在页面右下角回退为浮动 ✎ 按钮。
3. 顶部切换手势：
   - **元素**：悬停高亮，单击选中；
   - **区域**：按住拖拽画矩形，松手后写评论。
4. 在弹出的小框里写评论保存，页面留下编号。点页面上的编号可打开本页批注面板（编辑 / 定位 / 删除 / 清空）。按住 `Space` 临时操作页面（滚动、点链接）。
5. 输入框上方出现「批注 · N 条」，点 **插入输入框**：批注作为一条结构化消息写进草稿，区域截图作为图片附件一并附上。
6. 检查后自己按发送，Agent 按编号逐条处理。

> 文字选区批注不在当前版本内；文档预览批注（Excel / PPT / Word / Markdown / TXT 等）在规划中，当前版本只支持内置浏览器网页。

## 发出去的内容

```text
# 批注（2 处）
页面：https://example.com/pricing
截图：1 张（第 2 条区域）

1. 「升级」button
   selector: button.upgrade
   源码: src/pages/Pricing.tsx:42
   评论: 按钮太靠右，和卡片对齐

2. 区域 (120,380,560,200)
   命中: .plans > .card
   评论: 这一排间距改成 16px
   截图: 随附图片 #1

请逐条回应（用 [批注 N] 标注），说明要改的文件与位置；只改批注涉及的部分，不要动其他内容。
```

- `源码:` 只在 React dev 构建（`_debugSource` / `_debugInfo`）或 Vue（`__file`）可用时出现；生产站点退回 `组件:` 链。
- 元素批注带 selector、DOM 路径、文本与（可能的）组件 / 源码定位；区域批注带 `docY` 文档坐标与命中元素 / 命中文本。
- `截图: 随附图片 #1` 的编号是**图片序号**，不是批注序号。

## 截图规则

- 元素批注：有 selector 时不截图，靠定位信息；抓不到 selector 的目标才截。
- 区域批注：`capturePage()` 取视口快照，在快照里按区域位置裁剪（四周 40px 边距），转 JPEG 0.85、最长边 900px。
- 单批最多 6 张；超出、无几何信息或截图失败时，消息里标 `截图: 未附（原因）`，文字照常发送。
- 截图不写入本地存储，重启后只恢复文字批注与编号位置。

## 持久化与限制

- 批注按 `会话 + 页面 URL` 保存在 `localStorage`（键前缀 `dsh-annotate-review:v2:`）；最多保留最近 40 个键，超出按时间淘汰。
- 单个页面最多 40 条批注，超出会在页面内提示。
- 切换会话互不影响；SPA 跳转、页内锚点不会清空已保存的批注。
- 只能标注顶层文档；跨域 iframe 内的元素不可选。
- 仅支持 DSH Desktop；Web 版不可用。

## 兼容性

- `engines.dsh: ^0.4.0-rc.1`（当前开发与验证环境为 DSH 0.4.0-rc.1）。
- 依赖 DSH 的内部插槽 / API（如 `conversation.input.dock`、`conversation.createDrafts` / `addAttachments`、输入框动作）与 Electron `<webview>`；DSH 升级后可能需要适配。

## 开发

```powershell
node scripts/build-client.mjs   # 由 src/client.js + web/overlay.js 生成 client.js，并注入版本号
node scripts/check.mjs          # 语法 / manifest / 版本 / 构建新鲜度 / README 等
```

| 路径 | 作用 |
|---|---|
| `index.js` | Host 半：可选 `/dsh-annotate-review/health` 返回版本，其余逻辑都在 client。 |
| `src/client.js` | Client 模板：注入 overlay、截图、状态保存、dock UI、工具栏按钮。 |
| `web/overlay.js` | 注入页面的批注层（IIFE + Shadow DOM）。 |
| `client.js` | 构建产物（已内嵌 overlay 与版本号），不要手改。 |
| `docs/DETAIL.md` | 插件详情页说明。 |
| `scripts/build-client.mjs` / `scripts/check.mjs` | 构建与检查。 |

`npm pack` / `npm publish` 会通过 `prepack` 自动执行 build + check。

## License

MIT
