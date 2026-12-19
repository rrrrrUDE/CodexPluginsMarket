'use strict';
const {spawn, spawnSync} = require('node:child_process');
const path = require('node:path');
const readline = require('node:readline');

const event = process.argv.at(-1);
const isHook = ['SessionStart', 'UserPromptSubmit'].includes(event);
const message = '未检测到可用的 Python 3.10 或更高版本，已取消本次记忆操作。请从 https://www.python.org/downloads/ 安装 Python，加入 PATH 后重新打开 Codex。';

function findPython() {
  const candidates = process.platform === 'win32'
    ? [['py', '-3'], ['python'], ['python3']] : [['python3'], ['python']];
  for (const [command, ...args] of candidates) {
    const probe = spawnSync(command, [...args, '-I', '-B', '-c',
      'import sys, sqlite3; sys.exit(sys.version_info < (3, 10))'],
      {stdio: 'ignore', windowsHide: true, timeout: 1200});
    if (probe.status === 0) return {command, args};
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
  const text = '<!doctype html><html lang="zh-CN"><meta charset="utf-8">' +
    '<style>:root{color-scheme:light dark}body{font:15px/1.7 system-ui;margin:32px;overflow-wrap:anywhere}</style>' +
    '<h2>需要安装 Python</h2><p role="alert">' + message + '</p></html>';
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

const python = findPython();
if (!python) {
  unavailable();
} else {
  const script = isHook
    ? [path.resolve(__dirname, '../hooks/memory_hook.py'), '--event', event]
    : [path.join(__dirname, 'server.py')];
  const child = spawn(python.command, [...python.args, '-B', '-X', 'utf8', ...script],
                      {stdio:'inherit', windowsHide:true});
  child.on('error', unavailable);
  child.on('exit', code => { process.exitCode = code ?? 1; });
  process.on('SIGTERM', () => child.kill());
}
