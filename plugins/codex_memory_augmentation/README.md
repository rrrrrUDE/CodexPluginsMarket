# 记忆增强 for ChatGPT Desktop/Codex

## 安装

本机需安装 Node.js 18 或更新版本，以及带 SQLite 标准库的 Python 3.10 或更新版本。启动时找不到可用的 Python，桌面管理页会显示安装提示。安装依赖并将其加入 PATH 后，重新启动 ChatGPT Desktop 或 Codex CLI。

从 GitHub 市场安装时，可以在任意目录运行以下命令。

```sh
codex plugin marketplace add https://github.com/rrrrrUDE/CodexPluginsMarket.git
codex plugin add codex_memory_augmentation@rrrrrude-plugins-market
```

从本地源码安装时，在包含 `.agents/plugins/marketplace.json` 的 **CodexPluginsMarket 仓库根目录**执行。

```sh
codex plugin marketplace add .
codex plugin add codex_memory_augmentation@rrrrrude-plugins-market
```

## 在 ChatGPT Desktop 中使用

在侧栏打开「记忆」。首次使用时，可从页面右上角打开钩子设置，审核并信任本插件的 `SessionStart` 和 `UserPromptSubmit`。开启后新建对话即可自动加载记忆。

两个输入框都支持 Markdown 编辑和预览。「保存」会同时提交两栏和普通记忆的携带量，也可使用 Ctrl+S（macOS 用 ⌘S）。用 Markdown 二级标题（`## 标题`）分隔各条记忆。跨栏移动时，在一次保存中完成剪切和粘贴。若有冲突，先复制草稿，再重新加载并合并。清空一栏并保存会删除该栏内容。

## 在 Codex CLI 中使用

安装后运行 `codex`，在交互界面输入 `/hooks`，审核并信任插件的两个钩子。新建会话后，输入 `/skills` 并选择 `codex_memory_augmentation:memory`（记忆增强 for ChatGPT Desktop/Codex）。也可以在输入框键入 `$` 并从补全列表选中该技能，再输入「查看我的重要记忆」或「记住我偏好中文回复」。

可通过 [记忆命令行工具](skills/memory/references/usage.md) 查询、更新和导出记忆。

## 加载规则

启用插件后，Codex CLI 和 ChatGPT Desktop 会在会话启动时等待记忆 MCP 服务建立连接。服务启动失败时，Codex 会报告错误并停止该次会话启动。

- **重要记忆**在新建或恢复会话时，由已信任的 `SessionStart` 钩子优先完整加载，适合长期有效的称呼、语气和协作习惯。旧版「必须回应」记录归入这一栏。
- **普通记忆**默认加载前 15,000 字。可在输入框下方调整携带量，设为 0 时全部按需读取。空格、换行和 Markdown 标记也计入字数。助手可以按位置或关键词读取超出部分。

同一会话会复用已加载的内容，记忆或携带量变化后，在下一次提交消息时重新加载。会话缓存只保存会话标识和版本的摘要。桌面端和 CLI 共用本地 SQLite 数据库，默认位于 `$CODEX_HOME/memory/codex_memory/memory.sqlite3`。如果未设置 `CODEX_HOME`，则使用 `~/.codex`。
