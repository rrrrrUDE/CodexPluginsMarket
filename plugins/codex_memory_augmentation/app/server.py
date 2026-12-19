#!/usr/bin/env python3
"""Local stdio MCP server for the Codex Memory management view."""
import argparse
from base64 import b64encode
import json
from pathlib import Path
import sqlite3
import sys
import hook_status

entrypoint = Path(__file__).absolute()
if entrypoint.is_symlink():
    entrypoint = entrypoint.resolve()
ROOT = entrypoint.parents[1]
sys.path.insert(0, str(ROOT / 'skills/memory/scripts'))
import memory

URI = 'ui://codex-memory/manage.html'
MIME = 'text/html;profile=mcp-app'
OPEN = 'open_memory_manager'
LIST = 'list_global_memories'
SAVE = 'save_global_memory'
DELETE = 'delete_global_memory'
PAGE_SIZE = 30
GET_DOCUMENTS = 'get_memory_documents'
SAVE_DOCUMENTS = 'save_memory_documents'
READ = 'read_memory_section'
HOOK_STATUS = 'get_memory_hook_status'
HOOK_SETTINGS = 'open_memory_hook_settings'


def object_schema(properties=None, required=()):
    return {'type': 'object', 'properties': properties or {}, 'required': list(required), 'additionalProperties': False}


def tool(name, title, schema, read_only, destructive=False, metadata=None, output=None, *, model_visible=False):
    descriptions = {
        HOOK_STATUS: '检查记忆插件的两个会话钩子是否已启用和信任。',
        HOOK_SETTINGS: '打开 ChatGPT Desktop设置，供用户审核记忆钩子。',
        GET_DOCUMENTS: '加载两份 Markdown 记忆和普通记忆的自动携带量。',
        SAVE_DOCUMENTS: '按版本保存两份 Markdown 记忆和普通记忆的自动携带量。',
        READ: '按需读取重要或普通记忆。offset 从零开始，接续时使用上次的 next_offset。query 可选，用于查找关键词。',
        OPEN: '打开全局侧栏中的记忆管理页面。',
        LIST: '按关键词、分类、置顶或重要状态分页查询全局记忆。',
        SAVE: '直接保存新的全局偏好、长期事实或决定，或按当前 revision 更新已有全局记忆。重名与版本冲突会被拒绝。',
        DELETE: '按准确 ID 和 revision 删除一条全局记忆。',
    }
    return {
        'name': name, 'title': title, 'description': descriptions[name], 'inputSchema': schema,
        **({'outputSchema': output} if output else {}),
        'annotations': {'readOnlyHint': read_only, 'destructiveHint': destructive, 'openWorldHint': False},
        '_meta': metadata or {'ui': {'visibility': ['model', 'app'] if model_visible else ['app']}},
    }


