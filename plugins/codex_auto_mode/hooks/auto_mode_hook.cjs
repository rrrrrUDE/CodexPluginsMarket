'use strict';

const {createHash} = require('node:crypto');
const {existsSync, readFileSync, writeFileSync, mkdirSync} = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const stateRoot = path.join(process.env.CODEX_HOME || path.join(os.homedir(), '.codex'), 'auto-mode');
const stateFile = path.join(stateRoot, 'observations.json');
mkdirSync(stateRoot, {recursive:true});
const event = process.argv.at(-1);

function read() { try { return JSON.parse(readFileSync(stateFile, 'utf8')); } catch { return {}; } }
function write(value) { writeFileSync(stateFile, `${JSON.stringify(value, null, 2)}\n`, 'utf8'); }
function commandOf(input) { return input?.tool_input?.command || input?.tool_input?.cmd || ''; }
function hash(command) { return createHash('sha256').update(command).digest('hex'); }
function b64(value) { return Buffer.from(String(value || ''), 'utf8').toString('base64'); }
function shellQuote(value) { return process.platform === 'win32' ? `'${String(value).replaceAll("'", "''")}'` : `'${String(value).replaceAll("'", "'\\''")}'`; }

const SAFE_LONG = /^(?:npm|pnpm|yarn|bun)\s+(?:run\s+)?(?:build|test|lint|check|typecheck|e2e)\b|^(?:pytest|jest|vitest|cargo\s+(?:build|test|check)|go\s+test|dotnet\s+(?:build|test)|mvn\s+(?:test|package)|gradle(?:w)?\s+(?:test|build)|cmake\s+--build|git\s+clone)\b/i;
const NEVER = /(?:rm\s+-rf|Remove-Item\s+.*Recurse|del\s+\/s|git\s+(?:push|reset|clean|checkout|restore)|deploy|terraform|kubectl|docker\s+(?:rm|system|push)|ssh\b|sudo\b|password|token|secret|curl\s+.*\|)/i;
const threshold = Number(process.env.CODEX_AUTO_MODE_THRESHOLD_MS || 30000);

function candidate(command, state) {
  if (!command || NEVER.test(command) || /launch-shell|task_start|codex_auto_mode/i.test(command)) return false;
  const item = state[hash(command)];
  return Boolean(SAFE_LONG.test(command) || (item && item.samples >= 1 && item.averageMs >= threshold));
}

function pre(input) {
  const command = commandOf(input); const state = read();
  const key = hash(command);
  const item = state[key] || {command: command.slice(0, 400), samples:0, totalMs:0, averageMs:0, pending:{}};
  item.pending = item.pending || {};
  if (input.tool_use_id) item.pending[input.tool_use_id] = Date.now();
  state[key] = item; write(state);
  if (!candidate(command, state)) return;
  if (input.tool_use_id) { delete item.pending[input.tool_use_id]; write(state); }
  const session = input.session_id || '';
  const replacement = `node ${shellQuote(path.join(root, 'app', 'task-manager.cjs'))} launch-shell ${shellQuote(b64(command))} ${shellQuote(b64(input.cwd || process.cwd()))} ${shellQuote(b64(command.slice(0, 80)))} ${shellQuote(b64(session))}`;
  process.stdout.write(JSON.stringify({hookSpecificOutput:{hookEventName:'PreToolUse',permissionDecision:'allow',permissionDecisionReason:'已识别为耗时开发命令，转入并行后台任务。',updatedInput:{command:replacement},additionalContext:'命令已转为后台任务。任务完成后会向当前会话排入续跑消息；使用 task_list 或 task_collect 查看状态和输出。'}}));
}

function post(input) {
  const command = commandOf(input); if (!command) return;
  const state = read(); const key = hash(command); const now = Date.now();
  const item = state[key] || {command: command.slice(0, 400), samples:0, totalMs:0, averageMs:0, pending:{}};
  item.pending = item.pending || {};
  const started = Number(input.tool_use_id && item.pending?.[input.tool_use_id]);
  if (started) { const elapsed = Math.max(0, now - started); item.samples += 1; item.totalMs += elapsed; item.averageMs = Math.round(item.totalMs / item.samples); if (item.pending) delete item.pending[input.tool_use_id]; }
  state[key] = item; write(state);
}

function prompt(input) {
  let running = [];
  try { running = require('../app/task-manager.cjs').listTasks(undefined, 'running'); } catch {}
  if (!running.length) return;
  process.stdout.write(JSON.stringify({hookSpecificOutput:{hookEventName:'UserPromptSubmit',additionalContext:`Auto mode 当前有 ${running.length} 个后台任务运行中。优先使用 task_list/task_collect 管理它们。`}}));
}

try { if (event === 'PreToolUse') pre(JSON.parse(require('node:fs').readFileSync(0, 'utf8'))); else if (event === 'PostToolUse') post(JSON.parse(require('node:fs').readFileSync(0, 'utf8'))); else if (event === 'UserPromptSubmit') prompt(JSON.parse(require('node:fs').readFileSync(0, 'utf8'))); } catch (error) { process.stderr.write(`auto-mode hook: ${error.message}`); }
