'use strict';

const fs = require('node:fs');
const path = require('node:path');
const net = require('node:net');
const readline = require('node:readline');
const {timingSafeEqual} = require('node:crypto');
const memory = require('../skills/memory/scripts/memory.cjs');
const server = require('./server.cjs');
const {service_paths, release_lock} = require('./client.cjs');
const {version: VERSION} = require('../.codex-plugin/plugin.json');

async function main(identifier) {
  const paths = service_paths();
  const token = fs.readFileSync(paths.tokenFile);
  const lock = JSON.parse(fs.readFileSync(paths.lockFile, 'utf8'));
  if (lock.id !== identifier) return;
  if (paths.temporary) {
    fs.mkdirSync(paths.temporary, {recursive: true, mode: 0o700});
    if (fs.existsSync(paths.endpoint)) {
      const active = await new Promise(resolve => {
        const probe = net.createConnection(paths.endpoint);
        probe.once('connect', () => { probe.destroy(); resolve(true); });
        probe.once('error', () => resolve(false));
        probe.setTimeout(1500, () => { probe.destroy(); resolve(true); });
      });
      if (active) { release_lock(paths, identifier); return; }
    }
    // Only the startup-lock owner can remove a socket left by a terminated daemon.
    try { fs.unlinkSync(paths.endpoint); }
    catch (error) { if (error.code !== 'ENOENT') throw error; }
  }
  const clients = new Set();
  let idle;
  let stopping = false;
  const listener = net.createServer({allowHalfOpen: true}, socket => {
    if (stopping) { socket.destroy(); return; }
    clearTimeout(idle);
    clients.add(socket);
    socket.once('close', () => {
      clients.delete(socket);
      if (!clients.size && !stopping) idle = setTimeout(shutdown, 5000);
    });
    socket.on('error', () => socket.destroy());
    socket.setTimeout(3000, () => socket.destroy());
    const input = readline.createInterface({input: socket, crlfDelay: Infinity});
    input.on('error', () => socket.destroy());
    socket.once('close', () => input.close());
    input.once('line', line => {
      try {
        const hello = JSON.parse(line);
        const supplied = Buffer.from(typeof hello.token === 'string' ? hello.token : '');
        if (supplied.length !== token.length || !timingSafeEqual(supplied, token)) { socket.destroy(); return; }
        if (hello.version !== VERSION) {
          socket.end(JSON.stringify({error: '记忆服务版本已变化，请重新打开 Codex。'}) + '\n');
          return;
        }
        socket.write(JSON.stringify({ready: true, version: VERSION}) + '\n');
        input.once('line', line => {
          try {
            const request = memory.parseJson(line);
            socket.setTimeout(0);
            if (request.kind === 'mcp') { server.main(socket, socket, input); return; }
            if (request.kind !== 'command' || !Array.isArray(request.argv)
                || request.argv.some(value => typeof value !== 'string')) throw new Error('Invalid memory command');
            const args = memory.parse_cli(request.argv);
            if (!args) throw new Error('Missing memory command');
            if (typeof request.cwd !== 'string' || !path.isAbsolute(request.cwd)) throw new Error('Invalid command directory');
            for (const name of ['store', 'out', 'file']) {
              if (args[name]) args[name] = memory.absolutePath(args[name], request.cwd);
            }
            let result;
            if (args.command === 'hook') {
              const payload = request.payload;
              if (!payload || typeof payload !== 'object' || Array.isArray(payload)) throw new Error('Expected hook JSON object');
              if (memory.textLength(memory.stringify(payload)) > 1024 * 1024) throw new Error('Hook input too large');
              result = memory.hook(memory.store_path(args.store));
            } else result = memory.run(args);
            socket.end(memory.stringify({result}) + '\n');
          } catch (error) {
            socket.end(memory.stringify({error: error.message}) + '\n');
          }
        });
      } catch { socket.destroy(); }
    });
  });

  function shutdown() {
    if (stopping) return;
    stopping = true;
    clearTimeout(idle);
    clearInterval(cacheCheck);
    for (const socket of clients) socket.destroy();
    if (listener.listening) listener.close();
    release_lock(paths, identifier);
  }

  listener.once('error', () => { release_lock(paths, identifier); shutdown(); process.exitCode = 1; });
  listener.listen(paths.endpoint, () => {
    if (paths.temporary) fs.chmodSync(paths.endpoint, 0o600);
    release_lock(paths, identifier);
    idle = setTimeout(shutdown, 5000);
  });
  const cacheCheck = setInterval(() => {
    if (!fs.existsSync(path.join(__dirname, 'launch.cjs'))) shutdown();
  }, 500);
  cacheCheck.unref();
  process.once('SIGTERM', shutdown);
  process.once('SIGINT', shutdown);
}

if (require.main === module) {
  main(process.argv[2]).catch(() => {
    release_lock(service_paths(), process.argv[2]);
    process.exitCode = 1;
  });
}