ICON = 'data:image/svg+xml;base64,' + b64encode((ROOT / 'assets/sidebar.svg').read_bytes()).decode('ascii')
TEXT = {'type': 'string'}
MEMORY_FIELDS = {
    'id': TEXT, 'key': TEXT, 'title': TEXT, 'content': TEXT,
    'scope': {'type': 'string', 'const': 'global'},
    'category': {'type': 'string', 'enum': list(memory.CATEGORIES)},
    'tags': {'type': 'array', 'items': TEXT},
    'pinned': {'type': 'boolean'}, 'must_respond': {'type': 'boolean'},
    'created_at': TEXT, 'updated_at': TEXT, 'revision': {'type': 'integer'},
}
MEMORY_OUTPUT = {'type': 'object', 'properties': MEMORY_FIELDS, 'required': list(MEMORY_FIELDS), 'additionalProperties': True}
MEMORY_ID = {'type': 'string', 'maxLength': 64}
REVISION = {'type': 'integer', 'minimum': 1}
TOOLS = [
    {**tool(OPEN, '记忆', object_schema(), True, metadata={
        'ui': {'resourceUri': URI, 'visibility': ['app']},
        'openai/ui': {'entrypoints': [{'type': 'global'}]},
    }), 'icons': [{'src': ICON, 'mimeType': 'image/svg+xml', 'sizes': ['20x20']}]},
    tool(HOOK_STATUS, '检查记忆钩子', object_schema(), True),
    tool(HOOK_SETTINGS, '打开 ChatGPT Desktop设置', object_schema(), False),
    tool(GET_DOCUMENTS, '加载记忆', object_schema(), True),
    tool(SAVE_DOCUMENTS, '保存记忆', object_schema({
        'important': TEXT, 'normal': TEXT, 'carry': {'type': 'integer', 'minimum': 0},
        'version': TEXT,
    }, ('important', 'normal', 'carry', 'version')), False, True),
    tool(READ, '按需读取记忆', object_schema({
        'section': {'type': 'string', 'enum': list(memory.SECTIONS)},
        'offset': {'type': 'integer', 'minimum': 0},
        'limit': {'type': 'integer', 'minimum': 1, 'maximum': 32000},
        'query': TEXT, 'version': TEXT,
    }, ('section',)), True, model_visible=True),
    tool(LIST, '查询全局记忆', object_schema({
        'query': {'type': 'string', 'maxLength': 200},
        'category': {'type': 'string', 'enum': list(memory.CATEGORIES)},
        'pinned': {'type': 'boolean'},
        'must_respond': {'type': 'boolean', 'description': '仅查询重要的记忆。'},
        'offset': {'type': 'integer', 'minimum': 0, 'maximum': 5000},
    }), True, output={'type':'object','properties': {'memories': {'type':'array','items':MEMORY_OUTPUT}, 'hasMore': {'type':'boolean'}}, 'required':['memories','hasMore'], 'additionalProperties':False}, model_visible=True),
    tool(SAVE, '保存全局记忆', object_schema({
        'id': MEMORY_ID, 'revision': REVISION, 'key': {'type': 'string', 'maxLength': 160},
        'title': {'type': 'string', 'maxLength': 200}, 'content': TEXT,
        'category': {'type': 'string', 'enum': list(memory.CATEGORIES)},
        'tags': {'type': 'array', 'maxItems': 12, 'items': {'type': 'string', 'maxLength': 60}},
        'pinned': {'type': 'boolean'},
        'must_respond': {'type': 'boolean', 'description': '在普通记忆之前优先加载。仅按用户明确要求更改。'},
    }, ('title', 'content', 'category', 'tags', 'pinned')), False, True, output={'type':'object','properties': {'action':{'type':'string'}, 'memory':MEMORY_OUTPUT},'required':['action','memory'],'additionalProperties':False}, model_visible=True),
    tool(DELETE, '删除全局记忆', object_schema({'id': MEMORY_ID, 'revision': REVISION}, ('id', 'revision')), False, True, output={'type':'object','properties': {'action':{'type':'string'},'id':{'type':'string'},'title':{'type':'string'},'scope':{'type':'string','const':'global'}},'required':['action','id','title','scope'],'additionalProperties':False}, model_visible=True),
]
RESOURCE = {
    'uri': URI, 'name': '记忆', 'mimeType': MIME,
    '_meta': {'ui': {'csp': {}}, 'openai/ui': {'preferredDisplayMode': 'fullscreen', 'availableDisplayModes': ['inline', 'fullscreen']}},
}


def validate_arguments(schema, args):
    if not isinstance(args, dict) or set(args) - schema['properties'].keys() or set(schema['required']) - args.keys():
        raise ValueError('参数缺失或包含不支持的字段。')
    for key, value in args.items():
        spec = schema['properties'][key]
        expected = {'string': str, 'integer': int, 'boolean': bool, 'array': list}[spec['type']]
        if type(value) is not expected or ('enum' in spec and value not in spec['enum']):
            raise ValueError(f'字段格式有误：{key}')
        if isinstance(value, str) and len(value) > spec.get('maxLength', len(value)):
            raise ValueError(f'字段超出长度限制：{key}')
        if type(value) is int and not spec.get('minimum', value) <= value <= spec.get('maximum', value):
            raise ValueError(f'数值超出范围：{key}')
        if isinstance(value, list) and (len(value) > spec['maxItems'] or any(not isinstance(item, str) or len(item) > spec['items']['maxLength'] for item in value)):
            raise ValueError(f'列表内容无效：{key}')


