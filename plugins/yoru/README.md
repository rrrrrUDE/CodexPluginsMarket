# Yoru · 夜航

在后台推进，让结果准时靠岸。Yoru 为 Codex 提供并行后台任务、耗时命令记录，以及任务完成后自动向原会话排入续跑消息。

插件 ID 为 `yoru`，展示名为 **Yoru · 夜航**。市场、输入区、侧边栏与页面采用同一套原创月牙航迹图标：市场标识为 256×256 SVG，小图标为 64×64 SVG，并为市场和输入区提供独立的深浅色版本。文件均随插件打包，不请求外部图片。

## 功能

- `task_start`、`task_list`、`task_status`、`task_collect`、`task_wait`、`task_cancel`。
- 由模型按依赖、耗时与交互需求决定前台或后台；独立任务可并行，有依赖的步骤先等结果验证。
- 钩子记录命令实际耗时并给出建议，不再改写或批准原命令，也不会重复启动已运行的命令。
- 后台任务结束后使用 `codex queue --resume` 通知原会话，单独记录投递状态与错误。
- 区分失败、取消、超时和守护进程中断；日志只读取有界尾部，用户取消后不自动续跑。
- 在 Codex 全局侧边栏打开 **Yoru · 夜航**：查看任务、读取日志、确认取消、搜索本机对话与项目、查看耗时记录，并把目标发送到当前聊天交给 AI 安排。

## 安装

从市场根目录安装：

```sh
codex plugin marketplace add .
codex plugin add yoru@rrrrrude-plugins-market
```

插件钩子需要在 Codex 的 `/hooks` 中审核并信任。任务状态和日志保存在 `$CODEX_HOME/auto-mode/tasks`；未设置 `CODEX_HOME` 时使用用户目录下的 `.codex/auto-mode/tasks`。

### 从 Auto mode 迁移

原插件 ID 为 `codex_auto_mode`。先卸载旧插件，再安装 `yoru`，避免两套钩子同时记录耗时；卸载不会删除任务状态、日志或耗时记录。ID 变化后需要重新审核 Yoru 的钩子，旧插件的信任不会自动转移。

```sh
codex plugin remove codex_auto_mode@rrrrrude-plugins-market
codex plugin add yoru@rrrrrude-plugins-market
```

数据继续保留在原 `auto-mode/` 目录，无需搬迁。旧守护进程仍可完成已启动的任务；其通知若提到旧插件名称，使用 Yoru 的 `task_collect` 读取同一个任务 ID。旧环境变量 `CODEX_AUTO_MODE_THRESHOLD_MS` 保持兼容。可选 prompt 改为 `/prompts:yoru`，不自动创建或删除用户自己的 prompt 文件。

升级后需重新加载插件，并按宿主提示重新审核修改过的钩子。新运行时不接管已经启动的旧版守护进程；旧任务应先完成或在旧会话中停止。

## 侧边栏

重新加载插件后，使用与记忆插件相同的全局侧边栏入口 **Yoru · 夜航**。无需安装用户级 prompt，也不注入或修改 Codex 安装包。页面及服务仅使用 Node.js 标准库、浏览器 API 和现有 Codex CLI，无外部资源或新增依赖；插件版本仍为 1.0.0。

- **后台任务**：查看状态、通知结果和日志尾部；取消前需确认。查看日志不会标记为模型已收集，模型仍需 `task_collect` 并验证。
- **选择对话**：分页读取本机对话（可切换已归档），显示所属项目、搜索与选择。选择只设置页面中的目标，清除选择恢复当前聊天目标。
- **耗时记录**：查看实际命令平均耗时和采样次数；选择对话后按工作目录筛选。
- **交给 AI 安排**：发送用户输入的目标与所选对话信息到当前聊天，交由模型刷新元数据、检查已有任务和宿主审批。不会直接执行输入、切换聊天或自动给其他对话发消息。宿主不支持发送时可复制请求手动发送。
- **钩子设置**：查看 `/hooks` 审核指引，不自动修改信任或权限。

任务视图默认展示本机全部任务，选择对话后仅展示该对话。对话列表通过独立的只读 app-server 请求获取元数据，不读取对话正文，不包含其他主机。独立 app-server 无法得知桌面实时运行状态，因此显示“运行状态未知”；“N 个后台任务”只表示该对话有本插件的排队、运行或取消中的任务。刷新为手动操作，避免轮询启动服务。

侧边栏入口使用与记忆插件相同的宿主扩展元数据，要求宿主支持 MCP Apps 和全局入口；不支持的客户端仍可使用原有任务工具。

页面使用 Codex 风格的中性色、紧凑列表、分段导航和输入区，并同步宿主提供的主题变量、字体与安全区域边距。取消操作和钩子指引使用同一套对话框样式，不加载外部 UI 依赖。

## 可选的旧版 Prompt 功能选项

在仓库根目录运行一次，安装原生命令模板：

```sh
node plugins/yoru/scripts/install-prompt.cjs
```

新建对话或重启宿主后输入 `/prompts:yoru`，补全说明显示「Yoru · 夜航 · 显示功能选项与管理后台任务」。发送后仅展示功能选项，明确选择后才调用插件的现有工具：

