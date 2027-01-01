'use strict';

const fs = require('node:fs');
const path = require('node:path');
const {randomUUID} = require('node:crypto');
const memory = require('../skills/memory/scripts/memory.cjs');
const hook_status = require('./hook_status.cjs');
const {version: VERSION} = require('../.codex-plugin/plugin.json');

const ROOT = path.resolve(__dirname, '..');
const URI = 'ui://codex-memory/manage.html';
const MIME = 'text/html;profile=mcp-app';
const OPEN = 'open_memory_manager';
const LIST = 'list_global_memories';
const SAVE = 'save_global_memory';
const SAVE_IMPORTANT = 'request_important_memory_edit';
const DELETE = 'delete_global_memory';
const GET_DOCUMENTS = 'get_memory_documents';
const SAVE_DOCUMENTS = 'save_memory_documents';
const READ = 'read_memory_section';
const HOOK_STATUS = 'get_memory_hook_status';
const HOOK_SETTINGS = 'open_memory_hook_settings';
const PAGE_SIZE = 30;

function object_schema(properties = {}, required = []) {
  return {type: 'object', properties, required, additionalProperties: false};
}

function tool(name, title, schema, readOnly, {destructive = false, metadata, output, modelVisible = false} = {}) {
  const descriptions = {
    [HOOK_STATUS]: '检查实时对话的记忆钩子是否已启用并受信任。',
    [HOOK_SETTINGS]: '打开 ChatGPT Desktop设置，供用户审核记忆钩子。',
    [GET_DOCUMENTS]: '从桌面记忆管理页加载两份 Markdown 记忆。',
    [SAVE_DOCUMENTS]: '从桌面记忆管理页按版本保存两份 Markdown 记忆。',
    [READ]: '按需读取重要或普通记忆。offset 从零开始，接续时使用上次的 next_offset。query 可选，用于查找关键词。',
    [OPEN]: '打开全局侧栏中的记忆管理页面。',
    [LIST]: '按关键词、分类、置顶或重要状态分页查询全局记忆。',
    [SAVE]: '保存新的普通记忆，或按当前 revision 更新已有普通记忆。重名与版本冲突会被拒绝。',
    [SAVE_IMPORTANT]: '仅在用户明确要求时申请修改重要记忆。传入 read_memory_section 返回的 version 和修改后的完整 Markdown，由用户核对并确认。',
    [DELETE]: '按准确 ID 和 revision 删除一条普通记忆。',
  };
  return {name, title, description: descriptions[name], inputSchema: schema,
    ...(output ? {outputSchema: output} : {}),
    annotations: {readOnlyHint: readOnly, destructiveHint: destructive, openWorldHint: false},
    _meta: metadata || {ui: {visibility: modelVisible ? ['model', 'app'] : ['app']}}};
}

