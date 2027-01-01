'use strict';
const fs = require('node:fs');
const {randomUUID} = require('node:crypto');

function readJson(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file,'utf8')); }
  catch (error) { if (error.code === 'ENOENT' || error instanceof SyntaxError) return fallback; throw error; }
}
function writeJson(file, value) {
  const temporary = `${file}.${randomUUID()}.tmp`;
  try {
    fs.writeFileSync(temporary,JSON.stringify(value,null,2)+'\n',{encoding:'utf8',mode:0o600,flag:'wx'});
    fs.renameSync(temporary,file);
  } finally { fs.rmSync(temporary,{force:true}); }
}
module.exports = {readJson,writeJson};
