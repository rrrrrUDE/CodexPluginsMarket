'use strict';
const fs = require('node:fs');
const {createHash} = require('node:crypto');
const os = require('node:os');
const path = require('node:path');
const {readJson,writeJson} = require('./state.cjs');
const ROOT = path.join(process.env.CODEX_HOME || path.join(os.homedir(),'.codex'),'auto-mode','observations');

function recordPath(input) {
  if (!input.session_id || !input.tool_use_id) return null;
  return path.join(ROOT,createHash('sha256').update(JSON.stringify([input.session_id,input.tool_use_id])).digest('hex')+'.json');
}
function start(input, command) {
  const file = recordPath(input);
  if (!file) return;
  fs.mkdirSync(ROOT,{recursive:true});
  try { fs.writeFileSync(file,JSON.stringify({command,cwd:input.cwd || '',startedAt:Date.now()}),{encoding:'utf8',flag:'wx',mode:0o600}); }
  catch (error) { if (error.code !== 'EEXIST') throw error; }
}
function finish(input) {
  const file = recordPath(input);
  const record = file && readJson(file,null);
  if (!record || record.elapsedMs !== undefined) return;
  record.elapsedMs = Math.max(0,Date.now()-record.startedAt);
  writeJson(file,record);
}
function list(cwd) {
  if (!fs.existsSync(ROOT)) return [];
  const rows = new Map();
  for (const name of fs.readdirSync(ROOT).filter(name=>name.endsWith('.json'))) {
    const item = readJson(path.join(ROOT,name),null);
    if (!item || typeof item.command !== 'string' || !Number.isFinite(item.elapsedMs) || (cwd && item.cwd !== cwd)) continue;
    const key = JSON.stringify([item.cwd,item.command]);
    const row = rows.get(key) || {command:item.command,cwd:item.cwd,samples:0,totalMs:0};
    row.samples++; row.totalMs+=item.elapsedMs; rows.set(key,row);
  }
  return [...rows.values()].map(row=>({...row,averageMs:Math.round(row.totalMs/row.samples)}));
}
module.exports = {start,finish,list};
