'use strict';

const os = require('node:os');
const readline = require('node:readline');
const {spawnCodex} = require('./codex-cli.cjs');

// A separate app-server reads local metadata; its loaded status is not the desktop's live status.
function readDesktop(method, params, timeoutMs = 10000) {
  return new Promise((resolve, reject) => {
    const child = spawnCodex(['app-server', '--listen', 'stdio://'], {
      cwd: os.homedir(), stdio: ['pipe', 'pipe', 'ignore'],
    });
    const input = readline.createInterface({input: child.stdout, crlfDelay: Infinity});
    let finished = false;
    const timer = setTimeout(() => finish(new Error('读取 Codex 本机服务超时，请重试。')), timeoutMs);
    function finish(error, result) {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      input.close();
      child.stdin.end();
      child.kill();
      if (error) reject(error); else resolve(result);
    }
    function send(id, name, args) {
      child.stdin.write(JSON.stringify({jsonrpc:'2.0', ...(id === null ? {} : {id}), method:name, params:args}) + '\n');
    }
    child.once('error', error => finish(error));
    child.once('close', () => finish(new Error('Codex 本机服务已退出。')));
    child.stdin.on('error', error => finish(error));
    input.on('error', error => finish(error));
    input.on('line', line => {
      let message;
      try { message = JSON.parse(line); } catch { return; }
      if (![1, 2].includes(message.id)) return;
      if (message.error) { finish(new Error(message.error.message || '无法读取 Codex 本机服务数据。')); return; }
      if (message.id === 1) {
        send(null, 'initialized', {});
        send(2, method, params);
      } else finish(null, message.result);
    });
    send(1, 'initialize', {clientInfo:{name:'yoru_sidebar', version:'1.0.0'}, capabilities:{experimentalApi:true}});
  });
}

module.exports = {readDesktop};
