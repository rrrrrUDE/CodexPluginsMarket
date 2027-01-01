'use strict';
const fs = require('node:fs');
const observations = require('../app/observations.cjs');
const activity = require('../app/activity.cjs');

function context(event,text) { return {hookSpecificOutput:{hookEventName:event,additionalContext:text}}; }
function handle(input) {
  if (input.review_only) return {};
  activity.record(input);
  const event = input.hook_event_name;
  if (event === 'PreToolUse') {
    const command = input.tool_input?.command || input.tool_input?.cmd;
    if (typeof command !== 'string' || !command.trim()) return {};
    observations.start(input,command);
    const configured = Number(process.env.CODEX_AUTO_MODE_THRESHOLD_MS);
    const threshold = Number.isFinite(configured) && configured > 0 ? configured : 30000;
    if (observations.list(input.cwd).some(row=>row.command===command && row.averageMs >= threshold)) {
      return context(event,'此命令历史耗时较长。本次原生命令继续执行，不得重复启动。下次由模型结合依赖、交互需求和用户授权决定是否改用 task_start。');
    }
  } else if (event === 'PostToolUse') {
    observations.finish(input);
  } else if (event === 'UserPromptSubmit') {
    const tasks = input.session_id ? require('../app/task-manager.cjs').listTasks(input.session_id) : [];
    return context(event,
      'Yoru · 夜航：由你判断并行依赖和是否后台执行；独立、非交互且已授权的长任务可用 task_start。' +
      '需要马上使用结果、需要用户输入或审批时使用原生工具。钩子仅记录耗时，不批准、改写或重放命令。' +
      '避免同时修改相同文件或共享输出，启动前查 task_list；任务结束后 task_collect 读取结果再决定下一步。' +
      '只剩后台工作时等待完成通知，不密集轮询。执行结束不等于验证通过，通知失败也不等于任务失败。' +
      '长任务或并行子智能体开始时，用 task_card 展示一次当前会话和回合的任务卡片；task_start 会附带卡片，界面自行刷新。' +
      '当前会话：'+JSON.stringify({session_id:input.session_id || null,turn_id:input.turn_id || null,cwd:input.cwd || null,
        running:tasks.filter(task=>['queued','running','cancelling'].includes(task.status)).map(task=>task.id).slice(0,10),
        uncollected:tasks.filter(task=>!['queued','running','cancelling'].includes(task.status)&&!task.collected).map(task=>task.id).slice(0,10)}));
  }
  return {};
}
if (require.main === module || ['PreToolUse','PostToolUse','UserPromptSubmit','SubagentStart','SubagentStop','Stop','Interrupt'].includes(process.argv.at(-1))) {
  try {
    const input = JSON.parse(fs.readFileSync(0,'utf8'));
    input.hook_event_name ||= process.argv.at(-1);
    process.stdout.write(JSON.stringify(handle(input)));
  } catch (error) { process.stderr.write('yoru hook: '+error.message); process.exitCode=1; }
}
module.exports = {handle};