const ICON = 'data:image/svg+xml;base64,' + fs.readFileSync(path.join(ROOT, 'assets/sidebar.svg')).toString('base64');
const TEXT = {type: 'string'};
const MEMORY_FIELDS = {
  id: TEXT, key: TEXT, title: TEXT, content: TEXT, scope: {type: 'string', const: 'global'},
  category: {type: 'string', enum: memory.CATEGORIES}, tags: {type: 'array', items: TEXT},
  pinned: {type: 'boolean'}, must_respond: {type: 'boolean'}, created_at: TEXT, updated_at: TEXT,
  revision: {type: 'integer'},
};
const MEMORY_OUTPUT = {type: 'object', properties: MEMORY_FIELDS, required: Object.keys(MEMORY_FIELDS), additionalProperties: true};
const MEMORY_ID = {type: 'string', maxLength: 64};
const REVISION = {type: 'integer', minimum: 1};
const TOOLS = [
  {...tool(OPEN, '记忆', object_schema(), true, {metadata: {
    ui: {resourceUri: URI, visibility: ['app']}, 'openai/ui': {entrypoints: [{type: 'global'}]},
  }}), icons: [{src: ICON, mimeType: 'image/svg+xml', sizes: ['20x20']}]},
  tool(HOOK_STATUS, '检查记忆钩子', object_schema(), true),
  tool(HOOK_SETTINGS, '打开 ChatGPT Desktop设置', object_schema(), false),
  tool(GET_DOCUMENTS, '加载记忆', object_schema(), true),
  tool(SAVE_DOCUMENTS, '保存记忆', object_schema({
    important: TEXT, normal: TEXT, carry: {type: 'integer', minimum: 0}, version: TEXT,
  }, ['important', 'normal', 'carry', 'version']), false, {destructive: true}),
  tool(READ, '按需读取记忆', object_schema({
    section: {type: 'string', enum: Object.keys(memory.SECTIONS)}, offset: {type: 'integer', minimum: 0},
    limit: {type: 'integer', minimum: 1, maximum: 32000}, query: TEXT, version: TEXT,
  }, ['section']), true, {modelVisible: true}),
  tool(SAVE_IMPORTANT, '确认修改重要记忆', object_schema({important: TEXT, version: TEXT}, ['important', 'version']),
    false, {destructive: true, modelVisible: true}),
  tool(LIST, '查询全局记忆', object_schema({
    query: {type: 'string', maxLength: 200}, category: {type: 'string', enum: memory.CATEGORIES},
    pinned: {type: 'boolean'}, must_respond: {type: 'boolean', description: '仅查询重要的记忆。'},
    offset: {type: 'integer', minimum: 0, maximum: 5000},
  }), true, {modelVisible: true, output: {type: 'object', properties: {
    memories: {type: 'array', items: MEMORY_OUTPUT}, hasMore: {type: 'boolean'},
  }, required: ['memories', 'hasMore'], additionalProperties: false}}),
  tool(SAVE, '保存普通记忆', object_schema({
    id: MEMORY_ID, revision: REVISION, key: {type: 'string', maxLength: 160},
    title: {type: 'string', maxLength: 200}, content: TEXT,
    category: {type: 'string', enum: memory.CATEGORIES},
    tags: {type: 'array', maxItems: 12, items: {type: 'string', maxLength: 60}},
    pinned: {type: 'boolean'}, must_respond: {type: 'boolean', enum: [false], description: '兼容旧版调用。普通记忆使用 false。'},
  }, ['title', 'content', 'category', 'tags', 'pinned']), false, {destructive: true, modelVisible: true,
    output: {type: 'object', properties: {action: TEXT, memory: MEMORY_OUTPUT}, required: ['action', 'memory'], additionalProperties: false}}),
  tool(DELETE, '删除普通记忆', object_schema({id: MEMORY_ID, revision: REVISION}, ['id', 'revision']), false,
    {destructive: true, modelVisible: true, output: {type: 'object', properties: {
      action: TEXT, id: TEXT, title: TEXT, scope: {type: 'string', const: 'global'},
    }, required: ['action', 'id', 'title', 'scope'], additionalProperties: false}}),
];
const RESOURCE = {uri: URI, name: '记忆', mimeType: MIME,
  _meta: {ui: {csp: {}}, 'openai/ui': {preferredDisplayMode: 'fullscreen', availableDisplayModes: ['inline', 'fullscreen']}}};

function validate_arguments(schema, args) {
  if (!args || typeof args !== 'object' || Array.isArray(args)
      || Object.keys(args).some(key => !Object.hasOwn(schema.properties, key))
      || schema.required.some(key => !Object.hasOwn(args, key))) {
    throw new Error('参数缺失或包含不支持的字段。');
  }
  for (const [key, value] of Object.entries(args)) {
    const spec = schema.properties[key];
    const validType = spec.type === 'integer' ? memory.isInteger(value)
      : spec.type === 'array' ? Array.isArray(value) : typeof value === spec.type;
    if (!validType || (spec.enum && !spec.enum.includes(value))) throw new Error(`字段格式有误：${key}`);
    if (typeof value === 'string' && spec.maxLength !== undefined && memory.textLength(value) > spec.maxLength) {
      throw new Error(`字段超出长度限制：${key}`);
    }
    if (spec.type === 'integer' && ((spec.minimum !== undefined && value < spec.minimum)
        || (spec.maximum !== undefined && value > spec.maximum))) throw new Error(`数值超出范围：${key}`);
    if (Array.isArray(value) && (value.length > spec.maxItems
        || value.some(item => typeof item !== 'string' || memory.textLength(item) > spec.items.maxLength))) {
      throw new Error(`列表内容无效：${key}`);
    }
  }
}

