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
| `/prompts:auto-mode threads` | 列出对话、项目和运行状态，选择目标 |
| `/prompts:auto-mode thread THREAD_ID` | 选择明确指定的对话 |
| `/prompts:auto-mode tasks` | 查看后台任务 |
| `/prompts:auto-mode status TASK_ID` | 查看指定任务状态 |
| `/prompts:auto-mode logs TASK_ID` | 读取指定任务日志 |
| `/prompts:auto-mode cancel TASK_ID` | 取消指定任务 |
| `/prompts:auto-mode timings` | 查看历史命令耗时 |
| `/prompts:auto-mode run COMMAND` | 后台运行明确指定的命令 |

这是纯文本 prompt，不新增 MCP 工具、管理页面或市场插件。命令模板调用现有 Auto mode 工具，使用前需安装并启用插件。模板安装到 `$CODEX_HOME/prompts/auto-mode.md`，默认 `~/.codex/prompts/auto-mode.md`；同名文件内容不同时先备份，相同内容不重复写入。卸载命令入口只需删除此文件。

### 对话选择

`threads` 通过宿主已有的对话与项目工具分页读取可访问的 Codex 对话（包含归档），按真实状态标记「▶ 运行中」「空闲」「未加载」或「状态未知」，显示项目、主机和对话 ID。运行中的对话优先展示；列表较长时分页，并支持项目筛选、仅看运行中和刷新。原生选择工具可用时显示原生选项，否则使用编号列表；prompt 不改写宿主内建菜单。

选择之后，会先刷新并回显目标，再提供该对话的任务操作。选择本身不发送消息、不恢复或中断对话。任务归属按会话 ID 核实；远程对话不能直接使用本机后台命令执行器。宿主对话工具不可用或部分主机无法连接时，会明确提示可见范围，不将任务记录当成全部对话。

## 卸载

```sh
codex plugin remove codex_auto_mode@rrrrrude-plugins-market
```

MCP 服务和任务守护进程会在启动时离开插件缓存目录，避免 Windows 因工作目录占用导致卸载失败。指定的任务工作目录保持不变；MCP 调用未指定目录时使用用户目录，项目命令应始终传入明确的 `cwd`。缓存被卸载或替换后，MCP 服务会停止接收请求并退出，独立运行的后台任务仍会保存结果到用户数据目录。

如果当前运行的是旧版进程，需要先退出旧会话再完成首次卸载；更新文件不会改变旧进程已经占用的工作目录。手动安装的 prompt 位于 `~/.codex/prompts/auto-mode.md`（或 `$CODEX_HOME/prompts/auto-mode.md`），卸载插件不删除该文件与任务日志，可按需另行清理。

## 限制

安全命令的自动后台化由已信任的 `PreToolUse` 钩子直接改写为任务启动器，相当于对这些命令启用自动模式；如果需要逐次审批，请不要信任或暂时禁用该钩子。后台任务仍使用本机操作系统权限，不替代 Codex 沙箱。插件通过本地任务管理器启动进程，Codex 或机器重启后不会自动恢复正在运行的子进程。自动续跑依赖原会话仍可由本机 `codex queue --resume` 恢复。
