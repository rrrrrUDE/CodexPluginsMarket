# Auto mode for Codex

提供并行后台任务、耗时命令识别，以及任务完成后自动向原会话排入续跑消息。由 AI 按耗时、依赖、交互需求和冲突情况逐条决定是否后台执行，无需手动开启全局模式。

## 安装

从市场根目录安装：

```sh
codex plugin marketplace add .
codex plugin add codex_auto_mode@rrrrrude-plugins-market
node plugins/codex_auto_mode/scripts/install-prompts.cjs
```

最后一条命令将提示词安装到 `$CODEX_HOME/prompts/auto-mode.md`，未设置 `CODEX_HOME` 时使用 `~/.codex/prompts/auto-mode.md`。同名旧文件内容不同时先备份为 `.bak`；重复安装相同内容不会改写。插件安装本身不自动写入用户提示词目录。

## 命令控制（无自建 UI）

重启 Codex 或新建会话后，在输入框键入 `/prompts:auto-mode`。补全项从提示词元数据读取说明：

```text
prompts:auto-mode    Auto mode · 显示后台任务、日志与钩子状态
                    [status|tasks|hooks|logs TASK_ID|cancel TASK_ID]
```

| 命令 | 作用 |
| --- | --- |
| `/prompts:auto-mode` | 默认显示当前会话任务汇总及钩子状态。 |
| `/prompts:auto-mode status` | 显示当前会话任务汇总及钩子状态。 |
| `/prompts:auto-mode tasks` | 列出当前会话任务。 |
| `/prompts:auto-mode hooks` | 只读检查钩子是否启用、受信任或需要重新审核。 |
| `/prompts:auto-mode logs TASK_ID` | 读取指定任务日志。 |
| `/prompts:auto-mode cancel TASK_ID` | 取消用户指定的任务，不自动选择任务。 |

命令由提示词展开后交给 AI 调用插件工具，不是绕过模型的宿主内建命令。此插件不提供 HTML 页面、侧栏入口或自建弹窗，也不改写宿主 UI。

Codex 自定义提示词按顶层 Markdown 文件名注册，Windows 文件名不支持冒号；因此使用 `/prompts:auto-mode hooks`，而不是未注册的 `/prompts:auto-mode:hooks`。名称、说明、图标、箭头及具体排版由宿主绘制，插件只提供命令元数据，不能保证与内建 MCP 项像素一致。

[官方自定义提示词文档](https://learn.chatgpt.com/docs/custom-prompts)说明了补全说明及参数格式。自定义提示词已弃用，官方推荐技能；未显示 `/prompts:` 的宿主可使用 `/skills` 选择 `codex_auto_mode:auto-mode`，再输入 `status` 等子命令。技能同样提供“Auto mode / 显示后台任务、日志与钩子状态”元数据。

## 钩子与执行

- `PreToolUse`、`PostToolUse` 仅记录实际耗时，历史平均超过 30 秒时提供建议，不改写、批准或重复执行原命令。
- `UserPromptSubmit` 提供 AI 选择规则及当前会话的后台任务 ID。
- 在 Codex 原生 `/hooks` 中审核并信任三项钩子。`hooks` 子命令只读检查状态，不自动信任钩子；源码或钩子更新后可能需要重新审核。
- `task_start` 启动任务；`task_list`、`task_status`、`task_collect`、`task_wait`、`task_cancel` 管理并行任务。任务结束后尝试使用 `codex queue --resume` 通知原会话。

任务状态和日志保存在 `$CODEX_HOME/auto-mode/tasks`。耗时样本位于 `auto-mode/observations`，按工作目录隔离并保留命令原文，避免在参数中放入秘密。旧版 `observations.json` 保留在原位，新版不再使用它的自动后台化判断。

## 验证

需要 Node.js 18 或更高版本：

```sh
node --test plugins/codex_auto_mode/tests/auto-mode.test.cjs
```

## 限制

这是后台执行方式的 AI 选择，不包含 Claude 的独立安全分类器。后台任务使用本机操作系统权限，不继承原生工具每次调用的沙箱与审批；AI 不能用它规避原生工具的审批或拒绝。使用场景应限定在已授权的本机开发任务。

自动续跑依赖本机 Codex CLI 和可恢复的原会话，不能保证所有桌面宿主共享同一后台服务器；机器重启后不恢复命令。钩子状态通过本机 app-server 只读检查，宿主接口不可用时报告 `unknown`，不视为已信任。
