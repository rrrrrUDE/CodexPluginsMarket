# Auto mode for Codex

为 Codex 提供轻量的 Claude Code Auto mode 风格任务管理：并行后台任务、耗时命令识别，以及任务完成后自动向原会话排入续跑消息。

## 功能

- `task_start`、`task_list`、`task_status`、`task_collect`、`task_wait`、`task_cancel`。
- 对明确的构建、测试和检查命令自动转入后台。
- 记录命令的实际耗时；后续重复命令达到阈值时自动后台化。
- 后台任务结束后使用 `codex queue --resume` 通知原会话。
- 危险、破坏性、部署、远程和凭据相关命令不会自动改写。

## 安装

从市场根目录安装：

```sh
codex plugin marketplace add .
codex plugin add codex_auto_mode@rrrrrude-plugins-market
```

插件钩子需要在 Codex 的 `/hooks` 中审核并信任。任务状态和日志保存在 `$CODEX_HOME/auto-mode/tasks`；未设置 `CODEX_HOME` 时使用用户目录下的 `.codex/auto-mode/tasks`。

## Prompt 功能选项

在仓库根目录运行一次，安装原生命令模板：

```sh
node plugins/codex_auto_mode/scripts/install-prompt.cjs
```

新建对话或重启宿主后输入 `/prompts:auto-mode`，补全说明显示「Auto mode · 显示功能选项与管理后台任务」。发送后仅展示功能选项，明确选择后才调用插件的现有工具：

| 命令 | 功能 |
| --- | --- |
| `/prompts:auto-mode` | 显示功能选项和用法 |
| `/prompts:auto-mode tasks` | 查看后台任务 |
| `/prompts:auto-mode status TASK_ID` | 查看指定任务状态 |
| `/prompts:auto-mode logs TASK_ID` | 读取指定任务日志 |
| `/prompts:auto-mode cancel TASK_ID` | 取消指定任务 |
| `/prompts:auto-mode timings` | 查看历史命令耗时 |
| `/prompts:auto-mode run COMMAND` | 后台运行明确指定的命令 |

这是纯文本 prompt，不新增 MCP 工具、管理页面或市场插件。命令模板调用现有 Auto mode 工具，使用前需安装并启用插件。模板安装到 `$CODEX_HOME/prompts/auto-mode.md`，默认 `~/.codex/prompts/auto-mode.md`；同名文件内容不同时先备份，相同内容不重复写入。卸载命令入口只需删除此文件。

## 限制

安全命令的自动后台化由已信任的 `PreToolUse` 钩子直接改写为任务启动器，相当于对这些命令启用自动模式；如果需要逐次审批，请不要信任或暂时禁用该钩子。后台任务仍使用本机操作系统权限，不替代 Codex 沙箱。插件通过本地任务管理器启动进程，Codex 或机器重启后不会自动恢复正在运行的子进程。自动续跑依赖原会话仍可由本机 `codex queue --resume` 恢复。