def call_tool(name, args):
    descriptor = next((item for item in TOOLS if item['name'] == name), None)
    if descriptor is None:
        raise ValueError('未知工具。')
    validate_arguments(descriptor['inputSchema'], args)
    if name == OPEN:
        return {'ready': True}
    if name == HOOK_STATUS:
        return hook_status.check_hooks()
    if name == HOOK_SETTINGS:
        return hook_status.open_settings()
    if name == GET_DOCUMENTS:
        return memory.load_documents(memory.store_path())
    if name == SAVE_DOCUMENTS:
        return memory.save_documents(memory.store_path(), **args)
    if name == READ:
        return memory.read_section(memory.store_path(), **args)
    if name == LIST:
        category = args.get('category')
        offset = args.get('offset', 0)
        with memory.database(memory.store_path()) as connection:
            rows = memory.fetch(connection, pinned=args.get('pinned', False), query=args.get('query', '').strip() or None,
                                limit=PAGE_SIZE + 1, categories=(category,) if category else (), offset=offset,
                                must_respond=args.get('must_respond') or None)
        return {'memories': rows[:PAGE_SIZE], 'hasMore': len(rows) > PAGE_SIZE}
    if name == DELETE:
        return memory.run(argparse.Namespace(store=None, command='forget', id=args['id'], expected_revision=args['revision']))
    common = {key: args[key] for key in ('title', 'content', 'category', 'tags')}
    if 'id' in args:
        if 'revision' not in args:
            raise ValueError('请重新加载该记忆以取得当前版本。')
        return memory.run(argparse.Namespace(store=None, command='update', id=args['id'], expected_revision=args['revision'],
                                             clear_tags=False, pin=args['pinned'], unpin=not args['pinned'],
                                             must_respond=args.get('must_respond'), **common))
    if 'revision' in args:
        raise ValueError('新建记忆时无需版本号。')
    return memory.run(argparse.Namespace(store=None, command='remember', key=args.get('key') or args['title'].strip()[:160],
                                         pin=args['pinned'], must_respond=args.get('must_respond', False), **common))


def dispatch(method, params):
    if method == 'initialize':
        versions = ('2024-11-05', '2025-03-26', '2025-06-18', '2025-11-25')
        requested = params.get('protocolVersion')
        return {'protocolVersion': requested if requested in versions else versions[-1],
                'capabilities': {'tools': {}, 'resources': {}},
                'serverInfo': {'name': 'codex_memory', 'version': '1.0.0'}}
    if method == 'ping':
        return {}
    if method == 'tools/list':
        return {'tools': TOOLS}
    if method == 'resources/list':
        return {'resources': [RESOURCE]}
    if method == 'resources/templates/list':
        return {'resourceTemplates': []}
    if method == 'resources/read' and params.get('uri') == URI:
        html = (ROOT / 'app/index.html').read_text(encoding='utf-8')
        marked = (ROOT / 'app/vendor/marked.umd.js').read_text(encoding='utf-8')
        html = html.replace('__MARKED_JS__', marked.replace('</script', r'<\/script'))
        return {'contents': [{**RESOURCE, 'text': html.replace('__MEMORY_ICON__', ICON)}]}
    if method == 'tools/call':
        try:
            result = call_tool(params.get('name'), params.get('arguments', {}))
            content = [{'type': 'text', 'text': '打开全局记忆管理。' if params.get('name') == OPEN else '操作完成。'}]
            if params.get('name') in (READ, LIST, SAVE, DELETE):
                content = [{'type': 'text', 'text': json.dumps(result, ensure_ascii=False)}]
            return {'structuredContent': result, 'content': content}
        except (ValueError, OSError, sqlite3.Error) as error:
            return {'content': [{'type': 'text', 'text': str(error)}], 'isError': True}
    raise LookupError(method)


def main():
    for line in sys.stdin.buffer:
        response = {'jsonrpc': '2.0', 'id': None}
        try:
            request = json.loads(line)
            if not isinstance(request, dict) or request.get('jsonrpc') != '2.0' or not isinstance(request.get('method'), str):
                raise ValueError('Invalid request')
            if 'id' not in request:
                continue
            response['id'] = request['id']
            params = request.get('params', {})
            if not isinstance(params, dict):
                raise ValueError('Expected object params')
            response['result'] = dispatch(request['method'], params)
        except LookupError:
            response['error'] = {'code': -32601, 'message': 'Method or resource not found'}
        except json.JSONDecodeError:
            response['error'] = {'code': -32700, 'message': 'Invalid JSON'}
        except ValueError as error:
            response['error'] = {'code': -32602, 'message': str(error)}
        except (OSError, sqlite3.Error):
            response['error'] = {'code': -32603, 'message': 'Could not load the resource'}
        sys.stdout.buffer.write((json.dumps(response, ensure_ascii=False) + '\n').encode('utf-8'))
        sys.stdout.buffer.flush()


if __name__ == '__main__':
    main()
