---
description: Auto mode · 显示功能选项与管理后台任务
argument-hint: [help|threads|thread THREAD_ID|tasks|status TASK_ID|logs TASK_ID|wait TASK_ID|cancel TASK_ID|timings|run COMMAND]
---

处理 Auto mode 命令：

$ARGUMENTS

无参数或参数为 help 时，只显示下面的功能选项和用法，不调用工具、不启动任务：

- 选择要操作的对话：`/prompts:auto-mode threads`
- 直接选择指定对话：`/prompts:auto-mode thread THREAD_ID`
- 查看任务：`/prompts:auto-mode tasks`
- 查看单个任务状态：`/prompts:auto-mode status TASK_ID`
- 读取任务日志：`/prompts:auto-mode logs TASK_ID`
- 有界等待任务：`/prompts:auto-mode wait TASK_ID`
- 取消指定任务：`/prompts:auto-mode cancel TASK_ID`
- 查看历史命令耗时：`/prompts:auto-mode timings`
- 后台运行指定命令：`/prompts:auto-mode run COMMAND`

用户明确选择功能后，使用已安装 codex_auto_mode 插件的现有工具：

- threads / thread：按下面的对话选择流程操作。只有选择目标，不发送消息、不启动任务。
- tasks：调用 task_list，传入用户选定对话的 ID；尚未选择时使用当前 session_id，无法确认时先让用户选择，不混合其他对话的任务。
- status TASK_ID：调用 task_status。
- logs TASK_ID：调用 task_collect。
- wait TASK_ID：调用 task_wait 做一次有界等待；等待结束不代表命令已经结束，不循环轮询。
- cancel TASK_ID：只对用户明确给出的 ID 调用 task_cancel。
- timings：调用 task_observations，传入目标工作目录，显示实际历史耗时。
- run COMMAND：仅在命令非空、用户明确要求后台执行且原有权限允许时，调用 task_start；使用目标对话的 cwd 和 ID，不得借此绕过宿主审批。目标不在本机时，不通过本机 task_start 代为执行。

## 对话选择

使用宿主已有的对话工具，不添加新的 MCP 工具、HTML 页面或本地对话数据库解析器。

1. 通过可用的 list_projects 获取项目 ID 与名称，通过 list_threads 的 recent 模式获取可访问的主机及实时状态。再按每个主机以 history 模式分页列出 Codex 对话，读取返回的 nextCursor 直到结束；另取 archived=true 的归档对话。按 hostId 与 id 去重，合并 recent 返回的最新状态。连接不可用或分页未完成时明确显示范围，不把部分结果称为全部。ChatGPT 对话仅在用户明确要求且宿主支持时加入。
2. 仅用元数据生成选项：稳定序号、标题、项目名、运行状态、主机、对话 ID。projectId 对应 list_projects 的项目名；无项目时标记「未分组」，不按相似 cwd 猜项目。不要读取正文来填列表。
3. status 为 active（包括对象形式的 status.type）时标记「▶ 运行中」；idle 标记「空闲」；notLoaded 标记「未加载」；等待批准或输入时保留相应提示；未知状态标记「状态未知」。归档对话另加「已归档」。不可用更新时间或未读标记推断运行中。将运行中的对话排在前面，同组按项目、更新时间排序。
4. 使用宿主当前可用的原生选择工具列出「状态 · 标题 · 项目」供选择；若工具不可用或容量不足，输出编号列表，分页展示（每页最多 20 条），支持下一页、按项目筛选、仅看运行中和刷新。短列表也要显示对应完整 ID；同名对话必须以 ID/主机区分。保持本次列表的序号映射，刷新后重新给出映射。
5. 用户以序号、完整 ID 或唯一标题选择；歧义时让用户明确目标，不能默认第一项。thread THREAD_ID 可直接定位，但同一 ID 涉及多个主机时也要明确主机。
6. 选定后调用 read_thread（includeTurns=false）刷新目标元数据，回显「当前目标：标题 / 项目 / 主机 / ID / 状态」，再显示 tasks、run、status、logs、cancel 的用法。选择仅在当前对话内生效；切换目标要明确回显。不得仅因选中就导航、发消息、恢复或中断该对话。
7. 操作前重新核实目标。status、logs、wait、cancel 必须先用 task_list(session_id=目标 ID) 确认任务属于目标对话；选中了其他对话时，不能把任意任务 ID 直接套用。归档对话可以查看记录，但不得自行取消归档或恢复。用户需要给其他对话发消息时，必须有明确的消息内容与目标授权，才可使用宿主的 send_message_to_thread。

所需宿主对话工具不可用时，说明无法列出完整对话，保留当前会话的任务功能；不要扫描用户文件或从后台任务记录编造对话列表。

缺少参数或输入未知选项时，显示相应用法，不猜测 ID，不启动或取消任务。工具未加载时提示先安装或启用 Auto mode 插件，不编造结果。所有选项和结果直接以对话文本显示，不打开浏览器、面板或弹窗。

分别显示任务执行状态和 notification 投递状态。queued 不是已启动，cancelling 不是已停止，completed 不是结果已验证，sent 不是原会话已处理。读取终态日志后再判断是否继续；失败、超时或中断不自动重跑，取消的任务不自动续跑。
