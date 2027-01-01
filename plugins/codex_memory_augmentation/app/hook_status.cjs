'use strict';

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const readline = require('node:readline');
const {spawn} = require('node:child_process');
const {version: VERSION} = require('../.codex-plugin/plugin.json');

const EVENT = 'userPromptSubmit';
const SETTINGS_URL = 'codex://settings';

function codex_executable() {
  const runtime = process.env.CODEX_APP_RUNTIME_CLI_PATH;
  if (runtime && path.isAbsolute(runtime) && fs.statSync(runtime, {throwIfNoEntry: false})?.isFile()) return runtime;
  for (const directory of (process.env.PATH || '').split(path.delimiter).filter(Boolean)) {
    const file = path.join(directory, process.platform === 'win32' ? 'codex.exe' : 'codex');
    if (fs.statSync(file, {throwIfNoEntry: false})?.isFile()) return file;
  }
  return null;
}

function request_hooks(executable, signal) {
  return new Promise(resolve => {
    if (signal?.aborted) { resolve([]); return; }
    const child = spawn(executable, ['app-server', '--listen', 'stdio://'], {
      cwd: os.homedir(), stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true,
    });
    const input = readline.createInterface({input: child.stdout, crlfDelay: Infinity});
    let result = [];
    let finished = false;
    const timer = setTimeout(stop, 7000);
    function stop() {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      signal?.removeEventListener('abort', stop);
      input.close();
      child.stdin.end();
      child.kill();
      resolve(result);
    }
    function send(method, params, id) {
      child.stdin.write(JSON.stringify({jsonrpc: '2.0', method, params, ...(id === undefined ? {} : {id})}) + '\n');
    }
    signal?.addEventListener('abort', stop, {once: true});
    child.once('error', stop);
    child.once('close', stop);
    child.stdin.on('error', stop);
    input.on('error', stop);
    input.on('line', line => {
      try {
        const message = JSON.parse(line);
        if (message.id === 1) {
          if (message.error) { stop(); return; }
          send('initialized', {});
          send('hooks/list', {cwds: [os.homedir()]}, 2);
        } else if (message.id === 2) {
          result = message.result?.data || [];
          stop();
        }
      } catch { stop(); }
    });
    send('initialize', {clientInfo: {name: 'memory_status', title: 'Memory', version: VERSION},
      capabilities: {experimentalApi: true}}, 1);
  });
}

function hook_state(hook) {
  if (hook.enabled === false) return 'disabled';
  if (['modified', 'untrusted'].includes(hook.trustStatus)) return hook.trustStatus;
  return hook.enabled && hook.trustStatus === 'trusted' ? 'ready' : 'unknown';
}

async function check_hooks(signal) {
  const unknown = {[EVENT]: 'unknown'};
  const executable = codex_executable();
  if (!executable) return unknown;
  try {
    const groups = await request_hooks(executable, signal);
    if (!Array.isArray(groups) || !Array.isArray(groups[0]?.hooks)) return unknown;
    const group = groups[0];
    const states = {[EVENT]: group.errors?.length ? 'unknown' : 'missing'};
    for (const hook of group.hooks) {
      if (hook.eventName === EVENT && hook.source === 'plugin'
          && (hook.pluginId || '').split('@')[0] === 'codex_memory_augmentation') states[EVENT] = hook_state(hook);
    }
    return states;
  } catch { return unknown; }
}

function open_settings() {
  const command = process.platform === 'win32' ? 'rundll32.exe' : process.platform === 'darwin' ? 'open' : 'xdg-open';
  const args = process.platform === 'win32' ? ['url.dll,FileProtocolHandler', SETTINGS_URL] : [SETTINGS_URL];
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {stdio: 'ignore', windowsHide: true, detached: true});
    child.once('error', reject);
    child.once('spawn', () => { child.unref(); resolve({opened: true}); });
  });
}

module.exports = {codex_executable, request_hooks, hook_state, check_hooks, open_settings};
