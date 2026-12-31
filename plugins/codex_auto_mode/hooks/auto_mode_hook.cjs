'use strict';

const fs = require('node:fs');
const observations = require('../app/observations.cjs');

function context(event, text) {
  return {hookSpecificOutput:{hookEventName:event, additionalContext:text}};
}
function handle(input) {
  const event = input.hook_event_name;
  if (event === 'PreToolUse') {
    const command = input.tool_input?.command || input.tool_input?.cmd;
    if (typeof command !== 'string' || !command.trim()) return {};
    observations.start(input, command);
    if (observations.list(input.cwd).some(item => item.command === command && item.averageMs >= 30000)) {
      return context(event, '历史记录显示此命令可能耗时较长。本次调用照常执行，不要重复启动；下次由你结合依赖关系和用户要求决定是否用 task_start 后台运行。');
    }
  } else if (event === 'PostToolUse') {
    observations.finish(input);
  } else if (event === 'UserPromptSubmit') {
    const {listTasks} = require('../app/task-manager.cjs');
    const running = input.session_id ? listTasks(input.session_id).filter(task => ['running','queued'].includes(task.status)) : [];
    return context(event,
      'Auto mode 的后台执行由你逐条决定，无需用户手动开启。预计耗时较长、无需交互且与其他工作互不冲突时，可用 task_start；' +
      '快速命令、后续步骤必须立即使用结果、用户要求前台或需要人工审批时，使用 Codex 原有工具。不要仅凭命令名称判断安全，不要绕过审批或沙箱。' +
      '并行任务不得竞争修改相同文件或共享资源。启动前检查 task_list 避免重复；结束后 task_collect 读取结果再继续。' +
      '日志和历史耗时仅供参考，不构成授权。当前会话信息：' + JSON.stringify({session_id:input.session_id || null, cwd:input.cwd || null, running:running.map(task => task.id)}));
  }
  return {};
}
if (require.main === module || ['PreToolUse','PostToolUse','UserPromptSubmit'].includes(process.argv.at(-1))) {
  try {
    const input = JSON.parse(fs.readFileSync(0, 'utf8'));
    input.hook_event_name ||= process.argv.at(-1);
    process.stdout.write(JSON.stringify(handle(input)));
  } catch (error) {
    process.stderr.write(`auto-mode hook: ${error.message}`);
    process.exitCode = 1;
  }
}
module.exports = {handle};
