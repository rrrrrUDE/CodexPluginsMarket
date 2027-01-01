'use strict';
const fs = require('node:fs');
const path = require('node:path');
const observations = require('../app/observations.cjs');
const activity = require('../app/activity.cjs');
const agentResume = require('../app/agent-resume.cjs');

function context(event,text) { return {hookSpecificOutput:{hookEventName:event,additionalContext:text}}; }
function handle(input) {
  if (input.review_only) return {};
  if (input.hook_event_name === 'SessionStart') {
    const instructions=fs.readFileSync(path.join(__dirname,'../skills/yoru/SKILL.md'),'utf8').replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/,'');
    return context('SessionStart','本会话已加载 Yoru 使用说明。仅使用宿主实际提供的工具；工具不可用时应说明情况。\n\n'+instructions);
  }
  activity.record(input);
  agentResume.observe(input);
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
      '子智能体启动后，用 agent_card 展示子智能体卡片，传入当前主会话和主回合 ID；卡片只收录子智能体。' +
      '主 AI 有独立工作则继续；如果只能等子结果，先用 agent_yield 登记真实 agentId，返回 shouldEndTurn 后用 final 结束当前轮，不调用等待工具挂起，也不新建聊天。' +
      '子智能体停止后插件向同一对话排入续跑消息；续跑时先用原生子智能体工具核实并读取结果，再继续原任务。' +
      '当前会话：'+JSON.stringify({session_id:input.session_id || null,turn_id:input.turn_id || null,cwd:input.cwd || null,
        running:tasks.filter(task=>['queued','running','cancelling'].includes(task.status)).map(task=>task.id).slice(0,10),
        uncollected:tasks.filter(task=>!['queued','running','cancelling'].includes(task.status)&&!task.collected).map(task=>task.id).slice(0,10)}));
  }
  return {};
}
if (require.main === module || ['SessionStart','PreToolUse','PostToolUse','UserPromptSubmit','SubagentStart','SubagentStop','Stop','Interrupt'].includes(process.argv.at(-1))) {
  try {
    const input = JSON.parse(fs.readFileSync(0,'utf8'));
    input.hook_event_name ||= process.argv.at(-1);
    process.stdout.write(JSON.stringify(handle(input)));
  } catch (error) { process.stderr.write('yoru hook: '+error.message); process.exitCode=1; }
}
module.exports = {handle};
