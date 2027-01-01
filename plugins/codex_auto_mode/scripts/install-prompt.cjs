'use strict';
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {randomUUID} = require('node:crypto');

function installPrompt(directory = process.env.CODEX_HOME || path.join(os.homedir(),'.codex')) {
  const target = path.resolve(directory,'prompts','auto-mode.md');
  const source = fs.readFileSync(path.join(__dirname,'../prompts/auto-mode.md'),'utf8');
  fs.mkdirSync(path.dirname(target),{recursive:true});
  if (fs.existsSync(target) && fs.readFileSync(target,'utf8') === source) return {path:target,changed:false};
  const backup = fs.existsSync(target) ? `${target}.${randomUUID()}.bak` : null;
  if (backup) fs.copyFileSync(target,backup,fs.constants.COPYFILE_EXCL);
  const temporary = `${target}.${randomUUID()}.tmp`;
  try { fs.writeFileSync(temporary,source,{encoding:'utf8',flag:'wx'}); fs.renameSync(temporary,target); }
  finally { fs.rmSync(temporary,{force:true}); }
  return {path:target,changed:true,backup};
}

if (require.main === module) {
  try { console.log(JSON.stringify(installPrompt())); }
  catch (error) { console.error(error.message); process.exitCode = 1; }
}
module.exports = {installPrompt};
