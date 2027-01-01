'use strict';

const os = require('node:os');
const readline = require('node:readline');
const {version: VERSION} = require('../.codex-plugin/plugin.json');

const isHook = process.argv.at(-1) === 'UserPromptSubmit';
const message = '记忆插件需要 Node.js 24 或更高版本及内置 SQLite。请使用 Codex 提供的兼容 Node.js，或从 https://nodejs.org/ 安装后加入 PATH，再重新打开 Codex。';

function unavailable() {
  if (isHook) {
    console.log(JSON.stringify({systemMessage: message}));
    return;
  }
  const uri = 'ui://codex-memory/install.html';
  const resource = {uri, name: '安装 Node.js', mimeType: 'text/html;profile=mcp-app'};
  const text = `<!doctype html><html lang="zh-CN"><meta charset="utf-8">
<style>:root{color-scheme:light dark}body{font:15px/1.7 system-ui;margin:32px;overflow-wrap:anywhere}</style>
<h2>需要兼容的 Node.js</h2><p role="alert">${message}</p>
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
    appInfo:{name:'记忆', version:'${VERSION}'},
    appCapabilities:{availableDisplayModes:['inline','fullscreen']},
  }});
}
</script></html>`;
  const tool = {
    name: 'open_memory_manager', title: '记忆', description: message,
    inputSchema: {type: 'object', properties: {}},
    _meta: {ui: {resourceUri: uri, visibility: ['app']}, 'openai/ui': {entrypoints: [{type: 'global'}]}},
  };
  const responses = {
    ping: {}, 'tools/list': {tools: [tool]}, 'resources/list': {resources: [resource]},
    'resources/templates/list': {resourceTemplates: []},
  };
  readline.createInterface({input: process.stdin, crlfDelay: Infinity}).on('line', line => {
    let request;
    try { request = JSON.parse(line); } catch { return; }
    const {method, id} = request;
    const params = request.params || {};
    if (id === undefined) return;
    let result = responses[method];
    if (method === 'initialize') {
      result = {protocolVersion: params.protocolVersion, capabilities: {tools: {}, resources: {}},
        serverInfo: {name: 'codex_memory', version: VERSION}};
    } else if (method === 'resources/read' && params.uri === uri) {
      result = {contents: [{...resource, text}]};
    } else if (method === 'tools/call') {
      result = {isError: params.name !== tool.name, content: [{type: 'text', text: message}]};
    }
    const reply = result ? {result} : {error: {code: -32601, message}};
    console.log(JSON.stringify({jsonrpc: '2.0', id, ...reply}));
  });
}

function start() {
  // Keep Windows from locking the plugin cache during uninstall.
  if (process.platform === 'win32') process.chdir(os.homedir());
  let compatible = Number(process.versions.node.split('.')[0]) >= 24;
  try { compatible = compatible && typeof require('node:sqlite').DatabaseSync === 'function'; }
  catch { compatible = false; }
  if (!compatible) { unavailable(); return; }
  if (isHook) {
    return require('../skills/memory/scripts/memory.cjs').main(['hook', '--event', 'UserPromptSubmit']);
  }
  return require('./client.cjs').bridge().catch(error => {
    console.error(error.message);
    process.exitCode = 1;
  });
}

if (require.main === module || isHook) start();
module.exports = {start};
