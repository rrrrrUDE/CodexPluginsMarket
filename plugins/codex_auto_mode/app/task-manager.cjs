'use strict';

const {spawn} = require('node:child_process');
const {randomUUID} = require('node:crypto');
const {mkdirSync, readFileSync, writeFileSync} = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const readline = require('node:readline');
const hookStatus = require('./hook-status.cjs');
const observations = require('./observations.cjs');
const {spawnCodex} = require('./codex-cli.cjs');

const ROOT = path.join(process.env.CODEX_HOME || path.join(os.homedir(), '.codex'), 'auto-mode');
const TASK_DIR = path.join(ROOT, 'tasks');
mkdirSync(TASK_DIR, {recursive: true});

function fileFor(id) { return path.join(TASK_DIR, `${id}.json`); }
function readJson(file, fallback) {
  try { return JSON.parse(readFileSync(file, 'utf8')); } catch { return fallback; }
}
function writeJson(file, value) { writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`, 'utf8'); }
function taskPath(id) {
  if (!/^[0-9a-f-]{16,64}$/i.test(id)) throw new Error('Invalid task id.');
  return fileFor(id);
}
function readTask(id) { const task = readJson(taskPath(id), null); if (!task) throw new Error(`Unknown task: ${id}`); return task; }
function decode(value) { return Buffer.from(String(value || ''), 'base64').toString('utf8'); }
function safeTail(file, max = 12000) {
  try { const text = readFileSync(file, 'utf8'); return text.length > max ? text.slice(-max) : text; } catch { return ''; }
}
function summarize(task) {
  return {id: task.id, label: task.label, command: task.command, cwd: task.cwd, status: task.status,
    pid: task.pid ?? null, startedAt: task.startedAt, finishedAt: task.finishedAt ?? null,
    exitCode: task.exitCode ?? null};
}
function killProcess(pid) {
  if (!pid) return;
  if (process.platform === 'win32') spawn('taskkill', ['/PID', String(pid), '/T', '/F'], {stdio:'ignore', windowsHide:true});
  else { try { process.kill(-pid, 'SIGTERM'); } catch {} }
}

function codexQueue(task) {
  if (!task.sessionId || task.autoResume === false || task.status === 'cancelled') return;
  const message = `后台任务 ${task.id} 已${task.exitCode === 0 ? '完成' : '结束'}，退出码 ${task.exitCode ?? 'unknown'}。请使用 codex_auto_mode 的 task_collect 读取日志并继续原任务。`;
  const args = ['queue', '--thread', task.sessionId, '--message', message, '--resume'];
  let child;
  try { child = spawnCodex(args, {stdio:'ignore'}); }
  catch (error) { task.resumeError = error.message; writeJson(fileFor(task.id),task); return; }
  child.once('error',error => { task.resumeError = error.message; writeJson(fileFor(task.id),task); });
  child.once('exit',code => { if (code !== 0) { task.resumeError = `Codex queue exited with code ${code}`; writeJson(fileFor(task.id),task); } });
  child.unref();
}

function startTask({command, cwd, label, sessionId, autoResume = true, timeoutMs = null}) {
  if (typeof command !== 'string' || !command.trim()) throw new Error('command must be a non-empty string.');
  const resolvedCwd = path.resolve(cwd || process.cwd());
  const id = randomUUID();
  const outputFile = path.join(TASK_DIR, `${id}.log`);
  const task = {id, label: label || command.slice(0, 80), command, cwd: resolvedCwd, sessionId: sessionId || process.env.CODEX_THREAD_ID || null,
    autoResume: Boolean(autoResume), timeoutMs: timeoutMs == null ? null : Number(timeoutMs), status: 'queued',
    startedAt: new Date().toISOString(), outputFile};
  writeJson(fileFor(id), task);
  const watcher = spawn(process.execPath, [__filename, 'watch-task', id], {detached:true, windowsHide:true, stdio:'ignore'});
  watcher.unref();
  task.status = 'running';
  return summarize(task);
}

function watchTask(id) {
  const task = readTask(id);
  const output = require('node:fs').openSync(task.outputFile, 'a');
  const child = spawn(task.command, {cwd: task.cwd, shell:true, windowsHide:true, stdio:['ignore', output, output]});
  task.status = 'running'; task.pid = child.pid; writeJson(fileFor(id), task);
  let timer = null;
  if (task.timeoutMs && task.timeoutMs > 0) timer = setTimeout(() => killProcess(child.pid), task.timeoutMs);
  child.on('exit', (code, signal) => {
    if (timer) clearTimeout(timer);
    const current = readJson(fileFor(id), task);
    if (current.status !== 'cancelled') current.status = signal ? 'killed' : 'completed';
    current.exitCode = code; current.signal = signal || null;
    current.finishedAt = new Date().toISOString(); writeJson(fileFor(id), current);
    try { require('node:fs').closeSync(output); } catch {}
    codexQueue(current);
  });
}

function listTasks(sessionId, status) {
  return require('node:fs').readdirSync(TASK_DIR).filter(name => name.endsWith('.json')).map(name => readJson(path.join(TASK_DIR, name), null))
    .filter(Boolean).filter(task => (!sessionId || task.sessionId === sessionId) && (!status || task.status === status))
    .sort((a, b) => String(b.startedAt).localeCompare(String(a.startedAt))).map(summarize);
}

function collectTask(id) { const task = readTask(id); return {...summarize(task), output: safeTail(task.outputFile)}; }
function cancelTask(id) {
  const task = readTask(id);
  if (task.status === 'queued') { task.status = 'cancelled'; task.finishedAt = new Date().toISOString(); writeJson(fileFor(id), task); return summarize(task); }
  if (task.status !== 'running') return summarize(task);
  killProcess(task.pid);
  task.status = 'cancelled'; task.finishedAt = new Date().toISOString(); writeJson(fileFor(id), task); return summarize(task);
}
function waitTask(id, timeoutMs = 60000) {
  const deadline = Date.now() + Math.max(0, Number(timeoutMs));
  return new Promise(resolve => {
    const poll = () => { const task = readTask(id); if (!['running', 'queued'].includes(task.status) || Date.now() >= deadline) return resolve(collectTask(id)); setTimeout(poll, 250); };
    poll();
  });
}

function tools() {
  const string = {type: 'string'};
  return [
    {name:'get_auto_mode_hook_status',title:'检查 Auto mode 钩子',description:'只读检查插件钩子是否启用并受信任。',inputSchema:{type:'object',properties:{}},annotations:{readOnlyHint:true}},
    {name:'task_start', title:'启动后台任务', description:'由 AI 判断适合时调用：预计耗时较长、无需交互、用户已授权且不与其他任务冲突的命令。快速、需要立即结果或需要审批的命令用原生工具。后台任务使用本机权限，不绕过审批或沙箱。', inputSchema:{type:'object',required:['command'],properties:{command:string,cwd:string,label:string,session_id:string,auto_resume:{type:'boolean'},timeout_ms:{type:'number'}}}},
    {name:'task_list', title:'列出后台任务', description:'查看当前后台任务及其状态。', inputSchema:{type:'object',properties:{session_id:string,status:string}}},
    {name:'task_status', title:'查看任务状态', description:'查看一个后台任务的状态。', inputSchema:{type:'object',required:['task_id'],properties:{task_id:string}}},
    {name:'task_collect', title:'收集任务输出', description:'读取后台任务的状态和日志尾部。', inputSchema:{type:'object',required:['task_id'],properties:{task_id:string}}},
    {name:'task_wait', title:'等待后台任务', description:'等待一个任务完成一段时间并返回最新状态。', inputSchema:{type:'object',required:['task_id'],properties:{task_id:string,timeout_ms:{type:'number'}}}},
    {name:'task_cancel', title:'取消后台任务', description:'终止一个仍在运行的后台任务。', inputSchema:{type:'object',required:['task_id'],properties:{task_id:string}}},
    {name:'task_observations', title:'查看耗时命令', description:'查看实际耗时供 AI 判断是否后台执行；历史记录不代表授权。', inputSchema:{type:'object',properties:{cwd:string}}}
  ];
}
function call(name, args) {
  if (name === 'get_auto_mode_hook_status') return hookStatus.checkHooks();
  if (name === 'task_start') return startTask({command:args.command,cwd:args.cwd,label:args.label,sessionId:args.session_id,autoResume:args.auto_resume !== false,timeoutMs:args.timeout_ms});
  if (name === 'task_list') return listTasks(args.session_id, args.status);
  if (name === 'task_status') return summarize(readTask(args.task_id));
  if (name === 'task_collect') return collectTask(args.task_id);
  if (name === 'task_wait') return waitTask(args.task_id, args.timeout_ms);
  if (name === 'task_cancel') return cancelTask(args.task_id);
  if (name === 'task_observations') return observations.list(args.cwd);
  throw new Error(`Unknown tool: ${name}`);
}

function serve() {
  const rl = readline.createInterface({input:process.stdin});
  rl.on('line', async line => {
    let request; try { request = JSON.parse(line); } catch { return; }
    if (request.id === undefined) return;
    let result;
    try {
      if (request.method === 'initialize') result = {protocolVersion:request.params?.protocolVersion,capabilities:{tools:{}},serverInfo:{name:'codex_auto_mode',version:'1.0.0'},instructions:'由你逐条判断是否后台执行：长耗时、非交互且可独立推进的已授权任务用 task_start，快速任务及需要审批的任务用宿主原生工具。历史耗时仅是建议。通过 get_auto_mode_hook_status 查看钩子状态；用户在宿主 /hooks 中审核。使用原生命令提示词控制任务，不打开管理页。'};
      else if (request.method === 'tools/list') result = {tools:tools()};
      else if (request.method === 'resources/list') result = {resources:[]};
      else if (request.method === 'resources/templates/list') result = {resourceTemplates:[]};
      else if (request.method === 'tools/call') {
        const data = await call(request.params.name, request.params.arguments || {});
        result = {content:[{type:'text',text:JSON.stringify(data,null,2)}],structuredContent:Array.isArray(data) ? {items:data} : data};
      }
      else if (request.method === 'ping') result = {};
      else throw new Error(`Method not found: ${request.method}`);
      process.stdout.write(`${JSON.stringify({jsonrpc:'2.0',id:request.id,result})}\n`);
    } catch (error) { process.stdout.write(`${JSON.stringify({jsonrpc:'2.0',id:request.id,error:{code:-32000,message:error.message}})}\n`); }
  });
}

if (require.main === module) {
  if (process.argv[2] === 'watch-task') {
    watchTask(process.argv[3]);
  } else if (process.argv[2] === 'launch-shell') {
    const task = startTask({command:decode(process.argv[3]),cwd:decode(process.argv[4]),label:decode(process.argv[5]) || '自动后台任务',sessionId:decode(process.argv[6]),autoResume:true});
    process.stdout.write(`${JSON.stringify({task})}\n`);
  } else serve();
}

module.exports = {startTask, listTasks, collectTask, waitTask, cancelTask, tools, call};