| 命令 | 功能 |
| --- | --- |
| `/prompts:yoru` | 显示功能选项和用法 |
| `/prompts:yoru threads` | 列出对话、项目和运行状态，选择目标 |
| `/prompts:yoru thread THREAD_ID` | 选择明确指定的对话 |
| `/prompts:yoru tasks` | 查看后台任务 |
| `/prompts:yoru status TASK_ID` | 查看指定任务状态 |
| `/prompts:yoru logs TASK_ID` | 读取指定任务日志 |
| `/prompts:yoru wait TASK_ID` | 有界等待任务，超时返回状态但不取消命令 |
| `/prompts:yoru cancel TASK_ID` | 取消指定任务 |
| `/prompts:yoru timings` | 查看历史命令耗时 |
| `/prompts:yoru run COMMAND` | 后台运行明确指定的命令 |

该可选入口是纯文本 prompt，与侧边栏独立；不会自动安装。模板调用现有 Yoru 工具，使用前需安装并启用插件。手动运行安装脚本后模板写入 `$CODEX_HOME/prompts/yoru.md`，默认 `~/.codex/prompts/yoru.md`；同名文件内容不同时先备份，相同内容不重复写入。卸载命令入口只需删除此文件。

### 对话选择

`threads` 通过宿主已有的对话与项目工具分页读取可访问的 Codex 对话（包含归档），按真实状态标记「▶ 运行中」「空闲」「未加载」或「状态未知」，显示项目、主机和对话 ID。运行中的对话优先展示；列表较长时分页，并支持项目筛选、仅看运行中和刷新。原生选择工具可用时显示原生选项，否则使用编号列表；prompt 不改写宿主内建菜单。

选择之后，会先刷新并回显目标，再提供该对话的任务操作。选择本身不发送消息、不恢复或中断对话。任务归属按会话 ID 核实；远程对话不能直接使用本机后台命令执行器。宿主对话工具不可用或部分主机无法连接时，会明确提示可见范围，不将任务记录当成全部对话。

## 模型与运行时的配合

模型负责计划、依赖判断、前后台选择与结果验证；插件负责启动/停止进程、保存状态和日志、向任务所属对话投递完成通知。仅借鉴 Claude Code 中与本插件已有功能相对应的工作方式，详见[对照说明](skills/yoru/references/claude-workflow.md)。

任务状态为 `queued`、`running`、`cancelling`，以及终态 `completed`、`failed`、`cancelled`、`timed_out`、`interrupted`。排队状态不表示命令已经启动；退出码为 0 不等于完成条件已经验证。`task_collect` 会把终态结果标记为已读取。

通知另有 `waiting`、`sending`、`sent`、`failed`、`unknown`、`skipped` 状态。投递失败不会覆盖执行结果；投递超时会标记 `unknown`，不自动重试以免重复唤醒。取消的任务不通知原对话。未显式传入 `session_id` 时可使用宿主提供的 `CODEX_THREAD_ID`；操作其他对话时应始终传入选择的目标 ID。

实际耗时样本按执行调用单独保存到 `auto-mode/observations/`，按工作目录与命令汇总，避免并行写入互相覆盖。旧版 `observations.json` 保留在原位，不再用于后台执行判断。命令原文会存入样本，避免把秘密放在命令参数里。

`timeout_ms` 是命令执行的超时，触发进程树停止；`task_wait.timeout_ms` 只是本次等待上限（最多 60 秒）。Windows 的进程树停止可能需要额外时间，期间保持 `cancelling`，不能当作已经停止。无法确认守护进程退出码时标记 `interrupted`，不自动重跑。

## 卸载

```sh
codex plugin remove yoru@rrrrrude-plugins-market
```

MCP 服务和任务守护进程会在启动时离开插件缓存目录，避免 Windows 因工作目录占用导致卸载失败。指定的任务工作目录保持不变；MCP 调用未指定目录时使用用户目录，项目命令应始终传入明确的 `cwd`。缓存被卸载或替换后，MCP 服务会停止接收请求并退出，独立运行的后台任务仍会保存结果到用户数据目录。

如果当前运行的是旧版进程，需要先退出旧会话再完成首次卸载；更新文件不会改变旧进程已经占用的工作目录。手动安装的 prompt 位于 `~/.codex/prompts/yoru.md`（或 `$CODEX_HOME/prompts/yoru.md`），卸载插件不删除该文件与任务日志，可按需另行清理。

## 限制

这是后台任务协作，不是 Claude 的 Auto mode 权限分类器，也没有复制其内部模型提示词或创建新的模型实例。后台任务使用本机操作系统权限，不继承原生工具逐次调用的沙箱与审批，模型不得借此绕过宿主审批。机器重启后不恢复命令；自动续跑依赖本机 Codex CLI 和可恢复的原会话。

运行时仅使用 Node.js 标准库和现有 Codex CLI。`CODEX_BIN` 如有设置，需要是现有可执行文件或 JavaScript 入口的绝对路径；不通过 Shell 拼接通知命令。
