'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {expected,loadFixtures}=require('./ci/legacy-fixtures.cjs');
test('#162 固定旧正式版原本の2版・サイズ・digest・schema',()=>assert.deepEqual(loadFixtures().map(v=>v.actual),expected.map(v=>v.sha256)));
test('#162 欠落/破損/入替/manifest重複/逸脱/リンク/改行変質を拒否',()=>{
 const source=path.join(__dirname,'fixtures/legacy'),dir=fs.mkdtempSync(path.join(os.tmpdir(),'otm-legacy-'));
 try{
  const reset=()=>{fs.rmSync(dir,{recursive:true,force:true});fs.cpSync(source,dir,{recursive:true});};
  const a=path.join(dir,expected[0].path),b=path.join(dir,expected[1].path),m=path.join(dir,'manifest.json');
  for(const change of [()=>fs.unlinkSync(a),()=>{const buf=fs.readFileSync(a);buf[0]^=1;fs.writeFileSync(a,buf);},()=>fs.copyFileSync(b,a),()=>fs.appendFileSync(a,' '),()=>fs.writeFileSync(m,'[]'),()=>fs.writeFileSync(m,fs.readFileSync(m,'utf8').replace('"tag":','"tag":"v1.0.0","tag":')),()=>fs.writeFileSync(m,fs.readFileSync(m,'utf8').replace('v1.0.0.html','../v1.0.0.html')),()=>{fs.unlinkSync(a);fs.symlinkSync(path.join(source,expected[0].path),a);},()=>fs.writeFileSync(a,fs.readFileSync(a,'utf8').replace(/\r?\n/g,'\r\n')),()=>fs.writeFileSync(path.join(dir,'extra'),'x')]){reset();change();assert.throws(()=>loadFixtures(dir));}
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