async function request_important_edit(args, confirm) {
  const file = memory.store_path();
  const current = memory.load_documents(file);
  if (args.version !== current.version) throw new Error('记忆已更新。请重新读取重要记忆后再申请修改。');
  if (args.important === current.important) return {action: 'unchanged'};
  memory.reject_secrets(args.important);
  if (args.important.includes('\0')) throw new Error('记忆中不能包含空字符。');
  if (!confirm) throw new Error('当前客户端无法显示确认表单。请在桌面记忆管理页手动编辑。');
  const message = '确认将重要记忆替换为以下内容？\n\n当前内容\n' + memory.stringify(current.important)
    + '\n\n拟保存内容\n' + memory.stringify(args.important);
  if (!await confirm(message)) return {action: 'cancelled'};
  const saved = memory.save_documents(file, args.important, current.normal, current.carry, current.version);
  return {action: 'updated', version: saved.version};
}

async function call_tool(name, args, confirm, signal) {
  const descriptor = TOOLS.find(item => item.name === name);
  if (!descriptor) throw new Error('未知工具。');
  validate_arguments(descriptor.inputSchema, args);
  switch (name) {
    case OPEN: return {ready: true};
    case HOOK_STATUS: return hook_status.check_hooks(signal);
    case HOOK_SETTINGS: return hook_status.open_settings();
    case GET_DOCUMENTS: return memory.load_documents(memory.store_path());
    case SAVE_DOCUMENTS: return memory.save_documents(memory.store_path(), args.important, args.normal, args.carry, args.version);
    case READ: return memory.read_section(memory.store_path(), args.section, args.offset, args.limit, args.query, args.version);
    case SAVE_IMPORTANT: return request_important_edit(args, confirm);
    case LIST: return memory.database(memory.store_path(), false, connection => {
      const rows = memory.fetch(connection, {pinned: args.pinned, query: args.query ? memory.strip(args.query) || null : null,
        limit: PAGE_SIZE + 1, categories: args.category ? [args.category] : [], offset: args.offset,
        must_respond: args.must_respond});
      return {memories: rows.slice(0, PAGE_SIZE), hasMore: rows.length > PAGE_SIZE};
    });
    case DELETE: return memory.run({command: 'forget', id: args.id, expected_revision: args.revision});
    case SAVE: {
      const common = {title: args.title, content: args.content, category: args.category, tags: args.tags, must_respond: args.must_respond};
      if (Object.hasOwn(args, 'id')) {
        if (!Object.hasOwn(args, 'revision')) throw new Error('请重新加载该记忆以取得当前版本。');
        return memory.run({...common, command: 'update', id: args.id, expected_revision: args.revision,
          clear_tags: false, pin: args.pinned, unpin: !args.pinned});
      }
      if (Object.hasOwn(args, 'revision')) throw new Error('新建记忆时无需版本号。');
      return memory.run({...common, command: 'remember', key: args.key || memory.sliceText(memory.strip(args.title), 0, 160), pin: args.pinned});
    }
  }
}

async function dispatch(method, params, confirm, signal) {
  switch (method) {
    case 'initialize': {
      const versions = ['2024-11-05', '2025-03-26', '2025-06-18', '2025-11-25'];
      return {protocolVersion: versions.includes(params.protocolVersion) ? params.protocolVersion : versions.at(-1),
        capabilities: {tools: {}, resources: {}}, serverInfo: {name: 'codex_memory', version: VERSION}};
    }
    case 'ping': return {};
    case 'tools/list': return {tools: TOOLS};
    case 'resources/list': return {resources: [RESOURCE]};
    case 'resources/templates/list': return {resourceTemplates: []};
    case 'resources/read': {
      if (params.uri !== URI) break;
      const marked = fs.readFileSync(path.join(ROOT, 'app/vendor/marked.umd.js'), 'utf8');
      const html = fs.readFileSync(path.join(ROOT, 'app/index.html'), 'utf8')
        .replace('__MARKED_JS__', () => marked.replaceAll('</script', '<\\/script'))
        .replaceAll('__MEMORY_ICON__', ICON);
      return {contents: [{...RESOURCE, text: html}]};
    }
    case 'tools/call': {
      try {
        const result = await call_tool(params.name, Object.hasOwn(params, 'arguments') ? params.arguments : {}, confirm, signal);
        const text = [READ, LIST, SAVE, SAVE_IMPORTANT, DELETE].includes(params.name)
          ? memory.stringify(result) : params.name === OPEN ? '打开全局记忆管理。' : '操作完成。';
        return {structuredContent: result, content: [{type: 'text', text}]};
      } catch (error) {
        return {content: [{type: 'text', text: error.message}], isError: true};
      }
    }
  }
  const error = new Error('Method or resource not found');
  error.code = -32601;
  throw error;
}

