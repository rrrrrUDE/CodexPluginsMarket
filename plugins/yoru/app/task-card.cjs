'use strict';

const fs = require('node:fs');
const path = require('node:path');
const activity = require('./activity.cjs');
const URI = 'ui://yoru/task-card.html';
const RESOURCE = {uri:URI,name:'Yoru 任务卡片',mimeType:'text/html;profile=mcp-app',
  _meta:{ui:{csp:{}},'openai/ui':{preferredDisplayMode:'inline',availableDisplayModes:['inline']}}};
const META = {ui:{resourceUri:URI,visibility:['model','app']}};
const schema = {type:'object',properties:{session_id:{type:'string',minLength:1,maxLength:200},turn_id:{type:'string',minLength:1,maxLength:200}},required:['session_id'],additionalProperties:false};
const TOOLS = [
  {name:'task_card',title:'显示任务卡片',description:'在当前对话展示本回合后台任务、原生命令调用和子智能体事件。长任务或并行工作开始时调用一次；卡片自行读取状态，不替代结果验证。传入当前 session_id 和可用的 turn_id。',inputSchema:schema,
    annotations:{readOnlyHint:true,openWorldHint:false},_meta:META},
  {name:'yoru_card_state',title:'刷新任务卡片',description:'读取卡片所属会话和回合的状态。',inputSchema:schema,
    annotations:{readOnlyHint:true,openWorldHint:false},_meta:{ui:{visibility:['app']}}},
];
const ACTIVE = new Set(['queued','running','cancelling']);

function state(args,manager) {
  if (!args || Object.keys(args).some(key=>!['session_id','turn_id'].includes(key))
      || typeof args.session_id !== 'string' || !args.session_id || args.session_id.length > 200
      || (args.turn_id !== undefined && (typeof args.turn_id !== 'string' || !args.turn_id || args.turn_id.length > 200))) throw new Error('卡片需要有效的会话和回合 ID。');
  const turnId = args.turn_id || activity.latestTurn(args.session_id);
  const observed = activity.read(args.session_id,turnId);
  const tasks = manager.listTasks(args.session_id).filter(task=>!turnId || task.turnId === turnId || (!task.turnId && ACTIVE.has(task.status)));
  const items = tasks.map(task=>({id:'task:'+task.id,kind:'task',label:task.label,state:task.status,
    phase:task.status==='queued'?'pending':ACTIVE.has(task.status)?'active':'ended'}));
  for (const item of observed.items) items.push({...item,id:item.kind+':'+item.id,
    phase:item.state==='active'?'active':item.state==='unknown'?'unknown':'ended'});
  const counts = {ended:0,active:0,pending:0,unknown:0};
  for (const item of items) counts[item.phase]++;
  return {sessionId:args.session_id,turnId,items:items.slice(0,100),counts,total:items.length,
    closed:observed.closed,watching:counts.active>0 || counts.pending>0,
    updatedAt:new Date().toISOString()};
}

function readResource() {
  return {contents:[{...RESOURCE,text:fs.readFileSync(path.join(__dirname,'task-card.html'),'utf8')}]};
}
module.exports = {RESOURCE,META,TOOLS,state,readResource};
