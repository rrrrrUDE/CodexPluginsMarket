'use strict';

const os = require('node:os');
const readline = require('node:readline');
const {spawnCodex} = require('./codex-cli.cjs');
const definitions = require('../hooks/hooks.json').hooks;
const EVENTS = Object.keys(definitions).map(name => ({name,event:name[0].toLowerCase()+name.slice(1)}));

function summarize(groups) {
  const entries = Array.isArray(groups) ? groups : [];
  const valid = entries.length > 0 && entries.every(group => Array.isArray(group.hooks) && !group.errors?.length);
  const hooks = entries.flatMap(group => group.hooks || []);
  const states = EVENTS.map(({name,event}) => {
    const matches = hooks.filter(hook => hook.eventName === event && hook.source === 'plugin' && hook.pluginId?.split('@')[0] === 'codex_auto_mode');
    let state = valid ? 'missing' : 'unknown';
    if (matches.length) {
      const statuses = matches.map(hook => hook.enabled === false ? 'disabled' :
        ['untrusted','modified'].includes(hook.trustStatus) ? hook.trustStatus :
        hook.enabled && ['trusted','managed'].includes(hook.trustStatus) ? 'ready' : 'unknown');
      state = statuses.find(status => status !== 'ready') || 'ready';
    }
    return {name,state};
  });
  return {hooks:states,ready:states.filter(hook => hook.state === 'ready').length,total:states.length};
}

function checkHooks() {
  return new Promise(resolve => {
    let child;
    try { child = spawnCodex(['app-server','--listen','stdio://'],{cwd:os.homedir(),stdio:['pipe','pipe','ignore']}); }
    catch { resolve(summarize([])); return; }
    const lines = readline.createInterface({input:child.stdout});
    let settled = false;
    const timer = setTimeout(() => finish([]),7000);
    function finish(groups) {
      if (settled) return;
      settled = true; clearTimeout(timer); lines.close(); child.stdin.end(); child.kill();
      resolve(summarize(groups));
    }
    function send(method,params,id) { child.stdin.write(JSON.stringify({jsonrpc:'2.0',method,params,...(id === undefined ? {} : {id})})+'\n'); }
    child.on('error',() => finish([])); child.on('exit',() => finish([])); child.stdin.on('error',() => finish([]));
    lines.on('line',line => {
      let message; try { message = JSON.parse(line); } catch { return; }
      if (message.id === 1) {
        if (message.error) return finish([]);
        send('initialized',{});
        send('hooks/list',{cwds:[os.homedir()]},2);
      } else if (message.id === 2) finish(message.result?.data || []);
    });
    send('initialize',{clientInfo:{name:'auto_mode_status',version:'1.0.0'},capabilities:{experimentalApi:true}},1);
  });
}


module.exports = {summarize,checkHooks};
