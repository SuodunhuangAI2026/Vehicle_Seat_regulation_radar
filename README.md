# SeatScope · M1 座椅法规雷达 · 锁老师

SeatScope 是面向 M1 车辆座椅、座椅固定点与头枕的法规变更雷达。它把标准清单、官方获取地址、变更观察、AI 新旧原文对比和人工审核稿集中到一个静态网站中，并保留证据链接与审核状态。

- 线上站点：[https://SuodunhuangAI2026.github.io/Vehicle_Seat_regulation_radar/](https://SuodunhuangAI2026.github.io/Vehicle_Seat_regulation_radar/)
- 代码仓库：[https://github.com/SuodunhuangAI2026/Vehicle_Seat_regulation_radar](https://github.com/SuodunhuangAI2026/Vehicle_Seat_regulation_radar)

## 能做什么

- 浏览 42 条直接相关文档记录、30 个标准族，按体系、机构、状态和监控范围筛选。
- 在标准库内直接查看每个标准的最新版本、旧版/征求意见稿和官方获取地址。
- 查看 92 个信源底账及自动监测状态；独立“信源中心”已并入标准库。
- 跟踪 eCFR、UNECE、NHTSA 和 Transport Canada 的结构化页面或 XML。
- 使用内容哈希和章节级差异识别变化，不把首次抓取误报成法规变更。
- 检测到版本变化后下载可访问的新旧公开原文，提取 HTML/PDF 文本并生成左右双栏、高亮变更点的 HTML 审核稿。
- 首页提供最多 5 条变化报告滚动条和法规小知识模块。
- `/admin` 是不在公开导航中展示的管理员入口，只允许拥有本仓库写入权限的 GitHub 账号进入；修改后导出 JSON，提交 Git 即可部署。
- 只有审核为 `approved` 的稿件才提供飞书摘要复制；系统不会自动向飞书发送消息。

## 数据口径

- 原始工作簿可见标准明细：141 条；工作簿自报文档数：155。155 只保留为历史统计口径。
- 按 M1 座椅相关性清洗后保留：42 条文档记录、30 个标准族、7 个标准体系。
- 删除原因、操作人和时间记录在 `src/data/standards-audit.json`。
- 收藏夹提取唯一网址：92 个。
- 收藏夹栏目自报条目：117；缺少可追溯网址的条目没有被虚构补齐。

全部 92 条记录参与自动监测。5 条使用专用适配器，其余比对公开网页正文、附件链接、PDF 或结构化目录。首次抓取与切换到新入口时建立基线。通用页面变化只提示人工核对，不自动生成法规报告。备用范围见 scripts/monitor/routes.json，多条记录可能共用一个目录，部分仅有历史版本或相关公告。动态页面需要 Google Chrome。运行 `npm run monitor -- --retry-failed` 可仅重试失败记录。推送发布时沿用 30 分钟内同一地址成功取得的快照，保留实际检查时间，失败和过期记录会重新抓取。每周计划和手动全量运行不使用此跳过规则。UNECE 主目录返回 HTTP 403 时，使用联合国条约库的公开法规登记目录及 R14、R16、R17、R25、R145 修订通知，健康状态标为黄色“官方备用”，明确披露有限覆盖。NHTSA 页面不可用时使用美国 GPO 官方 XML 备份。主入口和官方备用均不可读时保留失败及上次成功快照。

## 架构

```text
React + Vite + TypeScript
        |
        +-- src/data/*.json       类型化静态数据
        +-- public/reports/*.html 独立审核稿
        |
GitHub Actions
        |
        +-- 每周三 06:30（北京时间）抓取官方信源
        +-- 内容哈希与章节差异
        +-- 下载 HTML/PDF 原文并提取文本
        +-- DeepSeek JSON 分析与逐字引用校验（可选）
        +-- 提交数据与审核稿
        +-- 构建并部署 GitHub Pages
```

前端使用 HashRouter，所有页面都能从 GitHub Pages 的仓库子路径直接访问。监测逻辑只在 Action 或本地 Node.js 进程中运行，API Key 不会进入浏览器包。

## 本地运行

要求 Node.js 24.5 或更高版本。

```powershell
npm.cmd ci
npm.cmd run dev
```

打开终端输出的本地地址。生产构建：

```powershell
npm.cmd test
npm.cmd run typecheck
npm.cmd run build
```

## 本地监测与审核

复制环境变量模板，且不要把真实 Key 写入仓库：

```powershell
Copy-Item .env.example .env.local
```

在 `.env.local` 中设置：

```dotenv
DEEPSEEK_API_KEY=你的密钥
DEEPSEEK_MODEL=deepseek-chat
```

抓取并生成数据：

```powershell
npm.cmd run monitor

# 只重试 UNECE，保留其余信源的状态和快照
npm.cmd run monitor -- --source src-d74762a20471
```

没有配置 Key 时，监测仍会更新信源健康状态，但不会生成模拟分析或 HTML 报告。配置 Key 后，若原文下载或文本提取失败，只会生成“已变化、待人工提取”的草稿，不会编造条款。

监测命令使用 Node 的环境代理和系统证书支持，保持 TLS 验证。各官方入口的历史基线单独保存，首次访问新入口不误报法规变化，恢复旧入口后继续与该入口上次成功快照比较。UNTC 备用数据只属于登记和通知证据；出现变化时仅生成人工核对草稿，不进行技术条文 AI 对比。

抓取原因、实际入口及本次验证见 [官方备用信源修复记录](docs/source-monitoring-fix-2026-12-17.md)。

审核已生成报告的示例：

```powershell
npm.cmd run review -- report-xxxx --approve
npm.cmd run review -- report-xxxx --reject
npm.cmd run review -- report-xxxx --supersede
```

只有 `--approve` 会在终端输出飞书摘要，供人工复制并发送。

## 部署

仓库已配置 `.github/workflows/monitor-and-deploy.yml`：

- 每周三 06:30（北京时间）自动运行，对应 UTC 周二 22:30。
- 支持 `workflow_dispatch` 手动触发。
- 推送到 `main` 时运行测试、类型检查、监测、构建和 Pages 部署。
- 生成的数据和报告以 `[skip ci]` 提交回仓库。
- 未配置 `DEEPSEEK_API_KEY` 时，Action 仍完成信源健康更新与站点部署。

完整上线步骤见 [docs/deploy.md](docs/deploy.md)。

后续 Agent 接手、内容维护、报告审核和发布排障见
[docs/agent-handover.md](docs/agent-handover.md)。

2026-11-26 本地界面优化、版本恢复方法与验证记录见
[docs/ui-craft-refresh-2026-11-26.md](docs/ui-craft-refresh-2026-11-26.md)。

## 数据与安全边界

- 不提交原始 XLSX、DOCX、内部 PDF 或企业机密资料。
- 管理台通过 GitHub API 重新校验访问令牌；令牌只保存在当前标签页会话中，30 分钟后失效，关闭标签页即清除。
- 管理台不会把令牌写入仓库、页面 URL 或日志。建议创建仅限本仓库、仅授予 `Contents: Read and write` 的 Fine-grained token。
- 不实现飞书 Webhook 或自动群消息。
- 未确认的日期、版本和生效结论保持“未确认”，不进行推测。
- DeepSeek 输出必须通过 Zod 校验，证据链接必须属于对应官方来源域名。
- 模型引用的新旧条款必须能在已提取原文中逐字匹配，否则报告校验失败。
- 若密钥可能泄露，应立即在 DeepSeek 和 GitHub Actions Secrets 中轮换。

## 免责声明

本项目是法规发现与影响初筛工具，不替代法规原文、认证结论、试验验证或企业放行评审。任何设计、试验、认证或生产决策都应由具备权限的法规、工程和质量人员对照官方原文确认。
