'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {createHash} = require('node:crypto');
const {readJson,writeJson} = require('./state.cjs');
const ROOT = path.join(process.env.CODEX_HOME || path.join(os.homedir(),'.codex'),'auto-mode','activity');
const hash = value => createHash('sha256').update(value).digest('hex');
const valid = value => typeof value === 'string' && value.length > 0 && value.length <= 200;

function directory(sessionId,turnId) {
  if (!valid(sessionId) || !valid(turnId)) return null;
  return path.join(ROOT,hash(sessionId),hash(turnId));
}

function begin(input) {
  const dir = directory(input.session_id,input.turn_id);
  if (!dir) return null;
  fs.mkdirSync(dir,{recursive:true});
  const scope = {sessionId:input.session_id,turnId:input.turn_id,startedAt:new Date().toISOString()};
  try { fs.writeFileSync(path.join(dir,'_start.json'),JSON.stringify(scope),{flag:'wx',mode:0o600}); }
  catch (error) { if (error.code !== 'EEXIST') throw error; }
  return dir;
}

function record(input) {
  if (input.review_only) return;
  const event = input.hook_event_name;
  if (event === 'UserPromptSubmit') { begin(input); return; }
  const agent = event === 'SubagentStart' || event === 'SubagentStop';
  const command = event === 'PreToolUse' || event === 'PostToolUse';
  if (command && (input.agent_id || !['Bash','exec_command'].includes(input.tool_name))) return;
  const id = agent ? input.agent_id : input.tool_use_id;
  if (!agent && !command && !['Stop','Interrupt'].includes(event)) return;
  if ((agent || command) && !valid(id)) return;
  const dir = begin(input);
  if (!dir) return;
  const updatedAt = new Date().toISOString();
  if (event === 'Stop' || event === 'Interrupt') {
    writeJson(path.join(dir,'_end.json'),{event,updatedAt});
    return;
  }
  const start = event === 'SubagentStart' || event === 'PreToolUse';
  const kind = agent ? 'agent' : 'command';
  const commandText = input.tool_input?.command || input.tool_input?.cmd;
  const label = agent ? (input.agent_type || '子智能体') : (typeof commandText === 'string' ? commandText : input.tool_name);
  writeJson(path.join(dir,kind+'-'+hash(id)+(start?'.start.json':'.end.json')),
    {id,kind,label:String(label).slice(0,160),updatedAt,state:start?'active':agent?'stopped':'returned'});
}

function latestTurn(sessionId) {
  if (!valid(sessionId)) return null;
  const dir = path.join(ROOT,hash(sessionId));
  if (!fs.existsSync(dir)) return null;
  const scopes = fs.readdirSync(dir).filter(name=>/^[a-f0-9]{64}$/.test(name))
    .map(name=>readJson(path.join(dir,name,'_start.json'),null)).filter(Boolean);
  scopes.sort((a,b)=>String(b.startedAt).localeCompare(String(a.startedAt)));
  return scopes[0]?.turnId || null;
}

function read(sessionId,turnId) {
  const dir = directory(sessionId,turnId);
  if (!dir || !fs.existsSync(dir)) return {items:[],closed:false};
  const end = readJson(path.join(dir,'_end.json'),null);
  const records = new Map();
  for (const name of fs.readdirSync(dir).filter(name=>/^(agent|command)-[a-f0-9]{64}\.(start|end)\.json$/.test(name))) {
    const item = readJson(path.join(dir,name),null);
    if (!item) continue;
    const key = item.kind+':'+item.id;
    const previous = records.get(key);
    if (!previous || item.updatedAt > previous.updatedAt || (item.updatedAt === previous.updatedAt && name.endsWith('.end.json'))) records.set(key,item);
  }
  return {closed:!!end,items:[...records.values()].map(item=>{
    if (end && item.state === 'active') return {...item,state:'unknown'};
    return item;
  })};
}

module.exports = {record,latestTurn,read};
