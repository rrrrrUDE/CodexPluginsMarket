'use strict';

const assert = require('node:assert/strict');
const {test,after} = require('node:test');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {spawn} = require('node:child_process');

const temporary = fs.mkdtempSync(path.join(os.tmpdir(),'codex-auto-regression-'));
process.env.CODEX_HOME = temporary;
const {handle} = require('../hooks/auto_mode_hook.cjs');
const observations = require('../app/observations.cjs');
const status = require('../app/hook-status.cjs');
const manager = require('../app/task-manager.cjs');
const events = ['PreToolUse','PostToolUse','UserPromptSubmit'];
after(() => fs.rmSync(temporary,{recursive:true,force:true}));

test('commands stay in the native execution path regardless of name or duration',() => {
  for (const [index,command] of ['npm run build','pytest','git push origin main','echo hello'].entries()) {
    const input = {session_id:'native',tool_use_id:`call-${index}`,cwd:temporary,tool_input:{command}};
    const decision = handle({...input,hook_event_name:'PreToolUse'});
    assert.equal(decision.hookSpecificOutput?.updatedInput,undefined);
    assert.equal(decision.hookSpecificOutput?.permissionDecision,undefined);
    handle({...input,hook_event_name:'PostToolUse'});
  }
  const directory = path.join(temporary,'auto-mode','observations');
  for (const name of fs.readdirSync(directory)) {
    const file = path.join(directory,name);
    const value = JSON.parse(fs.readFileSync(file,'utf8'));
    value.elapsedMs = 45000;fs.writeFileSync(file,JSON.stringify(value));
  }
  const result = handle({hook_event_name:'PreToolUse',session_id:'second',tool_use_id:'long',cwd:temporary,tool_input:{command:'npm run build'}});
  assert.match(result.hookSpecificOutput.additionalContext,/本次调用照常执行/);
  assert.equal(result.hookSpecificOutput.updatedInput,undefined);
  assert.equal(result.hookSpecificOutput.permissionDecision,undefined);
  assert.equal(observations.list('different-workspace').length,0);
});

test('every prompt offers AI choice and only counts the originating session tasks',() => {
  fs.writeFileSync(path.join(temporary,'auto-mode','tasks','foreign.json'),JSON.stringify({id:'foreign',sessionId:'other',status:'running',startedAt:''}));
  const result = handle({hook_event_name:'UserPromptSubmit',session_id:'mine',cwd:temporary});
  assert.match(result.hookSpecificOutput.additionalContext,/由你逐条决定/);
  assert.match(result.hookSpecificOutput.additionalContext,/不要绕过审批或沙箱/);
  assert.match(result.hookSpecificOutput.additionalContext, /"session_id":"mine"/);
  assert.match(result.hookSpecificOutput.additionalContext, /"running":\[\]/);
});

function fixture(trustStatus = 'trusted',enabled = true) {
  return [{hooks:events.map(name => ({eventName:name[0].toLowerCase()+name.slice(1),source:'plugin',pluginId:'codex_auto_mode@test',trustStatus,enabled})),errors:[]}];
}
test('hook status distinguishes trust, disablement, missing hooks and unavailable host',() => {
  assert.equal(status.summarize(fixture()).ready,3);
  for (const state of ['untrusted','modified']) assert.ok(status.summarize(fixture(state)).hooks.every(hook => hook.state === state));
  assert.ok(status.summarize(fixture('trusted',false)).hooks.every(hook => hook.state === 'disabled'));
  assert.ok(status.summarize([{hooks:[],errors:[]}]).hooks.every(hook => hook.state === 'missing'));
  assert.ok(status.summarize([]).hooks.every(hook => hook.state === 'unknown'));
  const mixed = fixture();mixed[0].hooks.push({...mixed[0].hooks[0],trustStatus:'modified'});
  assert.equal(status.summarize(mixed).ready,2);
  assert.equal(status.summarize(fixture()).total,Object.keys(require('../hooks/hooks.json').hooks).length);
});

function connect(script,env = {}) {
  const child = spawn(process.execPath,[script],{env:{...process.env,...env},stdio:['pipe','pipe','pipe'],windowsHide:true});
  const waiting = new Map();let buffer = '';let id = 0;
  child.stdout.on('data',data => {
    buffer += data;
    let end;
    while ((end = buffer.indexOf('\n')) >= 0) {
      const message = JSON.parse(buffer.slice(0,end));buffer = buffer.slice(end+1);
      waiting.get(message.id)?.(message);waiting.delete(message.id);
    }
  });
  return {child,request(method,params = {}) {
    return new Promise((resolve,reject) => {
      const number = ++id;
      const timer = setTimeout(() => {child.kill();reject(new Error('Protocol timed out'));},10000);
      waiting.set(number,message => {clearTimeout(timer);resolve(message);});
      child.stdin.write(JSON.stringify({jsonrpc:'2.0',id:number,method,params})+'\n');
    });
  }};
}

