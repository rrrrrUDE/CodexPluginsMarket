'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {randomUUID} = require('node:crypto');

function installPrompt(home = process.env.CODEX_HOME || path.join(os.homedir(), '.codex')) {
  const source = fs.readFileSync(path.join(__dirname, '../prompts/auto-mode.md'), 'utf8');
  const directory = path.resolve(home, 'prompts');
  const target = path.join(directory, 'auto-mode.md');
  fs.mkdirSync(directory, {recursive:true});
  const exists = fs.existsSync(target);
  if (exists && fs.readFileSync(target, 'utf8') === source) return {path:target,changed:false};
  const backup = exists ? `${target}.${randomUUID()}.bak` : null;
  if (backup) fs.copyFileSync(target, backup, fs.constants.COPYFILE_EXCL);
  const temporary = `${target}.${randomUUID()}.tmp`;
  try {
    fs.writeFileSync(temporary, source, {encoding:'utf8',flag:'wx',mode:0o600});
    fs.renameSync(temporary, target);
  } finally { fs.rmSync(temporary, {force:true}); }
  return {path:target,changed:true,backup};
}

if (require.main === module) {
  try { console.log(JSON.stringify(installPrompt(), null, 2)); }
  catch (error) { console.error(error.message); process.exitCode = 1; }
}
module.exports = {installPrompt};
