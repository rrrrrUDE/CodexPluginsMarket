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
  if (event === 'UserPromptSubmit') {
    const dir = begin(input);
    if (dir) writeJson(path.join(path.dirname(dir),'_current.json'),{sessionId:input.session_id,turnId:input.turn_id});
    return;
  }
  if (event === 'Stop' || event === 'Interrupt') {
    const dir = begin(input);
    if (dir) writeJson(path.join(dir,'_end.json'),{event,updatedAt:new Date().toISOString()});
    return;
  }
  if (!['SubagentStart','SubagentStop'].includes(event) || !valid(input.agent_id)) return;
  const dir = begin(input);
  if (!dir) return;
  const start = event === 'SubagentStart';
  const previous = start ? null : read(input.session_id,null,[input.agent_id]).items[0];
  const parentTurnId = previous ? previous.parentTurnId || null : latestTurn(input.session_id);
  writeJson(path.join(dir,'agent-'+hash(input.agent_id)+(start?'.start.json':'.end.json')),
    {id:input.agent_id,kind:'agent',label:String(input.agent_type || '子智能体').slice(0,160),
      turnId:input.turn_id,parentTurnId,updatedAt:new Date().toISOString(),state:start?'active':'stopped'});
}

function latestTurn(sessionId) {
  if (!valid(sessionId)) return null;
  const dir = path.join(ROOT,hash(sessionId));
  return readJson(path.join(dir,'_current.json'),null)?.turnId || null;
}

function read(sessionId,turnId,agentIds) {
  if (!valid(sessionId)) return {items:[],closed:false};
  const sessionDir = path.join(ROOT,hash(sessionId));
  if (!fs.existsSync(sessionDir)) return {items:[],closed:false};
  const records = new Map();
  for (const scope of fs.readdirSync(sessionDir).filter(name=>/^[a-f0-9]{64}$/.test(name))) {
    const dir = path.join(sessionDir,scope);
    const scopeTurnId = readJson(path.join(dir,'_start.json'),null)?.turnId;
    for (const name of fs.readdirSync(dir).filter(name=>/^agent-[a-f0-9]{64}\.(start|end)\.json$/.test(name))) {
      const stored = readJson(path.join(dir,name),null);
      if (!stored || stored.kind !== 'agent') continue;
      const item = {...stored,turnId:stored.turnId || scopeTurnId};
      const previous = records.get(item.id);
      if (!previous || item.updatedAt > previous.updatedAt || (item.updatedAt === previous.updatedAt && name.endsWith('.end.json'))) {
        records.set(item.id,{...item,parentTurnId:item.parentTurnId || previous?.parentTurnId || null});
      } else if (!previous.parentTurnId && item.parentTurnId) previous.parentTurnId=item.parentTurnId;
    }
  }
  const items = [...records.values()].filter(item=>agentIds ? agentIds.includes(item.id)
    : !turnId || item.parentTurnId === turnId || item.turnId === turnId);
  const fixed = agentIds || (items.length>0 && items.every(item=>item.turnId===turnId&&item.parentTurnId!==turnId));
  const parentEnded = valid(turnId) && fs.existsSync(path.join(directory(sessionId,turnId),'_end.json'));
  // A parent turn ending closes discovery, but does not stop active child agents.
  return {closed:!!(fixed || parentEnded) && items.every(item=>item.state!=='active'),items};
}

module.exports = {record,latestTurn,read};
