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

## 限制

安全命令的自动后台化由已信任的 `PreToolUse` 钩子直接改写为任务启动器，相当于对这些命令启用自动模式；如果需要逐次审批，请不要信任或暂时禁用该钩子。后台任务仍使用本机操作系统权限，不替代 Codex 沙箱。插件通过本地任务管理器启动进程，Codex 或机器重启后不会自动恢复正在运行的子进程。自动续跑依赖原会话仍可由本机 `codex queue --resume` 恢复。
