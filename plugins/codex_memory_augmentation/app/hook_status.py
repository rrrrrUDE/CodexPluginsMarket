"""Read Codex's own hook review state without executing or approving hooks."""
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
from threading import Timer


PLUGIN = 'codex_memory_augmentation'
EVENTS = ('sessionStart', 'userPromptSubmit')
SETTINGS_URL = 'codex://settings'


def codex_executable():
    runtime = os.environ.get('CODEX_APP_RUNTIME_CLI_PATH')
    if runtime and Path(runtime).is_absolute() and Path(runtime).is_file():
        return runtime
    return shutil.which('codex.exe' if os.name == 'nt' else 'codex')


def request_hooks(executable):
    # Keep stdin open until the response arrives. The server exits on EOF.
    cwd = str(Path.home())
    with subprocess.Popen(
        [executable, 'app-server', '--listen', 'stdio://'], cwd=cwd,
        stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
        creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0),
    ) as proc:
        def send(method, params, number=None):
            packet = {'jsonrpc': '2.0', 'method': method, 'params': params}
            if number is not None:
                packet['id'] = number
            proc.stdin.write((json.dumps(packet) + '\n').encode())
            proc.stdin.flush()

        timer = Timer(7, proc.kill)
        timer.start()
        try:
            send('initialize', {
                'clientInfo': {'name': 'memory_status', 'title': 'Memory', 'version': '1.0.0'},
                'capabilities': {'experimentalApi': True},
            }, 1)
            for line in proc.stdout:
                message = json.loads(line)
                if message.get('id') == 1:
                    if 'error' in message:
                        break
                    send('initialized', {})
                    send('hooks/list', {'cwds': [cwd]}, 2)
                elif message.get('id') == 2:
                    return message.get('result', {}).get('data', [])
        finally:
            timer.cancel()
            proc.terminate()
    return []


def hook_state(hook):
    if hook.get('enabled') is False:
        return 'disabled'
    trust = hook.get('trustStatus')
    if trust in ('modified', 'untrusted'):
        return trust
    if hook.get('enabled') and trust == 'trusted':
        return 'ready'
    return 'unknown'


def check_hooks():
    unknown = dict.fromkeys(EVENTS, 'unknown')
    executable = codex_executable()
    if not executable:
        return unknown
    try:
        groups = request_hooks(executable)
    except (OSError, ValueError, subprocess.SubprocessError):
        return unknown
    if not groups or not isinstance(groups[0].get('hooks'), list):
        return unknown
    group = groups[0]
    states = dict.fromkeys(EVENTS, 'unknown' if group.get('errors') else 'missing')
    for hook in group['hooks']:
        event = hook.get('eventName')
        plugin = (hook.get('pluginId') or '').partition('@')[0]
        if event in EVENTS and hook.get('source') == 'plugin' and plugin == PLUGIN:
            states[event] = hook_state(hook)
    return states


def open_settings():
    # Fixed destination, only called from the settings button in the manager.
    if sys.platform == 'win32':
        os.startfile(SETTINGS_URL)
    else:
        program = 'open' if sys.platform == 'darwin' else 'xdg-open'
        subprocess.Popen([program, SETTINGS_URL], stdin=subprocess.DEVNULL,
                         stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    return {'opened': True}
