'use strict';

const {spawn} = require('node:child_process');
const {existsSync} = require('node:fs');
const path = require('node:path');

function spawnCodex(args, options = {}) {
  const configured = process.env.CODEX_BIN || process.env.CODEX_APP_RUNTIME_CLI_PATH;
  if (configured) {
    if (!path.isAbsolute(configured) || !existsSync(configured) || /\.(?:cmd|bat|ps1)$/i.test(configured)) {
      throw new Error('Codex CLI path must name an existing absolute executable or JavaScript entry point.');
    }
    return /\.c?js$/i.test(configured) ? spawn(process.execPath,[configured,...args],{windowsHide:true,...options})
      : spawn(configured,args,{windowsHide:true,...options});
  }
  if (process.platform !== 'win32') return spawn('codex',args,{...options});
  for (const directory of (process.env.PATH || '').split(path.delimiter)) {
    const executable = path.join(directory,'codex.exe');
    if (existsSync(executable)) return spawn(executable,args,{windowsHide:true,...options});
    const script = path.join(directory,'node_modules','@openai','codex','bin','codex.js');
    if (existsSync(script)) return spawn(process.execPath,[script,...args],{windowsHide:true,...options});
  }
  throw new Error('Codex CLI was not found. Install Codex or set CODEX_BIN to its absolute executable path.');
}

module.exports = {spawnCodex};
