"use strict";

const {spawn} = require('node:child_process');
const {randomUUID} = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const readline = require('node:readline');
const {readJson,writeJson} = require('./state.cjs');
const {spawnCodex} = require('./codex-cli.cjs');
const observations = require('./observations.cjs');
const activity = require('./activity.cjs');
const taskCard = require('./task-card.cjs');

// Keep the existing data location so renaming the plugin does not orphan tasks or supervisors.
const ROOT = path.join(process.env.CODEX_HOME || path.join(os.homedir(),'.codex'),'auto-mode');
const TASK_DIR = path.join(ROOT,'tasks');
const ACTIVE = new Set(['queued','running','cancelling']);
const ID = /^[0-9a-f-]{16,64}$/i;
fs.mkdirSync(TASK_DIR,{recursive:true});

function taskPath(id) {
  if (typeof id !== 'string' || !ID.test(id)) throw new Error('Invalid task id.');
  return path.join(TASK_DIR,id+'.json');
}
function readTask(id) {
  const task = readJson(taskPath(id),null);
  if (!task) throw new Error(`Unknown task: ${id}`);
  return task;
}
function alive(pid) {
  if (!Number.isSafeInteger(pid) || pid <= 0) return null;
  try { process.kill(pid,0); return true; }
  catch (error) { return error.code === 'ESRCH' ? false : null; }
}
function summarize(task) {
  const stop = readJson(taskPath(task.id)+'.stop',null);
  let status = task.status;
  let error = task.error || null;
  if (ACTIVE.has(status)) {
    if (stop) status = 'cancelling';
    const owner = task.watcherPid || task.pid;
    if (owner && alive(owner) === false) {
      status = 'interrupted';
      error = 'Task supervisor is no longer running; exit status is unknown.';
    }
  }
  return {id:task.id,label:task.label,command:task.command,cwd:task.cwd,sessionId:task.sessionId,turnId:task.turnId || null,
    status,pid:task.pid ?? null,createdAt:task.createdAt || task.startedAt,startedAt:task.startedAt,
    finishedAt:task.finishedAt ?? null,exitCode:task.exitCode ?? null,signal:task.signal || null,error,
    stopReason:stop?.reason || null,stopError:task.stopError || null,
    notification:task.notification || {status:'unknown'},collected:fs.existsSync(taskPath(task.id)+'.seen')};
}
function tail(file,max=12000) {
  if (!file || !fs.existsSync(file)) return {output:'',outputTruncated:false};
  const descriptor = fs.openSync(file,'r');
  try {
    const size = fs.fstatSync(descriptor).size;
    const buffer = Buffer.alloc(Math.min(size,max));
    const length = fs.readSync(descriptor,buffer,0,buffer.length,Math.max(0,size-max));
    return {output:buffer.subarray(0,length).toString('utf8').replace(/^\uFFFD+/,''),outputTruncated:size>max};
  } finally { fs.closeSync(descriptor); }
}
function queueMessage(task) {
  return new Promise(resolve => {
    let child;
    try {
      const message = `后台任务 ${task.id} 状态为 ${task.status}，退出码 ${task.exitCode ?? 'unknown'}。使用 yoru 的 task_collect 读取结果，核实后继续原任务。`;
      child = spawnCodex(['queue','--thread',task.sessionId,'--message',message,'--resume'],{cwd:os.homedir()});
    } catch (error) { resolve({status:'failed',error:error.message}); return; }
    let settled = false;
    const finish = result => { if (settled) return; settled=true;clearTimeout(timer);resolve(result); };
    const timer = setTimeout(()=>{
      finish({status:'unknown',error:'Codex queue timed out; delivery may have occurred. No automatic retry.'});
      child.kill();
    },15000);
    child.once('error',error=>finish({status:'failed',error:error.message}));
    child.once('exit',code=>finish(code===0 ? {status:'sent'} : {status:'failed',error:`Codex queue exited with code ${code}`}));
  });
}
async function notify(task) {
  if (!task.autoResume || !task.sessionId || task.status === 'cancelled') {
    task.notification = {status:'skipped',reason:task.status==='cancelled'?'cancelled':!task.autoResume?'disabled':'missing_session'};
  } else {
    task.notification = {status:'sending'};
    writeJson(taskPath(task.id),task);
    task.notification = await queueMessage(task);
  }
  writeJson(taskPath(task.id),task);
}
function startTask({command,cwd,label,sessionId,turnId,autoResume=true,timeoutMs=null}) {
  if (typeof command !== 'string' || !command.trim()) throw new Error('command must be a non-empty string.');
  if (cwd !== undefined && typeof cwd !== 'string') throw new Error('cwd must be a string.');
  if (timeoutMs !== null && (!Number.isFinite(timeoutMs) || timeoutMs < 0 || timeoutMs > 2147483647)) throw new Error('timeout_ms must be between 0 and 2147483647.');
  if (typeof autoResume !== 'boolean') throw new Error('auto_resume must be a boolean.');
  if (sessionId != null && (typeof sessionId !== 'string' || sessionId.length > 200)) throw new Error('Invalid session_id.');
  if (turnId != null && (typeof turnId !== 'string' || !turnId || turnId.length > 200)) throw new Error('Invalid turn_id.');
  const resolvedCwd = path.resolve(cwd || process.cwd());
  if (!fs.statSync(resolvedCwd).isDirectory()) throw new Error('cwd must be a directory.');
  const id = randomUUID();
  const task = {id,label:typeof label==='string'&&label?label:command.slice(0,80),command,cwd:resolvedCwd,
    sessionId:sessionId || process.env.CODEX_THREAD_ID || null,autoResume,timeoutMs,status:'queued',
    createdAt:new Date().toISOString(),startedAt:null,outputFile:path.join(TASK_DIR,id+'.log'),notification:{status:'waiting'}};
  task.turnId=turnId || activity.latestTurn(task.sessionId);
  writeJson(taskPath(id),task);
  const watcher = spawn(process.execPath,[__filename,'watch-task',id],{cwd:os.homedir(),detached:true,windowsHide:true,stdio:'ignore'});
  const failedStartup = error=>{
    const current=readTask(id);
    if(current.status!=='queued') return;
    current.status='failed';current.error=error.message;current.finishedAt=new Date().toISOString();
    writeJson(taskPath(id),current);
    notify(current).catch(error=>process.stderr.write('yoru notification: '+error.message+'\n'));
  };
  watcher.once('error',failedStartup);
  watcher.once('exit',code=>{
    failedStartup(new Error(`Task supervisor exited before startup (${code}).`));
  });
  watcher.unref();
  return summarize(task);
}
function requestStop(id,reason) {
  try { fs.writeFileSync(taskPath(id)+'.stop',JSON.stringify({reason,requestedAt:new Date().toISOString()}),{encoding:'utf8',flag:'wx',mode:0o600}); }
  catch (error) { if (error.code !== 'EEXIST') throw error; }
}
async function watchTask(id) {
  const task = readTask(id);
  task.watcherPid=process.pid;
  let stop = readJson(taskPath(id)+'.stop',null);
  if (stop) {
    task.status=stop.reason;task.finishedAt=new Date().toISOString();
    writeJson(taskPath(id),task);await notify(task);return;
  }
  const output = fs.openSync(task.outputFile,'a',0o600);
  let result;
  try {
    result = await new Promise(resolve=>{
      const child = spawn(task.command,{cwd:task.cwd,shell:true,detached:process.platform!=='win32',windowsHide:true,stdio:['ignore',output,output]});
      let spawnError = null;
      let forceTimer = null;
      let stopping = false;
      task.pid=child.pid;task.status='running';task.startedAt=new Date().toISOString();writeJson(taskPath(id),task);
      const poll = setInterval(()=>{
        if (stopping || !readJson(taskPath(id)+'.stop',null)) return;
        stopping=true;
        const failed = error=>{task.stopError=error.message;writeJson(taskPath(id),task);};
        if (process.platform==='win32') {
          const killer=spawn('taskkill',['/PID',String(child.pid),'/T','/F'],{stdio:'ignore',windowsHide:true});
          killer.once('error',failed);
          killer.once('exit',code=>{if(code!==0)failed(new Error(`taskkill exited with code ${code}`));});
        } else {
          try { process.kill(-child.pid,'SIGTERM'); }
          catch (error) { if(error.code!=='ESRCH')failed(error); }
          forceTimer=setTimeout(()=>{try{process.kill(-child.pid,'SIGKILL');}catch(error){if(error.code!=='ESRCH')failed(error);}},2000);
        }
      },100);
      const timeout = task.timeoutMs > 0 ? setTimeout(()=>requestStop(id,'timed_out'),task.timeoutMs) : null;
      child.once('error',error=>{spawnError=error.message;});
      child.once('close',(code,signal)=>{
        clearInterval(poll);clearTimeout(timeout);clearTimeout(forceTimer);
        resolve({code,signal,error:spawnError});
      });
    });
  } finally { fs.closeSync(output); }
  stop=readJson(taskPath(id)+'.stop',null);
  task.exitCode=result.code;task.signal=result.signal || null;task.error=result.error;
  task.status=stop ? stop.reason : result.code===0 ? 'completed' : 'failed';
  task.finishedAt=new Date().toISOString();writeJson(taskPath(id),task);
  await notify(task);
}
function listTasks(sessionId,status) {
  return fs.readdirSync(TASK_DIR).filter(name=>name.endsWith('.json')&&ID.test(name.slice(0,-5)))
    .map(name=>readJson(path.join(TASK_DIR,name),null)).filter(Boolean)
    .filter(task=>!sessionId||task.sessionId===sessionId).map(summarize)
    .filter(task=>!status||task.status===status)
    .sort((a,b)=>String(b.createdAt).localeCompare(String(a.createdAt)));
}
function collectTask(id) {
  const task=readTask(id);
  const summary=summarize(task);
  if(!ACTIVE.has(summary.status)) fs.writeFileSync(taskPath(id)+'.seen',new Date().toISOString(),{mode:0o600});
  return {...summary,collected:!ACTIVE.has(summary.status),...tail(task.outputFile),outputFile:task.outputFile};
}
function cancelTask(id) {
  const task=readTask(id);
  if(!ACTIVE.has(summarize(task).status)) return summarize(task);
  requestStop(id,'cancelled');
  return summarize(task);
}
async function waitTask(id,timeoutMs=60000) {
  if(!Number.isFinite(timeoutMs)||timeoutMs<0||timeoutMs>60000) throw new Error('timeout_ms must be between 0 and 60000.');
  const deadline=Date.now()+timeoutMs;
  while(ACTIVE.has(summarize(readTask(id)).status)&&Date.now()<deadline) await new Promise(resolve=>setTimeout(resolve,100));
  const task=readTask(id);
  return {...summarize(task),...tail(task.outputFile),outputFile:task.outputFile};
}
function tools() {
  const string={type:'string'};
  return [
    ...require('./dashboard.cjs').TOOLS,
    ...taskCard.TOOLS,
    {name:'task_start',title:'启动后台任务',description:'由模型判断适合时启动独立、非交互且已获授权的后台命令，并展示任务卡片。返回任务 ID，不代表执行或验证成功；需要审批的操作使用宿主原生工具。',_meta:taskCard.META,inputSchema:{type:'object',required:['command'],properties:{command:string,cwd:string,label:string,session_id:string,turn_id:string,auto_resume:{type:'boolean'},timeout_ms:{type:'number',minimum:0,maximum:2147483647}}}},
    {name:'task_list',title:'列出后台任务',description:'列出任务的状态、所属对话、结果读取和通知状态。',inputSchema:{type:'object',properties:{session_id:string,status:string}}},
    {name:'task_status',title:'查看任务状态',description:'查看执行和通知状态；执行完成不等于模型已验证结果。',inputSchema:{type:'object',required:['task_id'],properties:{task_id:string}}},
    {name:'task_collect',title:'收集任务输出',description:'读取日志尾部；终态任务会标记为已读取。',inputSchema:{type:'object',required:['task_id'],properties:{task_id:string}}},
    {name:'task_wait',title:'等待后台任务',description:'有界等待任务结束，返回状态及日志；等待超时不会取消任务。',inputSchema:{type:'object',required:['task_id'],properties:{task_id:string,timeout_ms:{type:'number',minimum:0,maximum:60000}}}},
    {name:'task_cancel',title:'取消后台任务',description:'请求任务守护进程取消指定任务。cancelling 代表正在停止；取消完成后不自动续跑。',inputSchema:{type:'object',required:['task_id'],properties:{task_id:string}}},
    {name:'task_observations',title:'查看耗时命令',description:'按工作目录查看实际命令耗时，供模型判断下一次执行方式。历史不是授权。',inputSchema:{type:'object',properties:{cwd:string}}},
  ];
}
function call(name,args) {
  if(require('./dashboard.cjs').TOOLS.some(tool=>tool.name===name)) return require('./dashboard.cjs').call(name,args,module.exports);
  if(name==='task_card'||name==='yoru_card_state')return taskCard.state(args,module.exports);
  if(name==='task_start') return startTask({command:args.command,cwd:args.cwd,label:args.label,sessionId:args.session_id,turnId:args.turn_id,autoResume:args.auto_resume===undefined?true:args.auto_resume,timeoutMs:args.timeout_ms===undefined?null:args.timeout_ms});
  if(name==='task_list') return listTasks(args.session_id,args.status);
  if(name==='task_status') return summarize(readTask(args.task_id));
  if(name==='task_collect') return collectTask(args.task_id);
  if(name==='task_wait') return waitTask(args.task_id,args.timeout_ms===undefined?60000:args.timeout_ms);
  if(name==='task_cancel') return cancelTask(args.task_id);
  if(name==='task_observations') return observations.list(args.cwd);
  throw new Error(`Unknown tool: ${name}`);
}
function serve(entrypoint) {
  const rl=readline.createInterface({input:process.stdin});
  const cacheWatch=setInterval(()=>{if(!fs.existsSync(entrypoint)){rl.close();process.stdin.pause();}},500);
  cacheWatch.unref();rl.once('close',()=>clearInterval(cacheWatch));
  rl.on('line',async line=>{
    let request;try{request=JSON.parse(line);}catch{return;}
    if(request.id===undefined)return;
    let result;
    try {
      if(request.method==='initialize') result={protocolVersion:request.params?.protocolVersion,capabilities:{tools:{},resources:{}},serverInfo:{name:'yoru',version:'1.0.0'},instructions:'模型负责选择后台执行、分析依赖与验证结果；插件负责进程、日志和向所属对话投递通知。不要用后台任务绕过宿主审批。'};
      else if(request.method==='tools/list')result={tools:tools()};
      else if(request.method==='resources/list')result={resources:[require('./dashboard.cjs').RESOURCE,taskCard.RESOURCE]};
      else if(request.method==='resources/templates/list')result={resourceTemplates:[]};
      else if(request.method==='resources/read')result=request.params?.uri===taskCard.RESOURCE.uri?taskCard.readResource():require('./dashboard.cjs').readResource(request.params?.uri);
      else if(request.method==='tools/call'){
        try {
          const data=await call(request.params?.name,request.params?.arguments||{});
          result={content:[{type:'text',text:JSON.stringify(data,null,2)}],structuredContent:Array.isArray(data)?{items:data}:data};
        } catch(error){result={isError:true,content:[{type:'text',text:error.message}]};}
      } else if(request.method==='ping')result={};
      else throw new Error(`Method not found: ${request.method}`);
      process.stdout.write(JSON.stringify({jsonrpc:'2.0',id:request.id,result})+'\n');
    } catch(error){process.stdout.write(JSON.stringify({jsonrpc:'2.0',id:request.id,error:{code:-32000,message:error.message}})+'\n');}
  });
}
if(require.main===module){
  const entrypoint=path.resolve(process.argv[1]);
  process.chdir(os.homedir());
  if(process.argv[2]==='watch-task'){
    watchTask(process.argv[3]).catch(async error=>{
      const task=readTask(process.argv[3]);task.status='failed';task.error=error.message;task.finishedAt=new Date().toISOString();writeJson(taskPath(task.id),task);
      await notify(task);
    });
  } else if(process.argv[2]==='launch-shell'){
    const decode=value=>Buffer.from(value||'','base64').toString('utf8');
    console.log(JSON.stringify({task:startTask({command:decode(process.argv[3]),cwd:decode(process.argv[4]),label:decode(process.argv[5]),sessionId:decode(process.argv[6])})}));
  } else serve(entrypoint);
}
module.exports={startTask,listTasks,collectTask,waitTask,cancelTask,tools,call};