test('MCP has no custom UI, resolves async waits and checks real host protocol', {timeout:20000},async () => {
  const fake = path.join(temporary,'codex-fixture.cjs');
  fs.writeFileSync(fake,`const r=require('node:readline').createInterface({input:process.stdin});
r.on('line',line=>{const q=JSON.parse(line);if(q.id===undefined)return;const result=q.method==='hooks/list'?{data:${JSON.stringify(fixture('modified'))}}:{};console.log(JSON.stringify({id:q.id,result}));});`);
  const original = process.env.CODEX_BIN;
  process.env.CODEX_BIN = fake;
  try {
    assert.equal((await status.checkHooks()).hooks[0].state,'modified');
    const client = connect(path.join(__dirname,'../app/task-manager.cjs'),{CODEX_BIN:fake});
    try {
      const initialized = await client.request('initialize',{protocolVersion:'2025-11-25'});
      assert.equal(initialized.result.capabilities.resources,undefined);
      const tools = (await client.request('tools/list')).result.tools;
      assert.ok(tools.every(tool => !tool._meta?.ui && !tool._meta?.['openai/ui']));
      assert.ok(tools.every(tool => !tool.name.startsWith('open_')));
      assert.ok(tools.find(tool => tool.name === 'get_auto_mode_hook_status'));
      assert.deepEqual((await client.request('resources/list')).result.resources,[]);
      assert.ok((await client.request('resources/read',{uri:'ui://codex-auto-mode/manage.html'})).error);
      const check = await client.request('tools/call',{name:'get_auto_mode_hook_status'});
      assert.equal(check.result.structuredContent.ready,0);
      const started = await client.request('tools/call',{name:'task_start',arguments:{command:`"${process.execPath}" -e "setTimeout(()=>console.log('finished'),150)"`,cwd:temporary,auto_resume:false}});
      const task = started.result.structuredContent;
      const waited = await client.request('tools/call',{name:'task_wait',arguments:{task_id:task.id,timeout_ms:5000}});
      assert.equal(waited.result.structuredContent.status,'completed');
      assert.match(waited.result.structuredContent.output,/finished/);
      assert.equal(waited.result.structuredContent.exitCode,0);
    } finally {client.child.stdin.end();await new Promise(resolve => client.child.once('close',resolve));}
  } finally {if (original === undefined) delete process.env.CODEX_BIN; else process.env.CODEX_BIN = original;}
});


test('native prompt installation is idempotent, backs up existing content and advertises controls',() => {
  const {installPrompt} = require('../scripts/install-prompts.cjs');
  const home = path.join(temporary,'prompt-home');
  const first = installPrompt(home);
  assert.equal(first.changed,true);
  assert.equal(path.basename(first.path),'auto-mode.md');
  const source = fs.readFileSync(first.path,'utf8');
  assert.match(source,/^---\ndescription: Auto mode · 显示后台任务、日志与钩子状态/m);
  assert.match(source,/argument-hint:.*status.*tasks.*hooks.*logs TASK_ID.*cancel TASK_ID/);
  assert.match(source,/\$ARGUMENTS/);
  assert.equal(installPrompt(home).changed,false);
  fs.writeFileSync(first.path,'user existing prompt');
  const replaced = installPrompt(home);
  assert.equal(fs.readFileSync(replaced.backup,'utf8'),'user existing prompt');
  assert.equal(fs.readFileSync(replaced.path,'utf8'),source);
  assert.ok(!fs.readdirSync(path.dirname(first.path)).some(name => name.endsWith('.tmp')));
  const skill = fs.readFileSync(path.join(__dirname,'../skills/auto-mode/SKILL.md'),'utf8');
  for (const command of ['status','tasks','hooks','logs TASK_ID','cancel TASK_ID']) assert.ok(skill.includes('`'+command+'`'));
  assert.match(skill,/缺少 ID 时不得取消任何任务/);
  const metadata = fs.readFileSync(path.join(__dirname,'../skills/auto-mode/agents/openai.yaml'),'utf8');
  assert.match(metadata,/display_name: "Auto mode"/);
  assert.match(metadata,/short_description: "显示后台任务、日志与钩子状态"/);
});
