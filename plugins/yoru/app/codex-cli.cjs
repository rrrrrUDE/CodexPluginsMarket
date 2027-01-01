'use strict';
const {spawn} = require('node:child_process');
const {existsSync} = require('node:fs');
const path = require('node:path');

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
module.exports = {spawnCodex};