function main(stream, output, input) {
  const controller = new AbortController();
  let pending = null;
  let supportsForms = false;
  let closed = false;
  let jobs = 0;

  function send(message) {
    if (!output.destroyed && !output.writableEnded) output.write(memory.stringify({jsonrpc: '2.0', ...message}) + '\n');
  }

  function cancel() {
    pending?.resolve(false);
  }

  function finish() {
    if (closed && jobs === 0 && !output.destroyed && !output.writableEnded) output.end();
  }

  function shutdown() {
    if (closed) return;
    closed = true;
    controller.abort();
    cancel();
    input.close();
    stream.pause();
    finish();
  }

  async function receive(line) {
    let request;
    try { request = memory.parseJson(line); }
    catch { send({id: null, error: {code: -32700, message: 'Invalid JSON'}}); return; }
    if (!request || typeof request !== 'object' || Array.isArray(request) || request.jsonrpc !== '2.0') {
      send({id: null, error: {code: -32602, message: 'Invalid request'}});
      return;
    }
    const {method, id} = request;
    const params = Object.hasOwn(request, 'params') ? request.params : {};
    if (!params || typeof params !== 'object' || Array.isArray(params)) {
      if (id !== undefined) send({id, error: {code: -32602, message: 'Expected object params'}});
      return;
    }
    if (pending && method === undefined && id === pending.elicitationId) {
      pending.resolve(request.result?.action === 'accept' && !request.error);
      return;
    }
    if (pending && method === 'notifications/cancelled' && params.requestId === pending.toolId) cancel();
    if (method === undefined || id === undefined) return;
    if (typeof method !== 'string' || !params || typeof params !== 'object' || Array.isArray(params)) {
      send({id, error: {code: -32602, message: 'Expected object params and method'}});
      return;
    }
    try {
      if (method === 'initialize') {
        const capabilities = params.capabilities ?? {};
        if (!capabilities || typeof capabilities !== 'object' || Array.isArray(capabilities)) throw new Error('Expected object capabilities');
        const forms = capabilities.elicitation;
        supportsForms = Boolean(forms && typeof forms === 'object' && !Array.isArray(forms)
          && (Object.keys(forms).length === 0 || Object.hasOwn(forms, 'form')));
      }
      let confirm;
      let ownPending;
      if (supportsForms && method === 'tools/call' && params.name === SAVE_IMPORTANT) {
        if (pending) {
          send({id, result: {isError: true, content: [{type: 'text', text: '请先处理正在等待确认的重要记忆改动。'}]}});
          return;
        }
        ownPending = {toolId: id, elicitationId: 'important-memory-' + randomUUID(), resolve() {}};
        pending = ownPending;
        confirm = message => new Promise(resolve => {
          let settled = false;
          const timer = setTimeout(() => ownPending.resolve(false), 60000);
          ownPending.resolve = accepted => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            resolve(accepted);
          };
          if (closed) { ownPending.resolve(false); return; }
          send({id: ownPending.elicitationId, method: 'elicitation/create', params: {
            mode: 'form', message, requestedSchema: {type: 'object', properties: {}},
          }});
        });
      }
      try {
        const result = await dispatch(method, params, confirm, controller.signal);
        send({id, result});
      } finally {
        if (ownPending && pending === ownPending) pending = null;
      }
    } catch (error) {
      const code = error.code === -32601 ? -32601 : typeof error.code === 'string' ? -32603 : -32602;
      send({id, error: {code, message: error.message}});
    }
  }

  input.on('line', line => {
    jobs++;
    receive(line).catch(() => shutdown()).finally(() => { jobs--; finish(); });
  });
  input.once('close', shutdown);
  input.on('error', shutdown);
  stream.on('error', shutdown);
  output.on('error', shutdown);
}

module.exports = {main};
if (require.main === module) {
  if (process.platform === 'win32') process.chdir(require('node:os').homedir());
  require('./client.cjs').bridge().catch(error => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
