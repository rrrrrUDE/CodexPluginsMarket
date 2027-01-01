'use strict';

const fs = require('node:fs');
const path = require('node:path');
const activity = require('./activity.cjs');
const agentResume = require('./agent-resume.cjs');
const URI = 'ui://yoru/task-card.html';
const RESOURCE = {uri:URI,name:'Yoru 子智能体卡片',mimeType:'text/html;profile=mcp-app',
  _meta:{ui:{csp:{}},'openai/ui':{preferredDisplayMode:'inline',availableDisplayModes:['inline']}}};
const META = {ui:{resourceUri:URI,visibility:['model','app']}};
const schema = {type:'object',properties:{session_id:{type:'string',minLength:1,maxLength:200},turn_id:{type:'string',minLength:1,maxLength:200},agent_ids:{type:'array',minItems:1,maxItems:100,uniqueItems:true,items:{type:'string',minLength:1,maxLength:200}}},required:['session_id'],additionalProperties:false};
const TOOLS = [
  {name:'agent_card',title:'显示子智能体卡片',description:'仅展示真实子智能体事件。启动后调用一次，传入主会话 session_id 和主回合 turn_id；可用 agent_ids 明确选择。卡片自行刷新。有独立工作则继续；需要结束本轮等待时调用 agent_yield，收到续跑后核实原生结果。',inputSchema:schema,
    annotations:{readOnlyHint:true,openWorldHint:false},_meta:META},
  {name:'task_card',title:'显示子智能体卡片（兼容入口）',description:'旧卡片入口，仅返回子智能体。新调用使用 agent_card。',inputSchema:schema,
    annotations:{readOnlyHint:true,openWorldHint:false},_meta:{ui:{resourceUri:URI,visibility:['app']}}},
  {name:'yoru_card_state',title:'刷新子智能体卡片',description:'读取卡片所属主会话中的子智能体事件。',inputSchema:schema,
    annotations:{readOnlyHint:true,openWorldHint:false},_meta:{ui:{visibility:['app']}}},
];
function state(args) {
  if (!args || Object.keys(args).some(key=>!['session_id','turn_id','agent_ids'].includes(key))
      || typeof args.session_id !== 'string' || !args.session_id || args.session_id.length > 200
      || (args.turn_id !== undefined && (typeof args.turn_id !== 'string' || !args.turn_id || args.turn_id.length > 200))
      || (args.agent_ids !== undefined && (!Array.isArray(args.agent_ids) || args.agent_ids.length<1 || args.agent_ids.length>100
        || new Set(args.agent_ids).size!==args.agent_ids.length || args.agent_ids.some(id=>typeof id!=='string'||!id||id.length>200)))) throw new Error('卡片需要有效的主会话、回合或子智能体 ID。');
  const turnId = args.turn_id || activity.latestTurn(args.session_id);
  const observed = turnId || args.agent_ids ? activity.read(args.session_id,turnId,args.agent_ids) : {items:[],closed:false};
  const items = observed.items.map(item=>({...item,agentId:item.id,id:'agent:'+item.id,
    phase:item.state==='active'?'active':item.state==='stopped'?'ended':'unknown'}));
  const counts = {ended:0,active:0,pending:0,unknown:0};
  for (const item of items) counts[item.phase]++;
  const continuation=agentResume.status(args.session_id,turnId);
  return {sessionId:args.session_id,turnId,agentIds:args.agent_ids || null,items:items.slice(0,100),counts,total:items.length,
    closed:observed.closed,watching:counts.active>0 || !!continuation&&['waiting_for_turn_end','waiting_for_agents','sending'].includes(continuation.status),continuation,
    updatedAt:new Date().toISOString()};
}

function readResource() {
  return {contents:[{...RESOURCE,text:fs.readFileSync(path.join(__dirname,'task-card.html'),'utf8')}]};
}
module.exports = {RESOURCE,META,TOOLS,state,readResource};
