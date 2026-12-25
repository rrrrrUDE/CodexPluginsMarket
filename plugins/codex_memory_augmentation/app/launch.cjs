'use strict';
const {spawn, spawnSync} = require('node:child_process');
const {existsSync, lstatSync} = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const readline = require('node:readline');

const event = process.argv.at(-1);
const isHook = event === 'UserPromptSubmit';
// Keep the host's launch path before changing cwd or resolving any junction.
const launcherPath = require.main === module ? path.resolve(process.argv[1]) : __filename;
const pluginEntry = lstatSync(launcherPath, {throwIfNoEntry: false})?.isSymbolicLink()
  ? __filename : launcherPath;
const pluginRoot = path.resolve(path.dirname(pluginEntry), '..');
const message = '未检测到可用的 Python 3.10 或更高版本，已取消本次记忆操作。请从 https://www.python.org/downloads/ 安装 Python，加入 PATH 后重新打开 Codex。';

function findPython() {
  const candidates = process.platform === 'win32'
    ? [['py', '-3'], ['python'], ['python3']] : [['python3'], ['python']];
  for (const [command, ...args] of candidates) {
    const probe = spawnSync(command, [...args, '-I', '-B', '-X', 'utf8', '-c',
      'import sys, sqlite3; print(sys.executable); sys.exit(sys.version_info < (3, 10))'],
      {stdio: ['ignore', 'pipe', 'ignore'], encoding: 'utf8', windowsHide: true, timeout: 1200});
    const executable = probe.stdout?.trim();
    if (probe.status === 0 && executable && path.isAbsolute(executable)) return executable;
  }
}

// Keep the installation prompt reachable even if the Python server cannot start.
function unavailable() {
  if (isHook) {
    console.log(JSON.stringify({systemMessage: message}));
    return;
  }
  const uri = 'ui://codex-memory/install.html';
  const resource = {uri, name:'安装 Python', mimeType:'text/html;profile=mcp-app'};
  const text = `<!doctype html><html lang="zh-CN"><meta charset="utf-8">
<style>:root{color-scheme:light dark}body{font:15px/1.7 system-ui;margin:32px;overflow-wrap:anywhere}</style>
<h2>需要安装 Python</h2><p role="alert">${message}</p>
<script>
if (window.parent !== window) {
  const post = message => window.parent.postMessage({jsonrpc:'2.0', ...message}, '*');
  window.addEventListener('message', event => {
    const message = event.data;
    if (event.source !== window.parent || message?.jsonrpc !== '2.0') return;
    if (message.method === 'ping' || message.method === 'ui/resource-teardown') {
      if (message.id !== undefined) post({id:message.id, result:{}});
    } else if (message.id === 1 && message.result) {
      post({method:'ui/notifications/initialized'});
    }
  });
  post({id:1, method:'ui/initialize', params:{
    protocolVersion:'2026-01-26',
    appInfo:{name:'记忆', version:'1.0.0'},
    appCapabilities:{availableDisplayModes:['inline','fullscreen']},
  }});
}
</script></html>`;
  const tool = {
    name:'open_memory_manager', title:'记忆', description:message,
    inputSchema:{type:'object', properties:{}},
    _meta:{ui:{resourceUri:uri, visibility:['app']}, 'openai/ui':{entrypoints:[{type:'global'}]}}
  };
  const responses = {
    ping:{}, 'tools/list':{tools:[tool]}, 'resources/list':{resources:[resource]},
    'resources/templates/list':{resourceTemplates:[]}
  };
  readline.createInterface({input:process.stdin}).on('line', line => {
    let request;
    try { request = JSON.parse(line); } catch { return; }
    const {method, params, id} = request;
    if (id === undefined) return;
    let result = responses[method];
    if (method === 'initialize') {
      result = {protocolVersion:params.protocolVersion, capabilities:{tools:{},resources:{}},
                serverInfo:{name:'codex_memory',version:'1.0.0'}};
    } else if (method === 'resources/read' && params.uri === uri) {
      result = {contents:[{...resource,text}]};
    } else if (method === 'tools/call') {
      result = {isError:params.name !== tool.name, content:[{type:'text',text:message}]};
    }
    const reply = result ? {result} : {error:{code:-32601, message}};
    console.log(JSON.stringify({jsonrpc:'2.0',id,...reply}));
  });
}

// Windows blocks renaming the plugin cache while any process uses it as its cwd.
// Both Python entry points are absolute paths.
if (process.platform === 'win32') process.chdir(os.homedir());

const python = findPython();
if (!python) {
  unavailable();
} else {
  const script = isHook
    ? [path.join(pluginRoot, 'hooks', 'memory_hook.py'), '--event', event]
    : [path.join(pluginRoot, 'app', 'server.py')];
  const child = spawn(python, ['-B', '-X', 'utf8', ...script],
                      {stdio: ['pipe', 'inherit', 'inherit'], windowsHide: true});
  let shutdownDeadline;

  function shutdown() {
    clearInterval(cacheCheck);
    process.stdin.unpipe(child.stdin);
    process.stdin.pause();
    child.stdin.end();
    shutdownDeadline ??= setTimeout(() => child.kill('SIGKILL'), 8000);
  }

  // If removal happens before the host closes MCP stdio, release the worker as
  // soon as Codex detaches the cache. Polling leaves no open directory handle.
  const cacheCheck = isHook ? undefined : setInterval(() => {
    if (!existsSync(launcherPath)) shutdown();
  }, 500);
  cacheCheck?.unref();

  // Only the launcher holds the writer end. If the host closes stdin or kills
  // the launcher, Python sees EOF even when the host still has its pipe open.
  child.stdin.on('error', error => {
    if (error.code !== 'EPIPE' && error.code !== 'ERR_STREAM_DESTROYED' && error.code !== 'ECONNRESET') {
      shutdown();
    }
  });
  process.stdin.on('error', shutdown);
  process.once('SIGTERM', shutdown);
  process.once('SIGINT', shutdown);
  child.once('error', () => {
    clearInterval(cacheCheck);
    process.stdin.unpipe(child.stdin);
    if (!shutdownDeadline) unavailable();
  });
  child.once('exit', (code, signal) => {
    clearInterval(cacheCheck);
    clearTimeout(shutdownDeadline);
    process.stdin.unpipe(child.stdin);
    process.stdin.pause();
    process.stdin.removeListener('error', shutdown);
    process.removeListener('SIGTERM', shutdown);
    process.removeListener('SIGINT', shutdown);
    process.exitCode = code ?? (shutdownDeadline && signal === 'SIGKILL' ? 0 : 1);
  });
  process.stdin.pipe(child.stdin);
}
