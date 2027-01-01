# 记忆增强 for ChatGPT Desktop/Codex

## 安装

1.1.0 仅依赖 Node.js 24 或更新版本，使用内置 `node:sqlite`，无需 Python、npm 包或独立 SQLite 程序。启动环境的 PATH 中需有兼容的 `node`；可使用 Codex 自带的兼容 Node.js，或自行安装。Node 版本不兼容时，桌面管理页会显示运行时提示。

升级会继续使用已有的 SQLite 文件和记忆数据。旧数据库的结构升级在成功写入时完成，读取不会触发升级。外部脚本请将 `python memory.py` 调用改为 `node memory.cjs`，命令参数保持兼容。

同一用户的默认记忆库由一个共享 Node.js 服务管理。MCP 会话、钩子和命令行通过本地连接复用该服务。Codex 的 stdio 接口仍会为每个会话启动一个轻量连接进程。最后一个连接关闭后，服务在 5 秒空闲后退出；卸载移除插件入口时也会退出。连接凭据和临时启动锁保存在记忆库目录，服务启动不会输出或修改记忆正文。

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

在侧栏打开「记忆」。首次使用时，可从页面右上角打开钩子设置，审核并信任本插件的 `UserPromptSubmit`。启用后，每次发送消息都会读取最新的重要记忆。

两个输入框都支持 Markdown 编辑和预览。「保存」会同时提交两栏，也可使用 Ctrl+S（macOS 用 ⌘S）。用 Markdown 二级标题（`## 标题`）分隔各条记忆。跨栏移动时，在一次保存中完成剪切和粘贴。若有冲突，先复制草稿，再重新加载并合并。清空一栏并保存会删除该栏内容。

## 在 Codex CLI 中使用

安装后运行 `codex`，在交互界面输入 `/hooks`，审核并信任插件的 `UserPromptSubmit` 钩子。输入 `/skills` 并选择 `codex_memory_augmentation:memory`（记忆增强 for ChatGPT Desktop/Codex）。也可以在输入框键入 `$` 并从补全列表选中该技能，再输入「查看我的重要记忆」或「记住我偏好中文回复」。

可通过 [记忆命令行工具](skills/memory/references/usage.md) 查询、更新和导出记忆。

## 加载规则

启用插件后，Codex CLI 和 ChatGPT Desktop 会在会话启动时等待记忆 MCP 服务建立连接。服务启动失败时，Codex 会报告错误并停止该次会话启动。

- **重要记忆**每次发送消息时由钩子完整读取，适合长期有效的称呼、语气和协作习惯。可在桌面记忆管理页手动编辑。也可以明确要求助手修改，并在 Codex 弹出的表单中核对和确认改动。旧版「必须回应」记录归入这一栏。
- **普通记忆**由助手在当前任务需要时调用工具读取，也可由助手添加、更新或删除。

当前对话在下一次发送消息时会载入刚保存的重要记忆。桌面端和 CLI 共用本地 SQLite 数据库，默认位于 `$CODEX_HOME/memory/codex_memory/memory.sqlite3`。如果未设置 `CODEX_HOME`，则使用 `~/.codex`。
