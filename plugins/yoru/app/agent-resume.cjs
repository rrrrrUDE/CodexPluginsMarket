'use strict';

const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {createHash}=require('node:crypto');
const {spawn}=require('node:child_process');
const activity=require('./activity.cjs');
const {readJson,writeJson}=require('./state.cjs');
const {queueMessage}=require('./codex-cli.cjs');
const ROOT=path.join(process.env.CODEX_HOME||path.join(os.homedir(),'.codex'),'auto-mode','agent-resume');
const hash=value=>createHash('sha256').update(value).digest('hex');
const valid=value=>typeof value==='string'&&value.length>0&&value.length<=200;
const TOOL={name:'agent_yield',title:'结束本轮并等待子智能体',description:'登记本会话真实子智能体的 ID，随后必须用 final 结束当前轮，不再调用等待工具。主回合结束且这些子智能体均产生停止事件后，向同一对话排入一次续跑消息。返回后先核实原生子智能体结果；不要创建新对话。',
  inputSchema:{type:'object',properties:{session_id:{type:'string'},turn_id:{type:'string'},agent_ids:{type:'array',minItems:1,maxItems:100,uniqueItems:true,items:{type:'string'}}},required:['session_id','turn_id','agent_ids'],additionalProperties:false},
  annotations:{readOnlyHint:false,destructiveHint:false,openWorldHint:false}};

function directory(sessionId,turnId) {
  if(!valid(sessionId)||!valid(turnId))throw new Error('需要有效的主会话和主回合 ID。');
  return path.join(ROOT,hash(sessionId),hash(turnId));
}
function status(sessionId,turnId) {
  if(!valid(sessionId)||!valid(turnId))return null;
  const dir=directory(sessionId,turnId);
  if(!readJson(path.join(dir,'request.json'),null))return null;
  const result=readJson(path.join(dir,'status.json'),null);
  if(result){
    const worker=readJson(path.join(dir,'worker.json'),null);
    if(result.status==='sending'&&Number.isInteger(worker?.pid)){
      try{process.kill(worker.pid,0);}catch(error){if(error.code==='ESRCH')return {status:'unknown',error:'通知进程已退出，无法确认投递结果。'};}
    }
    return result;
  }
  if(fs.existsSync(path.join(dir,'delivery.claim')))return {status:'unknown',error:'通知已被领取，无法确认投递结果。'};
  return {status:fs.existsSync(path.join(dir,'ready'))?'waiting_for_agents':'waiting_for_turn_end'};
}
function register(args) {
  if(!args||Object.keys(args).some(key=>!['session_id','turn_id','agent_ids'].includes(key))
      ||!Array.isArray(args.agent_ids)||args.agent_ids.length<1||args.agent_ids.length>100
      ||args.agent_ids.some(id=>!valid(id))||new Set(args.agent_ids).size!==args.agent_ids.length)throw new Error('需要明确且不重复的子智能体 ID。');
  const dir=directory(args.session_id,args.turn_id);
  const agents=activity.read(args.session_id,null,args.agent_ids).items;
  if(agents.length!==args.agent_ids.length)throw new Error('存在尚未观察到或不属于本会话的子智能体。先用 agent_card 核对。');
  if(agents.every(agent=>agent.state==='stopped'))return {registered:false,shouldEndTurn:false,message:'这些子智能体已产生停止事件，请直接读取原生结果并继续。'};
  const request={sessionId:args.session_id,turnId:args.turn_id,agentIds:[...args.agent_ids].sort()};
  fs.mkdirSync(path.dirname(dir),{recursive:true});
  try { fs.mkdirSync(dir);writeJson(path.join(dir,'request.json'),request); }
  catch(error) {
    if(error.code!=='EEXIST')throw error;
    const existing=readJson(path.join(dir,'request.json'),null);
    if(!existing||JSON.stringify(existing.agentIds)!==JSON.stringify(request.agentIds))throw new Error('本回合已有不同的等待登记。');
  }
  const current=status(args.session_id,args.turn_id);
  const shouldEndTurn=['waiting_for_turn_end','waiting_for_agents','sending'].includes(current.status);
  return {registered:true,shouldEndTurn,agentIds:request.agentIds,...current,message:shouldEndTurn?'现在用 final 结束当前轮；收到续跑消息后核实子智能体结果，再继续原目标。':'等待登记已处理，请核实通知状态。'};
}
function notifyIfReady(dir) {
  const request=readJson(path.join(dir,'request.json'),null);
  if(!request||!fs.existsSync(path.join(dir,'ready'))||readJson(path.join(dir,'status.json'),null))return;
  const agents=activity.read(request.sessionId,null,request.agentIds).items;
  if(agents.length!==request.agentIds.length||agents.some(agent=>agent.state!=='stopped'))return;
  try { fs.closeSync(fs.openSync(path.join(dir,'delivery.claim'),'wx',0o600)); }
  catch(error) { if(error.code==='EEXIST')return;throw error; }
  writeJson(path.join(dir,'status.json'),{status:'sending'});
  const child=spawn(process.execPath,[__filename,'deliver',request.sessionId,request.turnId],{cwd:os.homedir(),stdio:'ignore',detached:true,windowsHide:true});
  writeJson(path.join(dir,'worker.json'),{pid:child.pid || null});
  child.once('error',error=>writeJson(path.join(dir,'status.json'),{status:'failed',error:error.message}));
  child.unref();
}
function observe(input) {
  if(!valid(input.session_id)||!valid(input.turn_id))return;
  if(input.hook_event_name==='Stop'||input.hook_event_name==='Interrupt') {
    const dir=directory(input.session_id,input.turn_id);
    if(!fs.existsSync(path.join(dir,'request.json')))return;
    if(input.hook_event_name==='Interrupt') {
      if(!fs.existsSync(path.join(dir,'delivery.claim')))writeJson(path.join(dir,'status.json'),{status:'cancelled'});
    }
    else {fs.writeFileSync(path.join(dir,'ready'),'');notifyIfReady(dir);}
  } else if(input.hook_event_name==='SubagentStop') {
    const root=path.join(ROOT,hash(input.session_id));
    if(!fs.existsSync(root))return;
    for(const name of fs.readdirSync(root).filter(name=>/^[a-f0-9]{64}$/.test(name)))notifyIfReady(path.join(root,name));
  }
}
async function deliver(sessionId,turnId) {
  const dir=directory(sessionId,turnId);
  const request=readJson(path.join(dir,'request.json'),null);
  if(!request||status(sessionId,turnId)?.status==='cancelled')return;
  const message=`Yoru 已收到登记子智能体的停止事件：${JSON.stringify(request.agentIds)}。请通过原生子智能体工具核实状态并读取结果，然后继续本对话原任务。不要重复创建这些子智能体。`;
  const result=await queueMessage(request.sessionId,message);
  writeJson(path.join(dir,'status.json'),{...result,finishedAt:new Date().toISOString()});
}
if(require.main===module&&process.argv[2]==='deliver')deliver(process.argv[3],process.argv[4]).catch(error=>{
  writeJson(path.join(directory(process.argv[3],process.argv[4]),'status.json'),{status:'failed',error:error.message});
  process.exitCode=1;
});
module.exports={TOOL,register,status,observe};
