'use strict';
const {spawn} = require('node:child_process');
const {existsSync} = require('node:fs');
const path = require('node:path');
const os = require('node:os');

function spawnCodex(args, options = {}) {
  const settings = {windowsHide:true,stdio:'ignore',...options};
  const configured = process.env.CODEX_BIN || process.env.CODEX_APP_RUNTIME_CLI_PATH;
  if (configured) {
    if (!path.isAbsolute(configured) || !existsSync(configured) || /\.(cmd|bat|ps1)$/i.test(configured)) {
      throw new Error('CODEX_BIN must name an existing absolute executable or JavaScript entry point.');
    }
    return /\.[cm]?js$/i.test(configured)
      ? spawn(process.execPath,[configured,...args],settings) : spawn(configured,args,settings);
  }
  if (process.platform !== 'win32') return spawn('codex',args,settings);
  for (const directory of (process.env.PATH || '').split(path.delimiter).filter(Boolean)) {
    const executable = path.join(directory,'codex.exe');
    if (existsSync(executable)) return spawn(executable,args,settings);
    const script = path.join(directory,'node_modules','@openai','codex','bin','codex.js');
    if (existsSync(script)) return spawn(process.execPath,[script,...args],settings);
  }
  throw new Error('Codex CLI not found. Set CODEX_BIN to an absolute executable path.');
}
function queueMessage(sessionId,message) {
  return new Promise(resolve=>{
    let child;
    try { child=spawnCodex(['queue','--thread',sessionId,'--message',message,'--resume'],{cwd:os.homedir()}); }
    catch (error) { resolve({status:'failed',error:error.message});return; }
    let settled=false;
    const finish=result=>{if(settled)return;settled=true;clearTimeout(timer);resolve(result);};
    const timer=setTimeout(()=>{finish({status:'unknown',error:'Codex queue timed out; delivery may have occurred. No automatic retry.'});child.kill();},15000);
    child.once('error',error=>finish({status:'failed',error:error.message}));
    child.once('exit',code=>finish(code===0?{status:'sent'}:{status:'failed',error:`Codex queue exited with code ${code}`}));
  });
}
module.exports = {spawnCodex,queueMessage};
