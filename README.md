# 彩读 · 个人修改版

基于 [ssnangua/ColorTxt](https://github.com/ssnangua/ColorTxt) 的个人 fork，主要改善 EPUB 的注音、简单段落样式和注释阅读体验。原项目的文本上色、章节识别、笔记、朗读等功能继续保留，完整功能介绍见原仓库。

![个人修改版阅读示例](./images/My-示例.png)

## 与原版的差异

| 改动 | 说明 |
| --- | --- |
| **EPUB 注音（Ruby）** | 转换时保留注音信息，只读模式使用原生 `<ruby>` 排版，显示正文及对应注音；章节标题中的注音降级为纯文本。 |
| **简单段落样式** | 转换时识别 EPUB 中的居中、缩小字号声明，在只读模式保留对应样式；不是完整的 EPUB CSS 渲染。 |
| **点击查看注释** | 点击注释引用弹出注释卡片，可进一步跳转到注释正文；普通段落与注音段落采用相同的点击交互。注释引用不显示悬停气泡或下划线，其他链接保留原有行为。 |
| **注音段落布局同步** | 正文宽度、字号、行高、字间距、字体变化后重新测量注音段落高度，异步字体加载完成后也会刷新布局。 |
| **目录式打包** | 新增 `build:dir`，只生成可直接运行的应用目录，不生成 Setup / Portable 安装包。 |

### 使用说明与限制

- 已转换过的 EPUB，需要通过底栏文件路径菜单中的「重新转换」，才能保留原书的注音和段落样式；仅更新阅读器布局逻辑无需重新转换。
- 注音、居中、小字号的特殊排版用于**只读模式**；编辑模式不采用同样的排版。
- 注音段落内仍支持点击注释、内部锚点和外链。注释卡片可通过 `Esc`、点击外部或滚动编辑器关闭。
- 电子书仍以转换后的 Markdown 为阅读基础，不保证还原原书的全部版式。

## 运行与打包

需要 Node.js、npm；原生依赖安装或重编译时可能需要对应平台的编译工具。此 fork 的本地打包以 **Windows x64** 为主。

```sh
npm install
npm run dev
```

检查类型：

```sh
npm run typecheck
```

生成 Windows 可运行目录：

```sh
npm run build:dir
```

完成后运行 `release\win-unpacked\彩读.exe`。移动或分发时须保留整个 `win-unpacked` 目录，不能只复制 exe。重新打包前请退出正在运行的该目录下的应用。

## 来源与许可

- 原项目：[ssnangua/ColorTxt](https://github.com/ssnangua/ColorTxt)
- 本 fork：[xiurenfuwo/ColorTxt](https://github.com/xiurenfuwo/ColorTxt)
- [更新记录](./CHANGELOG.md) · [隐私政策](./PRIVACY.md) · [许可证](./LICENSE)

感谢原作者及贡献者。本 fork 为个人使用需求维护，原项目发布的安装包不包含本仓库的个性化改动；许可条款以仓库中的 `LICENSE` 为准。
