'use strict';
// #145 検証結果・証跡・アップロード結果を区別する。
const fs=require('node:fs'), path=require('node:path'), assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process'), {createHash}=require('node:crypto');
const legacy=require('./legacy-fixtures.cjs');
const stages=['checkout','head','unit','legacy','release','dependencies','audit','fonts','browser'];
const status=v=>['success','failure','skipped','cancelled'].includes(v)?v:'unknown';
const sha=v=>typeof v==='string'&&/^[0-9a-f]{40}$/.test(v);
const positive=v=>typeof v==='string'&&/^[1-9][0-9]*$/.test(v);
const version=v=>typeof v==='string'&&/^[a-zA-Z0-9 ._+-]{1,100}$/.test(v)?v:null;
const digest=b=>createHash('sha256').update(b).digest('hex');
const git=(...args)=>execFileSync('git',args,{maxBuffer:32*1024*1024,stdio:['ignore','pipe','ignore']});
const attempt=fn=>{try{return fn();}catch{return null;}};
const read=p=>{const s=fs.lstatSync(p);assert(s.isFile()&&s.size>0);return fs.readFileSync(p);};
const json=p=>JSON.parse(read(p).toString('utf8'));
const object=v=>v&&typeof v==='object'&&!Array.isArray(v);
const lines=s=>s.replace(/\r\n/g,'\n').trimEnd().split('\n');
function parseTap(s){
  const a=lines(s), keys=['tests','suites','pass','fail','cancelled','skipped','todo'], i=a.length-9;
  assert.equal(a[0],'TAP version 13');assert(i>0);
  const plan=/^1\.\.([0-9]+)$/.exec(a[i]);assert(plan&&Number.isSafeInteger(+plan[1])&&+plan[1]>0);
  const counts={};
  keys.forEach((k,j)=>{
    const m=new RegExp('^# '+k+' ([0-9]+)$').exec(a[i+1+j]);
    assert(m&&Number.isSafeInteger(+m[1]));counts[k]=+m[1];
    assert.equal(a.filter(l=>new RegExp('^# '+k+'(?: |$)').test(l)).length,1);
  });
  assert(/^# duration_ms [0-9]+(?:\.[0-9]+)?$/.test(a.at(-1)));
  assert.equal(a.filter(l=>/^1\.\./.test(l)).length,1);
  const top=a.slice(0,i).filter(l=>/^(?:not )?ok \d+(?: |$)/.test(l));
  assert.equal(top.length,+plan[1]);
  // Node 24の複数ファイル実行では個別テストの通番と、ファイル単位の結果番号が混在する。
  const fileRows=new Set();let lastFile=0;
  top.forEach((l,j)=>{
    const m=/^(?:not )?ok (\d+)(?: - (.*))?$/.exec(l);assert(m);
    const number=+m[1];assert(Number.isSafeInteger(number)&&number>0&&number<=+plan[1]);
    if(/^tests\/[A-Za-z0-9_.-]+\.test\.cjs(?:\s+#.*)?$/.test(m[2]||'')){
      const file=m[2].split(' #')[0];assert(!fileRows.has(file)&&number>lastFile);fileRows.add(file);lastFile=number;
    }else assert.equal(number,j+1);
  });
  // 子階層の結果行も実数で照合する。YAML診断内の類似文字列は数えない。
  let diagnostic=null,nested=0,nestedFailures=0;
  for(const l of a.slice(1,i)){
    if(diagnostic!==null){if(l===diagnostic+'...')diagnostic=null;continue;}
    const start=/^( +)---$/.exec(l);if(start){diagnostic=start[1];continue;}
    if(/^(?: {4})+(?:not )?ok \d+(?: |$)/.test(l)){
      nested++;
      if(/^ +not ok /.test(l)||/\s#\s*(?:SKIP|TODO)\b/i.test(l))nestedFailures++;
    }
  }
  assert.equal(diagnostic,null);
  assert.equal(counts.tests+counts.suites,top.length+nested);
  assert(counts.tests>0);assert.equal(counts.tests,counts.pass+counts.fail+counts.cancelled+counts.skipped+counts.todo);
  return {...counts,topLevel:+plan[1],topFailures:top.filter(l=>l.startsWith('not ok ')||/\s#\s*(?:SKIP|TODO)\b/i.test(l)).length+nestedFailures};
}
const releaseLines=['PASS 3 assets / missing, notes, commit, digest and ZIP mismatch rejected','PASS 4 assets / missing, notes, commit, digest and ZIP mismatch rejected','PASS legacy note formats; real Git blob, two-entry ZIP, downloaded hashes, 3/4 file sets and mismatch rejection','PASS two-file plan schema and invalid input rejection','PASS strict two assets and approved candidate identity','PASS latest matching run and failed or missing run rejection','PASS real Git two-file candidate and manual byte reuse','PASS approval provenance and missing edited ambiguous revoked rejection','PASS CLI new draft only, legacy and unsafe input rejection, read-only draft verification','PASS CLI published event and manual verification, approved artifact, immutable and excluded release checks','PASS release workflow trigger, permissions, legacy retirement and terminal contract'];
function parseRelease(s){const a=lines(s);assert.deepEqual(a.filter(l=>l.startsWith('PASS')),releaseLines);assert.equal(a.at(-1),releaseLines.at(-1));return {groups:releaseLines.length};}
function parseBrowser(b,head,c){
  const converter94C=legacy.validateConversion(b,c);
  assert.equal(b.head,head);
  assert(object(b)&&sha(head)&&b.head===head&&version(b.browser));
  assert(Array.isArray(b.checks)&&b.checks.every(v=>typeof v==='string'&&v.length>0));
  for(const k of ['errors','network','csp'])assert(Array.isArray(b[k])&&b[k].every(v=>typeof v==='string'));
  assert(Array.isArray(b.dialogs)&&b.dialogs.every(v=>object(v)&&typeof v.type==='string'&&typeof v.message==='string'));
  assert(!Object.hasOwn(b,'failure')||typeof b.failure==='string');
  return {head:b.head,run:b.run,attempt:b.attempt,converter94C,browser:b.browser,groups:b.checks.length,errors:b.errors.length,network:b.network.length,csp:b.csp.length,dialogs:b.dialogs.length,failure:Object.hasOwn(b,'failure'),complete:b.checks.at(-1)==='外部通信・CSP違反・例外なし'};
}
const evidenceNames=['unit-test.txt','release-assets.txt','browser-result.json','legacy-fixture-result.json','01-welcome.png','03-sample-edit.png','04-city-edit.png','05-city-preview.png','sample-saved.json','sample.png','sample.svg','134-result.json','134-print.pdf','verification-summary.json'];
function evidence(dir,name){
  const b=read(path.join(dir,name));
  if(name.endsWith('.png'))assert(b.length>=33&&b.subarray(0,8).equals(Buffer.from('89504e470d0a1a0a','hex'))&&b.readUInt32BE(8)===13&&b.toString('ascii',12,16)==='IHDR'&&b.readUInt32BE(16)>0&&b.readUInt32BE(20)>0&&b.toString('ascii',b.length-8,b.length-4)==='IEND');
  else if(name.endsWith('.svg')){const s=b.toString('utf8').trim();assert(/^(?:<\?xml[^?]*\?>\s*)?<svg(?:\s|>)/.test(s)&&/<\/svg>$/.test(s));}
  else if(name.endsWith('.pdf'))assert(b.toString('ascii',0,5)==='%PDF-'&&/%%EOF\s*$/.test(b.toString('latin1')));
  else if(name.endsWith('.json')){const j=JSON.parse(b.toString('utf8'));assert(object(j)&&Object.keys(j).length>0);if(name==='sample-saved.json')assert.equal(j.schemaVersion,7);if(name==='verification-summary.json')assert.equal(j.schemaVersion,2);if(name==='134-result.json'){assert.equal(j.count,1);assert(typeof j.from==='string'&&typeof j.to==='string'&&Array.isArray(j.paths)&&j.paths.length>0&&Array.isArray(j.summary)&&j.summary.length===1);}}
}
function inspect(dir,name,parse){
  const p=path.join(dir,name);if(!fs.existsSync(p))return {state:'missing',value:null};
  const value=attempt(()=>parse(read(p)));return {state:value===null?'invalid':'valid',value};
}
function assess(out,proof,metadataValid,missing,c){
  const u=proof?.unit?.value,r=proof?.release?.value,b=proof?.browser?.value;
  if(!attempt(()=>{legacy.validateFixture(proof.legacy.value,c);legacy.validateConversion(b,c);return true;}))return false;
  return Boolean(metadataValid&&stages.every(id=>out[id]==='success')&&Object.values(proof).every(p=>p.state==='valid')&&u&&u.tests>0&&u.pass===u.tests&&!u.topFailures&&!u.fail&&!u.cancelled&&!u.skipped&&!u.todo&&r&&r.groups===releaseLines.length&&b&&b.complete&&b.groups>0&&!b.failure&&!b.errors&&!b.network&&!b.csp&&!b.dialogs&&!missing.length);
}
// #164: fixed current repository identity; never infer it from URLs.
const identity=Object.freeze({repo:'rma-mylab/org-transition-maker',repositoryId:'1480648367',ownerId:'235097729',serverUrl:'https://github.com'});
const validIdentity=m=>Boolean(m&&Object.keys(identity).every(k=>m[k]===identity[k]));
const envIdentity=e=>({repo:e.GITHUB_REPOSITORY,repositoryId:e.GITHUB_REPOSITORY_ID,ownerId:e.GITHUB_REPOSITORY_OWNER_ID,serverUrl:e.GITHUB_SERVER_URL});
const events=['pull_request','push','workflow_dispatch'];
function eventPR(e){
  if(e.GITHUB_EVENT_NAME==='pull_request')return positive(e.PR_NUMBER)?e.PR_NUMBER:undefined;
  if(['push','workflow_dispatch'].includes(e.GITHUB_EVENT_NAME)&&(e.PR_NUMBER===undefined||e.PR_NUMBER===''))return null;
  return undefined;
}
function metadata(e){
  const actual=attempt(()=>git('rev-parse','HEAD').toString().trim()),event=['pull_request','push','workflow_dispatch'].includes(e.GITHUB_EVENT_NAME)?e.GITHUB_EVENT_NAME:null;
  const ids=envIdentity(e), repo=validIdentity(ids)?identity.repo:null;
  const run=positive(e.GITHUB_RUN_ID)?e.GITHUB_RUN_ID:null, runAttempt=positive(e.GITHUB_RUN_ATTEMPT)?e.GITHUB_RUN_ATTEMPT:null;
  return {expected:sha(e.EXPECTED_HEAD)?e.EXPECTED_HEAD:null,actual:sha(actual)?actual:null,event,repo,repositoryId:ids.repositoryId===identity.repositoryId?identity.repositoryId:null,ownerId:ids.ownerId===identity.ownerId?identity.ownerId:null,serverUrl:ids.serverUrl===identity.serverUrl?identity.serverUrl:null,run,attempt:runAttempt,pr:eventPR(e),runUrl:repo&&run?identity.serverUrl+'/'+repo+'/actions/runs/'+run:null,runnerOS:version(e.RUNNER_OS),runnerArch:version(e.RUNNER_ARCH),node:version(process.version),npm:attempt(()=>version(execFileSync('npm',['--version'],{encoding:'utf8',stdio:['ignore','pipe','ignore']}).trim())),powershell:attempt(()=>version(execFileSync('pwsh',['--version'],{encoding:'utf8',stdio:['ignore','pipe','ignore']}).trim()))};
}
function validMeta(m){return Boolean(m&&sha(m.expected)&&m.actual===m.expected&&validIdentity(m)&&positive(m.run)&&positive(m.attempt)&&m.runUrl===identity.serverUrl+'/'+identity.repo+'/actions/runs/'+m.run&&events.includes(m.event)&&(m.event==='pull_request'?positive(m.pr):m.pr===null)&&version(m.runnerOS)&&version(m.runnerArch)&&version(m.node)&&version(m.npm));}
function report(e,dir='artifacts'){
  fs.mkdirSync(dir,{recursive:true});
  const m=metadata(e),out=Object.fromEntries(stages.map(id=>[id,status(e['OUT_'+id.toUpperCase()])]));
  const c={head:m.actual,run:m.run,attempt:m.attempt};
  const proof={unit:inspect(dir,'unit-test.txt',b=>parseTap(b.toString('utf8'))),release:inspect(dir,'release-assets.txt',b=>parseRelease(b.toString('utf8'))),legacy:inspect(dir,'legacy-fixture-result.json',b=>legacy.validateFixture(JSON.parse(b.toString('utf8')),c)),browser:inspect(dir,'browser-result.json',b=>{const p=parseBrowser(JSON.parse(b.toString('utf8')),m.actual,c);legacy.validateOutputs(dir,p,evidence);return p;})};
  const invalid=evidenceNames.filter(n=>n!=='verification-summary.json'&&!attempt(()=>{evidence(dir,n);return true;}));
  const candidate=assess(out,proof,validMeta(m),invalid,c);
  if(!validMeta(m))console.error('CI metadata identity/context mismatch');
  const error=!validMeta(m)||['unit','release','legacy','browser'].some(id=>out[id]==='success'&&proof[id].state!=='valid')||(stages.every(id=>out[id]==='success')&&!candidate);
  const result={schemaVersion:2,metadata:m,stages:out,evidence:proof,invalidOrMissing:invalid,verification:candidate?'candidate':'not-passed',report:error?'evidence-error':'generated',outsideCI:['Windows実Office','実LGWAN','物理印刷']};
  fs.writeFileSync(path.join(dir,'verification-summary.json'),JSON.stringify(result,null,2)+'\n',{flag:'wx'});
  evidence(dir,'verification-summary.json');if(candidate)evidenceNames.forEach(n=>evidence(dir,n));
  fs.appendFileSync(e.GITHUB_OUTPUT,'candidate='+candidate+'\n');if(error)process.exitCode=1;
  return result;
}
function artifact(e,prefix){
  const id=e[prefix+'_ID'],url=e[prefix+'_URL'];if(!positive(id)||!positive(e.GITHUB_RUN_ID)||!validIdentity(envIdentity(e)))return null;
  return url===identity.serverUrl+'/'+identity.repo+'/actions/runs/'+e.GITHUB_RUN_ID+'/artifacts/'+id?{id,url}:null;
}
const payload=['org-transition-maker.html','sample-city-reorg.json','verification-summary.json','README.txt'], hashName='SHA256SUMS.txt';
function verifyLight(dir){
  assert.deepEqual(fs.readdirSync(dir).sort(),[...payload,hashName].sort());
  assert.equal(read(path.join(dir,hashName)).toString('utf8'),payload.map(n=>digest(read(path.join(dir,n)))+'  '+n+'\n').join(''));
}
function candidateFor(e,r){const m=r?.metadata;return Boolean(r?.schemaVersion===2&&r.verification==='candidate'&&r.report==='generated'&&validMeta(m)&&validIdentity(envIdentity(e))&&m.event===e.GITHUB_EVENT_NAME&&m.pr===eventPR(e)&&m.actual===e.EXPECTED_HEAD&&m.run===e.GITHUB_RUN_ID&&m.attempt===e.GITHUB_RUN_ATTEMPT&&assess(r.stages,r.evidence,true,r.invalidOrMissing,{head:m.actual,run:m.run,attempt:m.attempt}));}
function prepare(e,dir='development-artifact'){
  assert(artifact(e,'DETAIL'));const r=json('artifacts/verification-summary.json');assert(candidateFor(e,r));
  const c={head:r.metadata.actual,run:r.metadata.run,attempt:r.metadata.attempt};
  assert.deepEqual(legacy.validateFixture(json('artifacts/legacy-fixture-result.json'),c),r.evidence.legacy.value);
  const b=parseBrowser(json('artifacts/browser-result.json'),c.head,c);
  assert.deepEqual(b,r.evidence.browser.value);legacy.validateOutputs('artifacts',b,evidence);
  evidenceNames.forEach(n=>evidence('artifacts',n));
  fs.mkdirSync(dir);
  for(const [src,name] of [['org-transition-maker.html',payload[0]],['samples/sample-city-reorg.json',payload[1]]]){
    const b=read(src);assert(b.equals(git('show',e.EXPECTED_HEAD+':'+src)));fs.writeFileSync(path.join(dir,name),b,{flag:'wx'});assert.equal(digest(read(path.join(dir,name))),digest(b));
  }
  assert.equal(json(path.join(dir,payload[1])).schemaVersion,7);
  fs.copyFileSync('artifacts/verification-summary.json',path.join(dir,payload[2]),fs.constants.COPYFILE_EXCL);
  const m=r.metadata;
  fs.writeFileSync(path.join(dir,payload[3]),'開発確認用・正式配布物ではありません。\nHEAD: '+m.actual+'\nrun: '+m.run+' / attempt: '+m.attempt+'\n'+m.runUrl+'\nrun completed/success と HEAD・attempt・artifact ID を最終Job Summaryで照合後、ZIPを展開してHTMLを開いてください。途中Summaryや残存ZIPは合格証明ではありません。GitHubログイン・権限・14日保持期限に注意。\n',{flag:'wx'});
  fs.writeFileSync(path.join(dir,hashName),payload.map(n=>digest(read(path.join(dir,n)))+'  '+n+'\n').join(''),{flag:'wx'});verifyLight(dir);
}
function finalState(e,r){
  const detail=artifact(e,'DETAIL'),development=artifact(e,'DEVELOPMENT'),states=Object.fromEntries(['REPORT','DETAIL','PREPARE','DEVELOPMENT'].map(k=>[k,status(e[k+'_OUT'])]));
  const candidate=attempt(()=>candidateFor(e,r))===true;
  return {ready:Boolean(candidate&&Object.values(states).every(v=>v==='success')&&detail&&development&&detail.id!==development.id),candidate,states,detail,development};
}
function summary(e){
  const r=attempt(()=>json('artifacts/verification-summary.json')),s=finalState(e,r),m=metadata(e);
  const count=(p,k)=>Number.isSafeInteger(p?.[k])&&p[k]>=0?String(p[k]):'不明';
  const u=r?.evidence?.unit?.value,b=r?.evidence?.browser?.value,p=r?.evidence?.release?.value;
  const body=['## 検証結果（正式配布ではない）','- '+(s.ready?'証跡生成まで成功候補':'非合格／未確認あり'),'- 最終合格の正本は run completed/success。対象HEAD・attempt・artifact IDを照合。途中Summary・残存ZIPだけでは合格ではない。',
    '- 期待HEAD: '+(m.expected||'不明'),'- 実HEAD: '+(m.actual||'不明'),'- run: '+(m.runUrl||'不明')+' / attempt: '+(m.attempt||'不明'),
    ...stages.map(id=>'- '+id+': '+status(r?.stages?.[id])),
    '- 関数 tests/pass/fail/cancelled/skipped/todo: '+['tests','pass','fail','cancelled','skipped','todo'].map(k=>count(u,k)).join('/'),
    '- 配布検証 成功グループ: '+count(p,'groups'),'- ブラウザ 成功グループ: '+count(b,'groups')+' / 例外・通信・CSP・dialogs: '+['errors','network','csp','dialogs'].map(k=>count(b,k)).join('/'),
    ...Object.entries(s.states).map(([k,v])=>'- '+k+': '+v),'- 詳細: '+(s.detail?s.detail.url:'欠落／未生成'),'- 軽量: '+(s.development?s.development.url:'欠落／未生成'),
    '- Windows実Office・実LGWAN・物理印刷: CI対象外／未確認',''].join('\n');
  fs.appendFileSync(e.GITHUB_STEP_SUMMARY,body);if(!s.ready)process.exitCode=1;
}
module.exports={parseTap,parseRelease,parseBrowser,assess,evidence,verifyLight,finalState,releaseLines,stages};
if(require.main===module){try{const commands={report,prepare,summary};assert(Object.hasOwn(commands,process.argv[2]));commands[process.argv[2]](process.env);}catch{console.error('CI証跡処理失敗（元ステップ・成果物を確認）');process.exitCode=1;}}
