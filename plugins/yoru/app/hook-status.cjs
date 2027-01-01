'use strict';

const os=require('node:os');
const path=require('node:path');
const {spawn}=require('node:child_process');
const {readDesktop}=require('./desktop.cjs');
const {name:PLUGIN}=require('../.codex-plugin/plugin.json');
const {hooks}=require('../hooks/hooks.json');
const EVENTS=Object.keys(hooks);
const ORDER={ready:0,unknown:1,modified:2,untrusted:3,disabled:4};

// Match the memory plugin's status semantics, without depending on that plugin.
function hookState(hook) {
  if(hook.enabled===false)return 'disabled';
  if(['modified','untrusted'].includes(hook.trustStatus))return hook.trustStatus;
  return hook.enabled&&['trusted','managed'].includes(hook.trustStatus)?'ready':'unknown';
}
function summarize(group) {
  return EVENTS.map(event=>{
    if(!group||!Array.isArray(group.hooks)||group.errors?.length)return {event,state:'unknown'};
    const matches=group.hooks.filter(hook=>hook.source==='plugin'&&(hook.pluginId||'').split('@')[0]===PLUGIN
      &&hook.eventName===event[0].toLowerCase()+event.slice(1));
    const states=matches.map(hookState);
    return {event,state:states.length?states.reduce((a,b)=>ORDER[a]>=ORDER[b]?a:b):'missing'};
  });
}
async function checkHooks(cwd=os.homedir()) {
  if(typeof cwd!=='string'||!path.isAbsolute(cwd))throw new Error('钩子检测需要绝对工作目录。');
  try {
    const result=await readDesktop('hooks/list',{cwds:[cwd]});
    const group=result.data?.[0];
    return {hooks:summarize(group),error:group?.errors?.map(error=>error.message).join('\n')||null};
  }catch(error){return {hooks:summarize(null),error:error.message};}
}
function openSettings() {
  const command=process.platform==='win32'?'rundll32.exe':process.platform==='darwin'?'open':'xdg-open';
  const args=process.platform==='win32'?['url.dll,FileProtocolHandler','codex://settings']:['codex://settings'];
  return new Promise((resolve,reject)=>{
    const child=spawn(command,args,{stdio:'ignore',windowsHide:true,detached:true});
    child.once('error',reject);
    child.once('spawn',()=>{child.unref();resolve({opened:true});});
  });
}
module.exports={checkHooks,openSettings,summarize};
