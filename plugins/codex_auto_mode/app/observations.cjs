'use strict';

const fs = require('node:fs');
const {createHash} = require('node:crypto');
const os = require('node:os');
const path = require('node:path');
const directory = path.join(process.env.CODEX_HOME || path.join(os.homedir(), '.codex'), 'auto-mode', 'observations');

function recordPath(input) {
  if (!input.session_id || !input.tool_use_id) return null;
  const id = createHash('sha256').update(JSON.stringify([input.session_id,input.tool_use_id])).digest('hex');
  return path.join(directory, `${id}.json`);
}
function start(input, command) {
  const file = recordPath(input);
  if (!file) return;
  fs.mkdirSync(directory, {recursive:true});
  // Each invocation owns its record, so parallel hooks never overwrite another sample.
  fs.writeFileSync(file, JSON.stringify({command,cwd:input.cwd || '',startedAt:Date.now()}), {encoding:'utf8',mode:0o600});
}
function finish(input) {
  const file = recordPath(input);
  if (!file || !fs.existsSync(file)) return;
  const item = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (item.elapsedMs !== undefined) return;
  item.elapsedMs = Math.max(0, Date.now() - item.startedAt);
  fs.writeFileSync(file, JSON.stringify(item), 'utf8');
}
function list(cwd) {
  const result = new Map();
  if (fs.existsSync(directory)) for (const name of fs.readdirSync(directory)) {
    if (!name.endsWith('.json')) continue;
    let item;
    try { item = JSON.parse(fs.readFileSync(path.join(directory,name),'utf8')); } catch { continue; }
    if (typeof item.command !== 'string' || !Number.isFinite(item.elapsedMs) || (cwd && item.cwd !== cwd)) continue;
    const key = JSON.stringify([item.cwd,item.command]);
    const entry = result.get(key) || {command:item.command,cwd:item.cwd,samples:0,totalMs:0};
    entry.samples++; entry.totalMs += item.elapsedMs;
    result.set(key,entry);
  }
  return [...result.values()].map(item => ({...item,averageMs:Math.round(item.totalMs/item.samples)}));
}

module.exports = {start,finish,list};
