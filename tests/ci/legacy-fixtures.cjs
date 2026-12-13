'use strict';
// #162: 旧正式版の原バイトを固定し、タグ・旧コミット・Releaseからの取得は禁止。
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {createHash}=require('node:crypto'),{execFileSync}=require('node:child_process');
const expected=Object.freeze([{"tag":"v1.0.0","path":"v1.0.0.html","size":367658,"sha256":"ff01bed85425d4693b50ef2fd081c46809f3b2712316fafdd50fa6cf8f50fc94","schemaVersion":6},{"tag":"v1.0.1","path":"v1.0.1.html","size":390129,"sha256":"b6b210ace2b6d3301ece25120c9ca7f28e47b012720f208a47c7890bb0df0ae1","schemaVersion":6}].map(Object.freeze));
const digest=b=>createHash('sha256').update(b).digest('hex');
const hex=v=>typeof v==='string'&&/^[0-9a-f]{64}$/.test(v);
const read=p=>{assert(fs.lstatSync(p).isFile());return fs.readFileSync(p);};
const manifestBytes=Buffer.from(JSON.stringify(expected,null,2)+'\n');
function loadFixtures(dir=path.resolve(__dirname,'../fixtures/legacy')){
  assert(fs.lstatSync(dir).isDirectory());
  assert.deepEqual(fs.readdirSync(dir).sort(),['manifest.json',...expected.map(v=>v.path)].sort());
  // 固定canonical manifestに原バイト一致を要求。重複キー/余分なキー/版/パスも拒否。
  assert(read(path.join(dir,'manifest.json')).equals(manifestBytes),'manifest mismatch');
  return expected.map(v=>{
    const bytes=read(path.join(dir,v.path)),actual=digest(bytes);
    assert(bytes.length===v.size&&actual===v.sha256,'legacy fixture mismatch: '+v.tag);
    const html=bytes.toString('utf8');
    assert.equal(html.match(/const APP_VERSION = '([^']+)';/)?.[1],v.tag.slice(1));
    assert.equal(html.match(/const SCHEMA_VERSION = (\d+);/)?.[1],String(v.schemaVersion));
    return {...v,bytes,actual};
  });
}
function context(e){return {head:e.EXPECTED_HEAD,run:e.GITHUB_RUN_ID,attempt:e.GITHUB_RUN_ATTEMPT};}
function validContext(c){return Boolean(c&&typeof c.head==='string'&&/^[0-9a-f]{40}$/.test(c.head)&&['run','attempt'].every(k=>typeof c[k]==='string'&&/^[1-9]\d*$/.test(c[k])));}
function sameContext(a,b){return validContext(a)&&validContext(b)&&['head','run','attempt'].every(k=>a[k]===b[k]);}
function records(){return expected.map(v=>({tag:v.tag,expected:v.sha256,actual:v.sha256,size:v.size,success:true}));}
function fixtureProof(c){return {...c,success:true,versions:records()};}
function validateFixture(p,c){assert(sameContext(p,c)&&p.success===true);assert.deepEqual(p.versions,records());return p;}
function outputSpec(tag){
  const p='94-c-'+tag+'-';
  const out=Object.fromEntries(['old','warning-old','reject-old'].map(x=>[p+x+'.json',6]));
  for(const x of ['new','resaved','warning-new'])out[p+x+'.json']=7;
  for(const x of ['old','new'])out[p+x+'.csv']='csv';
  for(const x of ['normal','warning','reject','main'])out[p+x+'.png']='png';
  if(tag==='v1.0.1')Object.assign(out,{'95-converted-hidden-work.json':7,'95-converted-hidden-work.csv':'csv','95-converted-hidden-work.png':'png'});
  return out;
}
function outputHashes(dir,tag,check){
  return Object.fromEntries(Object.entries(outputSpec(tag)).map(([name,type])=>{
    const bytes=read(path.join(dir,name));assert(bytes.length>0);
    if(typeof type==='number'){const data=JSON.parse(bytes.toString('utf8'));assert.equal(data.schemaVersion,type);}
    else if(type==='csv'){const s=bytes.toString('utf8').trim();assert(s.includes(',')&&s.split(/\r?\n/).length>1);}
    else if(check)check(dir,name);
    return [name,digest(bytes)];
  }));
}
function validateConversion(p,c){
  assert(sameContext(p,c)&&Array.isArray(p.converter94C)&&p.converter94C.length===expected.length);
  for(const v of expected){
    const rows=p.converter94C.filter(x=>x?.tag===v.tag);assert.equal(rows.length,1);
    const row=rows[0];assert(row.complete===true&&row.fixtureSha256===v.sha256&&row.operation95===(v.tag==='v1.0.1'));
    assert(hex(row.oldHash)&&hex(row.outputHash)&&row.outputs&&typeof row.outputs==='object'&&!Array.isArray(row.outputs));
    assert.deepEqual(Object.keys(row.outputs).sort(),Object.keys(outputSpec(v.tag)).sort());
    assert(Object.values(row.outputs).every(hex));
    assert.equal(row.oldHash,row.outputs['94-c-'+v.tag+'-old.json']);
    assert.equal(row.outputHash,row.outputs['94-c-'+v.tag+'-new.json']);
  }
  return p.converter94C.map(({tag,complete,fixtureSha256,operation95,oldHash,outputHash,outputs})=>({tag,complete,fixtureSha256,operation95,oldHash,outputHash,outputs}));
}
function validateOutputs(dir,p,check){
  for(const row of p.converter94C)assert.deepEqual(outputHashes(dir,row.tag,check),row.outputs);
}
function run(e){
  const dir=path.resolve('artifacts');fs.mkdirSync(dir,{recursive:true});
  const c=context(e);let result={...c,success:false,versions:[]};
  try{
    assert(validContext(c));
    const git=(...args)=>execFileSync('git',args,{encoding:'utf8'}).trim();
    assert.equal(git('rev-parse','HEAD'),c.head);
    assert.equal(git('tag','--list','v1.0.0','v1.0.1'),'','旧タグのlocal refsが存在');
    console.log('旧2タグのlocal refsなし。取得せずfixtureを照合。');
    result={...c,success:true,versions:loadFixtures().map(v=>({tag:v.tag,expected:v.sha256,actual:v.actual,size:v.bytes.length,success:true}))};
  }finally{fs.writeFileSync(path.join(dir,'legacy-fixture-result.json'),JSON.stringify(result,null,2)+'\n',{flag:'wx'});}
}
module.exports={expected,loadFixtures,digest,context,sameContext,fixtureProof,validateFixture,outputSpec,outputHashes,validateConversion,validateOutputs};
if(require.main===module){try{run(process.env);}catch(e){console.error('旧fixture検証失敗:',e.message);process.exitCode=1;}}
