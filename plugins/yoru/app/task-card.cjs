'use strict';

const fs = require('node:fs');
const path = require('node:path');
const activity = require('./activity.cjs');
const agentResume = require('./agent-resume.cjs');
const {readDesktop} = require('./desktop.cjs');
const URI = 'ui://yoru/task-card.html';
const RESOURCE = {uri:URI,name:'Yoru 子智能体卡片',mimeType:'text/html;profile=mcp-app',
  _meta:{ui:{csp:{}},'openai/ui':{preferredDisplayMode:'inline',availableDisplayModes:['inline']}}};
const META = {ui:{resourceUri:URI,visibility:['model','app']}};
const schema = {type:'object',properties:{session_id:{type:'string',minLength:1,maxLength:200},turn_id:{type:'string',minLength:1,maxLength:200},agent_ids:{description:'可选。查看整个主回合时省略。支持子智能体 UUID，以及能在该主回合唯一匹配的代理路径。',type:'array',minItems:1,maxItems:100,uniqueItems:true,items:{type:'string',minLength:1,maxLength:200}}},required:['session_id'],additionalProperties:false};
const TOOLS = [
  {name:'agent_card',title:'显示子智能体卡片',description:'已决定派工时，在启动子智能体前调用一次；已启动则立即补开。传入主会话 session_id 和主回合 turn_id，通常省略 agent_ids。卡片自动接收启动事件；同回合继续派工时复用。',inputSchema:schema,
    annotations:{readOnlyHint:true,openWorldHint:false},_meta:META},
  {name:'task_card',title:'显示子智能体卡片（兼容入口）',description:'旧卡片入口，仅返回子智能体。新调用使用 agent_card。',inputSchema:schema,
    annotations:{readOnlyHint:true,openWorldHint:false},_meta:{ui:{resourceUri:URI,visibility:['app']}}},
  {name:'yoru_card_state',title:'刷新子智能体卡片',description:'读取卡片所属主会话中的子智能体事件。',inputSchema:schema,
    annotations:{readOnlyHint:true,openWorldHint:false},_meta:{ui:{visibility:['app']}}},
];
async function resolvePaths(sessionId, turnId, paths) {
  const candidates = new Map(paths.map(agentPath => [agentPath, new Set()]));
  const deadline = Date.now() + 7500;
  let cursor;
  const seen = new Set();
  do {
    const remaining = deadline - Date.now();
    if (remaining <= 0) throw new Error('代理路径查询超时');
    const page = await readDesktop('thread/items/list', {threadId:sessionId, turnId, cursor, limit:100}, remaining);
    for (const row of page.data) {
      const item = row.item;
      if (item?.type === 'subAgentActivity' && typeof item.agentThreadId === 'string') {
        candidates.get(item.agentPath)?.add(item.agentThreadId);
      }
    }
    cursor = page.nextCursor;
    if (seen.has(cursor)) throw new Error('代理路径分页游标重复');
    seen.add(cursor);
  } while (cursor);
  return new Map([...candidates].filter(([,ids]) => ids.size === 1).map(([agentPath,ids]) => [agentPath,[...ids][0]]));
}

async function state(args) {
  if (!args || Object.keys(args).some(key=>!['session_id','turn_id','agent_ids'].includes(key))
      || typeof args.session_id !== 'string' || !args.session_id || args.session_id.length > 200
      || (args.turn_id !== undefined && (typeof args.turn_id !== 'string' || !args.turn_id || args.turn_id.length > 200))
      || (args.agent_ids !== undefined && (!Array.isArray(args.agent_ids) || args.agent_ids.length<1 || args.agent_ids.length>100
        || new Set(args.agent_ids).size!==args.agent_ids.length || args.agent_ids.some(id=>typeof id!=='string'||!id||id.length>200)))) throw new Error('卡片需要有效的主会话、回合或子智能体 ID。');
  const turnId = args.turn_id || activity.latestTurn(args.session_id);
  const requestedIds = args.agent_ids;
  const paths = requestedIds?.filter(id => id.startsWith('/')) || [];
  let aliases = new Map();
  let pathLookupFailed = false;
  if (turnId && paths.length) {
    try { aliases = await resolvePaths(args.session_id,turnId,paths); }
    catch { pathLookupFailed = true; }
  }
  const unresolvedPaths = paths.filter(agentPath => !aliases.has(agentPath));
  const agentIds = requestedIds && [...new Set(requestedIds.filter(id => !unresolvedPaths.includes(id)).map(id => aliases.get(id) || id))];
  const observed = agentIds?.length === 0 || (!turnId && !agentIds)
    ? {items:[],closed:false} : activity.read(args.session_id,turnId,agentIds);
  const observedIds = new Set(observed.items.map(item => item.id));
  const missing = agentIds?.length > 0 && agentIds.some(id => !observedIds.has(id));
  const items = observed.items.map(item=>({...item,agentId:item.id,id:'agent:'+item.id,
    phase:item.state==='active'?'active':item.state==='stopped'?'ended':'unknown'}));
  const counts = {ended:0,active:0,pending:0,unknown:0};
  for (const item of items) counts[item.phase]++;
  const continuation=agentResume.status(args.session_id,turnId);
  return {sessionId:args.session_id,turnId,agentIds:(unresolvedPaths.length ? requestedIds : agentIds) || null,
    items:items.slice(0,100),counts,total:items.length,unresolvedPaths,pathLookupFailed,missing:!!missing,
    closed:observed.closed && !missing,watching:counts.active>0 || !!continuation&&['waiting_for_turn_end','waiting_for_agents','sending'].includes(continuation.status),continuation,
    updatedAt:new Date().toISOString()};
}

function readResource() {
  return {contents:[{...RESOURCE,text:fs.readFileSync(path.join(__dirname,'task-card.html'),'utf8')}]};
}
module.exports = {RESOURCE,META,TOOLS,state,readResource};
