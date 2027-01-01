'use strict';

const fs = require('node:fs');
const path = require('node:path');
const {readDesktop} = require('./desktop.cjs');
const hookStatus = require('./hook-status.cjs');
const URI = 'ui://yoru/dashboard.html';
const RESOURCE = {uri:URI, name:'Yoru · 夜航', mimeType:'text/html;profile=mcp-app',
  _meta:{ui:{csp:{}}, 'openai/ui':{preferredDisplayMode:'fullscreen', availableDisplayModes:['inline','fullscreen']}}};
const string = {type:'string'};
function descriptor(name, title, properties = {}, required = []) {
  return {name, title, description:title, inputSchema:{type:'object', properties, required, additionalProperties:false},
    annotations:{readOnlyHint:!['yoru_task','open_yoru_hook_settings'].includes(name), destructiveHint:name === 'yoru_task', openWorldHint:false},
    _meta:{ui:{visibility:['app']}}};
}
const TOOLS = [
  {...descriptor('open_yoru', 'Yoru · 夜航'),
    icons:[{src:'data:image/svg+xml;base64,' + fs.readFileSync(path.join(__dirname,'../assets/sidebar.svg')).toString('base64'), mimeType:'image/svg+xml', sizes:['64x64']}],
    _meta:{ui:{resourceUri:URI, visibility:['app']}, 'openai/ui':{entrypoints:[{type:'global'}]}}},
  descriptor('yoru_overview', '读取任务与耗时', {session_id:string}),
  descriptor('yoru_threads', '读取本机对话', {cursor:string, archived:{type:'boolean'}}),
  descriptor('yoru_task', '查看日志或取消任务', {task_id:string, session_id:string, action:{type:'string',enum:['logs','cancel']}}, ['task_id','session_id','action']),
  descriptor('get_yoru_hook_status', '检测 Yoru 钩子', {cwd:string}),
  descriptor('open_yoru_hook_settings', '打开 Codex 钩子设置'),
];

function validate(name, args) {
  const schema = TOOLS.find(item => item.name === name)?.inputSchema;
  if (!schema || !args || typeof args !== 'object' || Array.isArray(args)
      || schema.required.some(key => !Object.hasOwn(args,key))) throw new Error('参数缺失。');
  for (const [key,value] of Object.entries(args)) {
    const spec = schema.properties[key];
    if (!spec || typeof value !== spec.type || (spec.enum && !spec.enum.includes(value))
        || (typeof value === 'string' && value.length > 4096)) throw new Error('参数格式无效：' + key);
  }
}

async function call(name, args, manager) {
  validate(name,args);
  if (name === 'open_yoru') return {ready:true};
  if (name === 'get_yoru_hook_status') return hookStatus.checkHooks(args.cwd);
  if (name === 'open_yoru_hook_settings') return hookStatus.openSettings();
  if (name === 'yoru_overview') return {
    tasks:manager.listTasks(args.session_id), observations:await manager.call('task_observations',{}),
  };
  if (name === 'yoru_threads') {
    const [threads, projects] = await Promise.all([
      readDesktop('thread/list',{limit:50, cursor:args.cursor || null, archived:args.archived || false, sortKey:'updated_at'}),
      readDesktop('project/list',{limit:100}),
    ]);
    const allProjects = [...projects.data];
    let cursor = projects.nextCursor;
    const seen = new Set();
    while (cursor) {
      if (seen.has(cursor)) throw new Error('项目分页游标重复。');
      seen.add(cursor);
      const page = await readDesktop('project/list',{limit:100,cursor});
      allProjects.push(...page.data); cursor = page.nextCursor;
    }
    const tasks = manager.listTasks();
    return {items:threads.data.map(thread => ({id:thread.id, name:thread.name || '未命名对话', cwd:thread.cwd,
      project:allProjects.find(project => project.id === thread.projectId)?.name || thread.cwd || '未关联项目',
      backgroundTasks:tasks.filter(task => task.sessionId === thread.id && ['queued','running','cancelling'].includes(task.status)).length,
    })), nextCursor:threads.nextCursor || null, scope:'local', liveStatusAvailable:false};
  }
  const task = manager.listTasks().find(item => item.id === args.task_id);
  if (!task || (task.sessionId || '') !== args.session_id) throw new Error('任务不存在或不属于所选对话，请刷新。');
  return args.action === 'cancel' ? manager.cancelTask(task.id) : manager.waitTask(task.id,0);
}

function readResource(uri) {
  if (uri !== URI) throw new Error('Unknown resource.');
  const icon = fs.readFileSync(path.join(__dirname,'../assets/sidebar.svg'),'utf8').replace('#73767B','currentColor');
  return {contents:[{...RESOURCE, text:fs.readFileSync(path.join(__dirname,'index.html'),'utf8').replace('__YORU_ICON__',()=>icon)}]};
}
module.exports = {TOOLS, RESOURCE, call, readResource};
