---
description: Auto mode · 显示功能选项与管理后台任务
argument-hint: [help|tasks|status TASK_ID|logs TASK_ID|cancel TASK_ID|timings|run COMMAND]
---

处理 Auto mode 命令：

$ARGUMENTS

无参数或参数为 help 时，只显示下面的功能选项和用法，不调用工具、不启动任务：

- 查看任务：`/prompts:auto-mode tasks`
- 查看单个任务状态：`/prompts:auto-mode status TASK_ID`
- 读取任务日志：`/prompts:auto-mode logs TASK_ID`
- 取消指定任务：`/prompts:auto-mode cancel TASK_ID`
- 查看历史命令耗时：`/prompts:auto-mode timings`
- 后台运行指定命令：`/prompts:auto-mode run COMMAND`

用户明确选择功能后，使用已安装 codex_auto_mode 插件的现有工具：

- tasks：调用 task_list，使用已知的当前 session_id；无法确定时说明结果可能包含其他会话。
- status TASK_ID：调用 task_status。
- logs TASK_ID：调用 task_collect。
- cancel TASK_ID：只对用户明确给出的 ID 调用 task_cancel。
- timings：调用 task_observations，显示实际历史耗时。
- run COMMAND：仅在命令非空、用户明确要求后台执行且原有权限允许时，调用 task_start；使用当前工作目录和会话 ID，不得借此绕过宿主审批。

缺少参数或输入未知选项时，显示相应用法，不猜测 ID，不启动或取消任务。工具未加载时提示先安装或启用 Auto mode 插件，不编造结果。所有选项和结果直接以对话文本显示，不打开浏览器、面板或弹窗。
