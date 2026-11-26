## Palette

保留既有浅色、深墨色与橙色品牌关系。中性色覆盖主要表面，橙色用于主操作、导航选中态和待审核指标；红、绿、琥珀色只表达业务状态。

| Role                        | Token                           | Value                             |
| --------------------------- | ------------------------------- | --------------------------------- |
| Canvas                      | `--paper`                       | `#f5f4f0`                         |
| Raised surface              | `--paper-raised`                | `#ffffff`                         |
| Inset surface               | `--surface-muted`               | `#f0f1ee`                         |
| Primary text                | `--ink`                         | `#202c32`                         |
| Secondary text              | `--steel`                       | `#626e75`                         |
| Brand ink                   | `--navy`                        | `#29414c`                         |
| Accent                      | `--orange`                      | `#b84724`                         |
| Accent tint                 | `--accent-soft`                 | `#fcf0e9`                         |
| Positive / danger / warning | `--green` / `--red` / `--amber` | `#286c55` / `#b23c36` / `#8b621e` |

## Type

- 正文与标题：Segoe UI、Microsoft YaHei UI / Microsoft YaHei、PingFang SC、本机无衬线字体；不依赖字体网络请求。
- 标准号与辅助编号：Cascadia Mono / Consolas。
- 正文 14px，辅助信息 12px，区块标题 16px，页面标题 28px，主指标 36px。
- 数据使用 `tabular-nums`；中文不收紧字距；同一屏主要字重为 400、500、600。

## Spacing and shape

- 间距采用 4 / 8 / 12 / 16 / 20 / 24 / 32 / 48px。
- 控件圆角 6px、卡片 10px、焦点区域 14px。
- 桌面侧栏 216px，内容内边距 32px；小于 1100px 使用顶部导航，小于 640px 导航横向滚动。
- 按钮与轮播控制的触摸目标至少 44px。

## Motion and surfaces

- 采用浅色画布、白色内容面、轻微内嵌底色，不使用背景网格和大幅渐变。
- 阴影叠加环境光与近距阴影；控件只过渡颜色、边框及阴影，140ms。
- 看板不使用入场或持续装饰动画；减少动态效果时关闭自动轮播。
- 现有 `--serif` 为历史兼容别名，映射到 `--sans`，避免旧页面引入不同的正文体系。
