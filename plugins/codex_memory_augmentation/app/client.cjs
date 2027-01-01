'use strict';

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const net = require('node:net');
const readline = require('node:readline');
const {createHash, randomBytes, randomUUID} = require('node:crypto');
const {spawn} = require('node:child_process');
const memory = require('../skills/memory/scripts/memory.cjs');
const {version: VERSION} = require('../.codex-plugin/plugin.json');

const delay = milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds));

function service_paths() {
  const store = memory.store_path();
  const directory = path.dirname(store);
  const identityPath = process.platform === 'win32' ? store.toLowerCase() : store;
  const identity = createHash('sha256').update(os.homedir() + '\0' + identityPath).digest('hex').slice(0, 24);
  const temporary = process.platform === 'win32' ? null
    : path.join(Buffer.byteLength(os.tmpdir()) > 50 ? '/tmp' : os.tmpdir(), 'codex-memory-' + identity);
  return {directory, tokenFile: path.join(directory, '.daemon-token'),
    lockFile: path.join(directory, '.daemon-startup.json'), temporary,
    endpoint: process.platform === 'win32' ? '\\\\.\\pipe\\codex-memory-' + identity : path.join(temporary, 'service.sock')};
}

function read_lock(file) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); }
  catch (error) { if (error.code === 'ENOENT' || error instanceof SyntaxError) return null; throw error; }
}

function release_lock(paths, identifier) {
  if (read_lock(paths.lockFile)?.id === identifier) {
    try { fs.unlinkSync(paths.lockFile); }
    catch (error) { if (error.code !== 'ENOENT') throw error; }
  }
}

async function service_token(paths) {
  fs.mkdirSync(paths.directory, {recursive: true, mode: 0o700});
  try {
    const descriptor = fs.openSync(paths.tokenFile, 'wx', 0o600);
    try { fs.writeFileSync(descriptor, randomBytes(32).toString('hex')); }
    finally { fs.closeSync(descriptor); }
  } catch (error) { if (error.code !== 'EEXIST') throw error; }
  for (let attempt = 0; attempt < 20; attempt++) {
    const token = fs.readFileSync(paths.tokenFile, 'utf8');
    if (/^[0-9a-f]{64}$/.test(token)) return token;
    await delay(25);
  }
  throw new Error('无法读取记忆服务的本地连接凭据。');
}

function connect_socket(paths, token) {
  return new Promise((resolve, reject) => {
    const socket = net.createConnection(paths.endpoint);
    const input = readline.createInterface({input: socket, crlfDelay: Infinity});
    const fail = error => { input.close(); socket.destroy(); reject(error); };
    const ended = () => fail(new Error('记忆服务在建立连接时退出。'));
    input.on('error', fail);
    socket.setTimeout(1500, () => fail(new Error('记忆服务连接超时。')));
    socket.once('error', fail);
    socket.once('connect', () => socket.write(JSON.stringify({token, version: VERSION}) + '\n'));
    input.once('line', line => {
      try {
        const response = JSON.parse(line);
        if (!response.ready || response.version !== VERSION) throw new Error(response.error || '记忆服务版本已变化，请重新打开 Codex。');
        socket.setTimeout(0);
        socket.removeListener('error', fail);
        socket.removeListener('end', ended);
        input.close();
        resolve(socket);
      } catch (error) { fail(error); }
    });
    socket.once('end', ended);
  });
}

async function connect() {
  const paths = service_paths();
  const token = await service_token(paths);
  const deadline = Date.now() + 12000;
  let started;
  let lastError;
  while (Date.now() < deadline) {
    try { return await connect_socket(paths, token); }
    catch (error) {
      lastError = error;
      if (!['ENOENT', 'ECONNREFUSED', 'ECONNRESET', 'EPIPE'].includes(error.code)) break;
    }
    try {
      const identifier = randomUUID();
      const descriptor = fs.openSync(paths.lockFile, 'wx', 0o600);
      try { fs.writeFileSync(descriptor, JSON.stringify({id: identifier, pid: process.pid})); }
      finally { fs.closeSync(descriptor); }
      started = identifier;
      const child = spawn(process.execPath, [path.join(__dirname, 'daemon.cjs'), identifier], {
        cwd: os.homedir(), stdio: 'ignore', detached: true, windowsHide: true,
        env: {...process.env, CODEX_MEMORY_HOME: paths.directory,
          ...(process.env.CODEX_HOME ? {CODEX_HOME: memory.absolutePath(process.env.CODEX_HOME)} : {})},
      });
      child.once('error', error => { lastError = error; release_lock(paths, identifier); });
      child.unref();
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
      const lock = read_lock(paths.lockFile);
      if (lock?.pid) {
        try { process.kill(lock.pid, 0); }
        catch (error) {
          if (error.code === 'ESRCH') release_lock(paths, lock.id);
        }
      }
    }
    await delay(50);
  }
  if (started) release_lock(paths, started);
  throw new Error('无法启动共享记忆服务。' + (lastError ? ' ' + lastError.message : ''));
}

async function run_command(argv, payload) {
  const socket = await connect();
  return new Promise((resolve, reject) => {
    const input = readline.createInterface({input: socket, crlfDelay: Infinity});
    let received = false;
    input.on('error', reject);
    socket.on('error', reject);
    input.once('line', line => {
      received = true;
      try {
        const reply = memory.parseJson(line);
        if (reply.error) throw new Error(reply.error);
        resolve(reply.result);
      } catch (error) { reject(error); }
      finally { input.close(); socket.end(); }
    });
    socket.once('close', () => { if (!received) reject(new Error('记忆服务已断开连接。')); });
    socket.write(memory.stringify({kind: 'command', argv, payload, cwd: process.cwd()}) + '\n');
  });
}

async function bridge() {
  const socket = await connect();
  socket.write(JSON.stringify({kind: 'mcp'}) + '\n');
  const stop = () => {
    process.stdin.unpipe(socket);
    process.stdin.pause();
    socket.end();
  };
  process.once('SIGTERM', stop);
  process.once('SIGINT', stop);
  process.stdin.once('error', stop);
  process.stdout.once('error', stop);
  socket.once('error', error => { console.error(error.message); process.exitCode = 1; stop(); });
  socket.once('close', () => {
    process.stdin.unpipe(socket);
    process.stdin.pause();
    process.removeListener('SIGTERM', stop);
    process.removeListener('SIGINT', stop);
  });
  socket.pipe(process.stdout, {end: false});
  process.stdin.pipe(socket);
}

module.exports = {service_paths, release_lock, connect, run_command, bridge};
