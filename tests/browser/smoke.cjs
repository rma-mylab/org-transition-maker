// #68 配布HTMLを変更せず実ブラウザで主要操作を確認する。
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright-core');
const root = path.resolve(__dirname, '../..');
const out = path.join(root, 'artifacts');
const report = { head: process.env.EXPECTED_HEAD || null, checks: [], errors: [], network: [], csp: [], dialogs: [] };
const pass = name => { report.checks.push(name); console.log('PASS', name); };
async function main() {
  await fs.mkdir(out, { recursive: true });
  assert(process.env.BROWSER_BIN, 'BROWSER_BIN が必要');
  const releaseHtml = await fs.readFile(path.join(root, 'org-transition-maker.html'), 'utf8');
  const versionMatch = releaseHtml.match(/const APP_VERSION = '(\d+\.\d+\.\d+(?:-[\w.]+)?)';/);
  assert(versionMatch, 'APP_VERSION が必要');
  const appVersion = versionMatch[1];
  assert.equal(releaseHtml.match(/^  Version (\d+\.\d+\.\d+(?:-[\w.]+)?)$/m)?.[1], appVersion, 'HTML冒頭とAPP_VERSIONの一致');
  const browser = await chromium.launch({ executablePath: process.env.BROWSER_BIN, headless: true });
  let page;
  try {
    report.browser = browser.version();
    const context = await browser.newContext({ offline: true, viewport: { width: 1440, height: 900 }, acceptDownloads: true });
    await context.addInitScript(() => {
      window.__ciCsp = [];
      if(location.pathname.endsWith('/org-transition-json-converter.html')){
        window.__converterStorageReads=0;
        for(const key of ['localStorage','sessionStorage'])Object.defineProperty(window,key,{get(){window.__converterStorageReads++;throw Error('変換HTMLの保存領域アクセス');}});
      }
      addEventListener('securitypolicyviolation', e => window.__ciCsp.push(e.violatedDirective + ': ' + e.blockedURI));
    });
    await context.route(/^https?:/i, route => route.abort());
    context.on('request', req => { if (/^(https?|wss?):/i.test(req.url())) report.network.push(req.url()); });
    page = await context.newPage();
    page.on('websocket', ws => report.network.push(ws.url()));
    page.on('pageerror', e => report.errors.push(e.message));
    page.on('console', msg => { if (msg.type() === 'error') report.errors.push(msg.text()); });
    page.on('dialog', async d => {
      report.dialogs.push({ type: d.type(), message: d.message() });
      report.errors.push('予期しないネイティブダイアログ: ' + d.message()); await d.dismiss();
    });
    page.setDefaultTimeout(15000);
    const click = s => page.locator(s).click();
    const value = () => page.locator('#titleInput').inputValue();
    const loadJson = async file => {
      const needsConfirm=await page.evaluate(()=>!!(state.current.length||state.revised.length||dirty||undoStack.length||redoStack.length));
      await page.locator('#fileInput').setInputFiles(file);
      if(needsConfirm)await page.locator('#actionChoices [data-choice="apply"]').click();
    };
    const snapshot = () => page.evaluate(() => JSON.parse(JSON.stringify(state)));
    const openGroup=async id=>{
      const group=page.locator('#'+id);
      if(await group.count()&&!await group.evaluate(el=>el.open))await click('#'+id+'Summary');
    };
    const menu = async (m, s) => {
      await click('[data-menu="' + m + '"]');
      if(s==='#btnCopy'||s==='#btnNextCurrent')await openGroup('menuHandover');
      await click(s);
      if(s==='#btnPrint'&&await page.locator('#actionDlg[open] [data-choice="print"]').count()){
        assert((await page.locator('#actionSummary').innerText()).includes('従来の経路'));
        report.accessFallbackPrint=(report.accessFallbackPrint||0)+1;
        await page.locator('#actionDlg[open] [data-choice="print"]').click();
      }
    };
    const snap = async name => {
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({ path: path.join(out, name + '.png'), animations: 'disabled' });
    };
    const download = async (m, s, name) => {
      const [d] = await Promise.all([page.waitForEvent('download'), menu(m, s)]);
      await d.saveAs(path.join(out, name));
      assert.equal(await d.failure(), null);
      return fs.readFile(path.join(out, name));
    };
    const assertDiagram = async () => {
      await page.locator('#diagram').waitFor({ state: 'visible' });
      const b = await page.locator('#diagram').boundingBox();
      assert(b && b.width > 100 && b.height > 100);
      assert(await page.locator('#diagram text').count() > 0);
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'ページ全体の横溢れ');
    };
    await page.goto(pathToFileURL(path.join(root, 'org-transition-maker.html')).href);
    await page.locator('#newProjectDlg[open]').waitFor();
    // #94-A：新モデルの関数基盤を実際のfile://環境でも確認。実UIへの接続・操作確認とは区別する。
    const quality7=await fs.readFile(path.join(root,'samples/sample-schema7-quality.json'),'utf8');
    const foundation7=await page.evaluate(raw=>{
      const before=JSON.stringify(state),oldData=localStorage.getItem(STORE_KEY),oldPref=localStorage.getItem(AUTOSAVE_KEY);
      const q=schema7Parse(raw),I=schema7Index(q),layout=schema7LayoutUnits(q,4,I),copy=schema7PlanCopy(q),blank=schema7Blank();
      const copyI=schema7Validate(copy),analysis=schema7Analyze(q),keys=schema7StorageKeys(location.pathname);
      let rejected=false;try{schema7Parse(JSON.stringify({...state,schemaVersion:6}));}catch(e){rejected=true;}
      return {valid:blank.schemaVersion===7&&blank.diagramId!==q.diagramId&&copyI.size>0,
        direct:layout.owner.get('c_direct')?.directOnly===true,columns:schema7LayoutColumns(q,I).layers,
        clean:!analysis.leaks.length&&!analysis.orphans.length,rejected,
        keys:keys.data===STORE_KEY&&keys.autosave===AUTOSAVE_KEY,
        unchanged:before===JSON.stringify(state)&&oldData===localStorage.getItem(STORE_KEY)&&oldPref===localStorage.getItem(AUTOSAVE_KEY)};
    },quality7);
    assert.deepEqual(foundation7,{valid:true,direct:true,columns:[1,2,3,4,5],clean:true,rejected:true,keys:true,unchanged:true});
    pass('#94-A 新モデル関数基盤・実ブラウザのID発行と品質見本');
    for (const id of ['welcomeTutorial', 'projectSample', 'projectBlank']) assert(await page.locator('#' + id).isVisible());
    assert.equal(await page.locator('#projectVersion').innerText(),'Version '+appVersion);
    await snap('01-welcome');
    await click('#welcomeTutorial');
    await page.locator('#tutorial').waitFor({ state: 'visible' });
    await snap('02-tutorial');
    await click('#tutorialNext');
    await click('#tutorialEnd');
    assert(!(await page.locator('#tutorial').isVisible()));
    await assertDiagram();
    await snap('03-sample-edit');
    pass('初回案内・チュートリアル・内蔵見本');
    const original = await value();
    await page.locator('#titleInput').fill('【架空】CI確認');
    await page.locator('#titleInput').press('Tab');
    assert.equal((await snapshot()).meta.title, '【架空】CI確認');
    await click('#btnUndo'); assert.equal(await value(), original);
    await click('#btnRedo'); assert.equal(await value(), '【架空】CI確認');
    pass('タイトル編集・Undo/Redo');
    const before = await snapshot();
    const source = before.current[0].children[0].children[0].children.find(t => t.text === '公印の管理');
    const target = before.revised[0].children[0].children[1].children[0];
    assert(source && target);
    await click('#btnLink');
    await click('#diagram .hitrow[data-id="' + source.id + '"]');
    await click('#diagram .hitrow[data-id="' + target.id + '"]');
    if (await page.locator('#btnLinkGo').isVisible()) await click('#btnLinkGo');
    if(await page.locator('#actionDlg[open]').isVisible())await click('#actionChoices [data-choice="delete"]');
    await page.waitForFunction(({ from, to }) => state.links.some(l => l.fromId === from && l.toId === to), { from: source.id, to: target.id });
    const after = await snapshot();
    assert(after.links.length > before.links.length);
    await click('#btnUndo'); assert.deepEqual(await snapshot(), before);
    await click('#btnRedo'); assert.deepEqual(await snapshot(), after);
    pass('業務紐づけ・Undo/Redo');
    const json = await download('mFile', '#btnSave', 'sample-saved.json');
    assert.deepEqual(JSON.parse(json), after);
    await loadJson(path.join(root, 'samples/sample-city-reorg.json'));
    await page.waitForFunction(() => document.querySelector('#titleInput').value.includes('サンプル市'));
    await assertDiagram();
    await snap('04-city-edit');
    await click('#segPreview');
    await assertDiagram();
    await snap('05-city-preview');
    await click('#segEdit');
    await loadJson(path.join(out, 'sample-saved.json'));
    await page.waitForFunction(() => document.querySelector('#titleInput').value === '【架空】CI確認');
    assert.deepEqual(await snapshot(), after);
    pass('JSON保存・都市サンプル読込・プレビュー・再読込');
    const svg = (await download('mExport', '#btnSvg', 'sample.svg')).toString('utf8');
    assert(svg.includes('<svg') && svg.includes('公印の管理'));
    assert(!/data-kind=|context-add|linkhit|tutorial-target/.test(svg));
    const png = await download('mExport', '#btnPng', 'sample.png');
    assert.equal(png.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
    assert(png.readUInt32BE(16) > 100 && png.readUInt32BE(20) > 100);
    report.pngSize = [png.readUInt32BE(16), png.readUInt32BE(20)];
    assert.deepEqual(await snapshot(), after);
    pass('PNG/SVG実ダウンロード・保存状態不変');

    // #71・#73: 架空データで実ブラウザの詳細描画と保存・再読込を確認する。
    const detailCase = await page.evaluate(() => {
      const s=defaultState();
      const add=(side,name)=>{
        const d=mkNode(2,name+'部'),sec=mkNode(3,name+'課'),team=mkNode(4,name+'係');
        sec.children.push(team);d.children.push(sec);s[side].push(d);return team;
      };
      const c=add('current','現行架空'),r=add('revised','改正後架空');
      const p=mkTask('CI詳細移管');p.details=[mkDetail('CI受付'),mkDetail('CI保存')];c.children.push(p);
      s.meta.title='【架空】詳細移管CI';
      setState(s);renderAll();
      performLink({type:'detail',id:p.details[0].id},'team',r.id);
      const q=buildIndex().get(r.id).node.children[0];
      return {sourceTeam:c.id,team:r.id,parent:q.id,detail:q.details[0].id};
    });
    const detailBefore=await snapshot();
    const detailJson=await download('mFile','#btnSave','detail-saved.json');
    assert.deepEqual(JSON.parse(detailJson),detailBefore);
    await page.evaluate(()=>{setState(defaultState());renderAll();});
    assert.equal(await page.evaluate(id=>buildIndex().has(id),detailCase.parent),false);
    await loadJson(path.join(out,'detail-saved.json'));
    await page.waitForFunction(id=>buildIndex().get(id)?.node.autoDetailParent===true,detailCase.parent);
    assert.deepEqual(await snapshot(),detailBefore);
    await page.evaluate(({detail})=>{removeTasks([detail]);commit();},detailCase);
    assert.equal(await page.evaluate(id=>buildIndex().has(id),detailCase.parent),false);
    assert.equal(await page.locator('#diagram .hitrow[data-id="'+detailCase.parent+'"]').count(),0);
    await click('#btnUndo');assert.deepEqual(await snapshot(),detailBefore);
    await click('#btnRedo');assert.equal(await page.evaluate(id=>buildIndex().has(id),detailCase.parent),false);
    await click('#btnUndo');
    await page.evaluate(({detail})=>renameValue(detail,'CI受付（改正後）'),detailCase);
    await click('#renameSource');
    await page.evaluate(({sourceTeam,team})=>performLink({type:'team',id:sourceTeam},'team',team),detailCase);
    const detailResult=await page.evaluate(({parent,detail,team})=>{
      const I=buildIndex(),q=I.get(parent).node;
      return {parents:I.get(team).node.children.length,ids:q.details.map(v=>v.id),kept:q.details[0].id===detail,checks:runChecks()};
    },detailCase);
    assert.equal(detailResult.parents,1);
    assert.equal(detailResult.ids.length,2);
    assert(detailResult.kept);
    assert.deepEqual(detailResult.checks,{leaks:[],orphans:[]});
    for(const id of detailResult.ids)assert.equal(await page.locator('#diagram .hitrow[data-id="'+id+'"]').count(),1);
    await snap('07-detail-transfer');
    const detailSvg=(await download('mExport','#btnSvg','detail.svg')).toString('utf8');
    assert(detailSvg.includes('CI受付（改正後）')&&detailSvg.includes('CI保存'));
    const detailPng=await download('mExport','#btnPng','detail.png');
    assert.equal(detailPng.subarray(0,8).toString('hex'),'89504e470d0a1a0a');
    pass('詳細移管・自動生成親削除・保存再読込・Undo/Redo・係単位再利用・SVG/PNG');
    // #70・#72: 密集した架空の係で実ポインターと編集UIを確認。
    const ids=await page.evaluate(()=>{
      const s=defaultState();
      const add=(side,name)=>{
        const d=mkNode(2,name+'部'),sec=mkNode(3,name+'課'),team=mkNode(4,name+'係');
        sec.children.push(team);d.children.push(sec);s[side].push(d);return team;
      };
      const c=add('current','左架空'),r=add('revised','右架空');
      const a=mkTask('CI移管'),b=mkTask('CI同名'),p=mkTask('CI親'),q=mkTask('CI親');
      p.details=[mkDetail('CI詳細')];q.details=[mkDetail('CI詳細')];
      const dst=mkTask('CI同名');dst.originId=b.id;q.details[0].originId=p.details[0].id;
      c.children.push(a,b,p);r.children.push(dst,q,...Array.from({length:8},(_,i)=>mkTask('CI業務'+i)));
      s.meta.title='【架空】編集操作CI';setState(s);renderAll();setZoom(.65);
      return {a:a.id,b:b.id,dst:dst.id,p:p.id,q:q.id,d:p.details[0].id,e:q.details[0].id,team:r.id};
    });
    const rect=(kind,id)=>page.locator('#diagram rect[data-kind="'+kind+'"][data-id="'+id+'"]:not(.hitpad)');
    const point=async l=>{const b=await l.boundingBox();assert(b);return {x:b.x+b.width/2,y:b.y+b.height/2};};
    const drag=async (source,dest,check,cancel=false)=>{
      const a=await point(source),b=typeof dest==='function'?await dest():await point(dest);
      await page.mouse.move(a.x,a.y);await page.mouse.down();await page.mouse.move(b.x,b.y,{steps:10});
      await check();if(cancel)await page.keyboard.press('Escape');await page.mouse.up();
      assert(await page.locator('#dropHint').isHidden());
    };
    const dragBefore=await snapshot();
    const assertDropToast=async(operation,words)=>{
      const hint=page.locator('#dropHint');
      assert(await hint.isVisible());
      assert.equal(await hint.getAttribute('data-operation'),operation);
      assert((await page.locator('#dropHintTitle').innerText()).includes(words));
      assert((await page.locator('#dropHintHelp').innerText()).length>0);
      const css=await hint.evaluate(el=>{
        const title=el.querySelector('#dropHintTitle'),icon=el.querySelector('.drop-icon-'+el.dataset.operation);
        const r=el.getBoundingClientRect(),stage=el.parentElement.getBoundingClientRect();
        return {font:parseFloat(getComputedStyle(title).fontSize),border:parseFloat(getComputedStyle(el).borderTopWidth),
          pointer:getComputedStyle(el).pointerEvents,shadow:getComputedStyle(el).boxShadow,
          icon:getComputedStyle(icon).display,inside:r.left>=stage.left&&r.right<=stage.right};
      });
      assert(css.font>=20&&css.border>=3&&css.pointer==='none'&&css.shadow!=='none'&&css.icon!=='none'&&css.inside);
    };
    await drag(rect('task',ids.a),rect('task',ids.dst),async()=>{
      await assertDropToast('row','紐づけ');
      assert(await rect('task',ids.dst).evaluate(el=>el.classList.contains('drop-target')));
      await snap('08-drop-row');
    });
    assert(await page.evaluate(({a,dst})=>state.links.some(l=>l.fromId===a&&l.toId===dst),ids));
    await click('#btnUndo');assert.deepEqual(await snapshot(),dragBefore);
    await drag(rect('task',ids.a),rect('task',ids.e),async()=>{
      await assertDropToast('row','詳細');
      await snap('09-drop-detail');
    });
    assert(await page.evaluate(({a,e})=>state.links.some(l=>l.fromId===a&&l.toId===e),ids));
    await click('#btnUndo');assert.deepEqual(await snapshot(),dragBefore);
    // 同じ行の中央ではなく、箱の内側の外周に狙いを移しても係になる。
    const rail=async()=>{
      const box=await rect('taskbox',ids.team).boundingBox(),row=await rect('task',ids.dst).boundingBox();
      assert(box&&row);return {x:box.x+4,y:row.y+row.height/2};
    };
    await drag(rect('task',ids.a),rail,async()=>{
      await assertDropToast('team','へ移管');
      assert.equal(await page.locator('#dropHintHelp').innerText(),'ここにドロップすると係へ移管します');
      assert(await rect('taskbox',ids.team).evaluate(el=>el.classList.contains('drop-target')));
      assert(!(await rect('task',ids.dst).evaluate(el=>el.classList.contains('drop-target'))));
      await snap('12-drop-rail');
    },true);
    assert.deepEqual(await snapshot(),dragBefore);
    await drag(rect('task',ids.a),rect('node',ids.team),async()=>{
      await assertDropToast('team','へ移管');
      assert(await rect('node',ids.team).evaluate(el=>el.classList.contains('drop-target')));
      assert(await rect('taskbox',ids.team).evaluate(el=>el.classList.contains('drop-target')));
      assert(!/drop-target|dropHint|drop-team/.test(await page.evaluate(()=>buildSvg('export').svg)));
      await snap('10-drop-team');
    });
    assert(await page.evaluate(({a,team})=>state.links.some(l=>l.fromId===a&&buildIndex().get(l.toId)?.organization.id===team),ids));
    await click('#btnUndo');assert.deepEqual(await snapshot(),dragBefore);
    // 何もない位置に移動した時も案内を切り替え、ドロップしてもデータを変えない。
    const empty=async()=>{
      const b=await page.locator('#canvasWrap').boundingBox();assert(b);
      return {x:b.x+6,y:b.y+6};
    };
    await drag(rect('task',ids.a),empty,async()=>{
      await assertDropToast('invalid','ここにはドロップできません');
      await snap('13-drop-invalid');
    });
    assert.deepEqual(await snapshot(),dragBefore);
    pass('#70 係・業務・詳細・無効領域のトースト、ドラッグ判定、確定、キャンセル、Undo、出力分離');
    const names=()=>page.evaluate(({b,dst,d,e})=>[b,dst,d,e].map(id=>buildIndex().get(id).node.text),ids);
    await rect('task',ids.b).dblclick();
    await page.locator('#inlineName').fill('CI双方変更');
    assert(await page.locator('#renameDlg').isHidden());
    // 実IMEの代用としてcompositionイベントと変換中Enterの抑止を確認。
    await page.locator('#inlineName').dispatchEvent('compositionstart');
    await page.locator('#inlineName').press('Enter');
    assert(await page.locator('#renameDlg').isHidden());
    assert(await page.locator('#inlineName').isVisible());
    assert.deepEqual(await snapshot(),dragBefore);
    await page.locator('#inlineName').dispatchEvent('compositionend');
    await page.locator('#inlineName').press('Enter');
    await page.locator('#renameDlg[open]').waitFor();
    assert.deepEqual(await snapshot(),dragBefore);
    await snap('11-rename-choice');
    await click('#renameBoth');assert.deepEqual((await names()).slice(0,2),['CI双方変更','CI双方変更']);
    await click('#btnUndo');assert.deepEqual(await snapshot(),dragBefore);
    await click('#btnRedo');assert.deepEqual((await names()).slice(0,2),['CI双方変更','CI双方変更']);
    await click('#btnUndo');
    await rect('task',ids.e).click();
    const field=page.locator('#panel textarea[data-field=text]');
    await field.fill('CI変更元のみ');await field.press('Tab');
    await page.locator('#renameDlg[open]').waitFor();await click('#renameCancel');
    assert.deepEqual(await snapshot(),dragBefore);
    await field.fill('CI変更元のみ');await field.press('Tab');await click('#renameSource');
    assert.deepEqual((await names()).slice(2),['CI詳細','CI変更元のみ']);
    const renamed=await snapshot();
    const saved=await download('mFile','#btnSave','interaction-saved.json');
    assert.deepEqual(JSON.parse(saved),renamed);
    await loadJson(path.join(out,'interaction-saved.json'));
    await page.waitForFunction(({e})=>buildIndex().get(e)?.node.text==='CI変更元のみ',ids);
    assert.deepEqual(await snapshot(),renamed);
    // 異名は確認せず変更元のみ。一覧編集のEnterは双方変更と次行追加を単一履歴にする。
    await rect('task',ids.e).dblclick();
    await page.locator('#inlineName').fill('CI異名の再変更');await page.locator('#inlineName').press('Enter');
    assert(await page.locator('#renameDlg').isHidden());
    assert.deepEqual((await names()).slice(2),['CI詳細','CI異名の再変更']);
    await click('#btnUndo');assert.deepEqual(await snapshot(),renamed);
    await rect('node',ids.team).click();
    const listInput=page.locator('[data-task-input="'+ids.dst+'"]');
    await listInput.fill('CI一覧で双方');await listInput.press('Enter');
    await page.locator('#renameDlg[open]').waitFor();await click('#renameBoth');
    assert.deepEqual((await names()).slice(0,2),['CI一覧で双方','CI一覧で双方']);
    await click('#btnUndo');assert.deepEqual(await snapshot(),renamed);
    pass('#72 直接編集・パネル・一覧Enter・双方／変更元のみ／キャンセル・異名・模擬IME・Undo/Redo・JSON');
    // #76・#77: 実ブラウザで3択と残存コピーの原子的な確定、識別情報を確認。
    const choiceCase=await page.evaluate(()=>{
      const s=defaultState();
      const add=(side,name)=>{const d=mkNode(2,name+'部'),c=mkNode(3,name+'課'),t=mkNode(4,name+'係');c.children.push(t);d.children.push(c);s[side].push(d);return t;};
      const a=add('current','移管元'),b=add('revised','移管先'),old=add('revised','残存');
      a.children=[mkTask('業務A'),mkTask('業務B')];a.children[1].details=[mkDetail('受付'),mkDetail('保管')];
      old.children=a.children.map(k=>cloneTask(k,true));
      setState(s);renderAll();addNote(old.children[0].id);addNote(old.children[1].details[0].id);
      return {ids:a.children.map(k=>k.id),to:b.id,oldTeam:old.id,old:old.children.flatMap(k=>[k.id,...detailsOf(k).map(d=>d.id)])};
    });
    const choiceBefore=await snapshot(),historyBefore=await page.evaluate(()=>JSON.stringify([undoStack,redoStack,lastSnap,localStorage.getItem(STORE_KEY)]));
    const startChoice=()=>page.evaluate(c=>performMulti(c.ids,'team',c.to),choiceCase);
    await startChoice();await page.locator('#actionDlg[open]').waitFor();
    assert.equal(await page.evaluate(()=>document.activeElement.dataset.choice),'cancel');
    await snap('14-transfer-choice');await startChoice();await page.keyboard.press('Control+z');
    const undoRect=await page.locator('#btnUndo').boundingBox();await page.mouse.click(undoRect.x+undoRect.width/2,undoRect.y+undoRect.height/2);
    assert(await page.locator('#actionDlg[open]').isVisible());
    assert.deepEqual(await snapshot(),choiceBefore);
    await page.keyboard.press('Escape');assert.deepEqual(await snapshot(),choiceBefore);
    assert.equal(await page.evaluate(()=>JSON.stringify([undoStack,redoStack,lastSnap,localStorage.getItem(STORE_KEY)])),historyBefore);
    await startChoice();await click('#actionChoices [data-choice="rows"]');
    await page.locator('#actionDlg[open]').waitFor();
    assert.deepEqual(await snapshot(),choiceBefore);await snap('15-leftover-choice');
    assert.equal(await page.evaluate(()=>document.activeElement.dataset.choice),'keep');
    await click('#actionClose');
    assert(await page.evaluate(c=>c.old.every(id=>buildIndex().has(id))&&state.links.length===3&&state.notes.length===2,choiceCase));
    await click('#btnUndo');assert.deepEqual(await snapshot(),choiceBefore);
    await startChoice();await click('#actionChoices [data-choice="team"]');
    await page.locator('#actionDlg[open]').waitFor();assert.deepEqual(await snapshot(),choiceBefore);
    await click('#actionChoices [data-choice="delete"]');
    assert(await page.evaluate(c=>c.old.every(id=>!buildIndex().has(id))&&state.links.length===1&&state.links[0].relation==='coverage'&&!state.notes.length,choiceCase));
    const moved=await snapshot();await click('#btnUndo');assert.deepEqual(await snapshot(),choiceBefore);await click('#btnRedo');assert.deepEqual(await snapshot(),moved);
    await click('#btnUndo');await page.evaluate(()=>copyToRevised());await page.locator('#actionDlg[open]').waitFor();
    await page.keyboard.press('Escape');assert.deepEqual(await snapshot(),choiceBefore);
    const apply=()=>click('#actionChoices [data-choice="apply"]');
    await page.evaluate(()=>copyToRevised());await apply();
    assert.notDeepEqual(await snapshot(),choiceBefore);await click('#btnUndo');assert.deepEqual(await snapshot(),choiceBefore);
    await page.evaluate(c=>bulkDelete(c.ids),choiceCase);await page.keyboard.press('Escape');assert.deepEqual(await snapshot(),choiceBefore);
    await page.evaluate(c=>bulkDelete(c.ids),choiceCase);await apply();
    assert(await page.evaluate(c=>c.ids.every(id=>!buildIndex().has(id)),choiceCase));await click('#btnUndo');assert.deepEqual(await snapshot(),choiceBefore);
    await page.evaluate(c=>deleteNode(buildIndex().get(c.oldTeam)),choiceCase);await page.keyboard.press('Escape');assert.deepEqual(await snapshot(),choiceBefore);
    await page.evaluate(c=>deleteNode(buildIndex().get(c.oldTeam)),choiceCase);await apply();
    assert(await page.evaluate(c=>!buildIndex().has(c.oldTeam)&&!state.notes.length,choiceCase));await click('#btnUndo');assert.deepEqual(await snapshot(),choiceBefore);
    for(const side of ['current','revised']){
      await page.evaluate(side=>openImport(false,side),side);
      await page.locator('#impText').fill('L1,L2,L3,L4,L5,L6,状態\n,CI取込部,CI課,CI係,CI業務,,通常');
      await click('#impRun');await page.keyboard.press('Escape');assert.deepEqual(await snapshot(),choiceBefore);
      assert(await page.locator('#importDlg').isVisible());await click('#impRun');await apply();
      if(side==='current')await click('#actionChoices [data-choice="none"]');
      assert((await snapshot())[side][0].name==='CI取込部');await click('#btnUndo');assert.deepEqual(await snapshot(),choiceBefore);
    }
    await page.evaluate(()=>optimizeOrder());await page.locator('#actionDlg[open]').waitFor();
    assert((await page.locator('#actionTitle').innerText()).includes('自動整列'));await click('#actionClose');assert.deepEqual(await snapshot(),choiceBefore);
    pass('#76 削除・改正後コピー・左右取り込み上書きの確定／取消・自動整列通知・背後操作と連続実行の抑止');
    await menu('mFile','#btnNew');assert.equal(await page.locator('#projectVersion').innerText(),'Version '+appVersion);await click('#projectBlank');assert.equal(await page.locator('#projectPreset').inputValue(),'standard');await page.locator('#projectPreset').selectOption('budget');assert((await page.locator('#projectPresetPreview').innerText()).includes('款'));await click('#projectPresetBack');await click('#projectBlank');assert.equal(await page.locator('#projectPreset').inputValue(),'standard');await page.locator('#projectPreset').selectOption('division');await click('#projectPresetCreate');await page.locator('#actionDlg[open]').waitFor();await page.keyboard.press('Escape');assert.equal(await page.locator('#projectPreset').inputValue(),'division');assert(await page.locator('#projectPresetCreate').evaluate(el=>el===document.activeElement));
    assert(await page.locator('#newProjectDlg').isVisible());await click('#projectCancel');assert.deepEqual(await snapshot(),choiceBefore);
    await menu('mFile','#btnTutorial');await page.locator('#actionDlg[open]').waitFor();await page.keyboard.press('Escape');assert.deepEqual(await snapshot(),choiceBefore);
    await menu('mFile','#btnClearStore');await page.locator('#actionDlg[open]').waitFor();await page.keyboard.press('Escape');
    assert.deepEqual(await snapshot(),choiceBefore);
    await page.locator('#fileInput').setInputFiles({name:'invalid.json',mimeType:'application/json',buffer:Buffer.from('not JSON')});
    await page.locator('#actionDlg[open]').waitFor();await snap('16-json-warning');await click('#actionChoices [data-choice="close"]');
    assert.deepEqual(await snapshot(),choiceBefore);
    // #97 正規JSONの置換中止と履歴・ブラウザ保存の不変性。
    const history97=()=>page.evaluate(()=>JSON.stringify([state,undoStack,redoStack,lastSnap,localStorage.getItem(STORE_KEY)]));
    const before97=await history97();
    await page.locator('#fileInput').setInputFiles(path.join(out,'sample-saved.json'));
    await page.locator('#actionDlg[open]').waitFor();
    await page.keyboard.press('Escape');assert.equal(await history97(),before97);
    const broken97=await snapshot();broken97.current[0].children=null;
    await page.locator('#fileInput').setInputFiles({name:'invalid-structure.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(broken97))});
    await page.locator('#actionChoices [data-choice="close"]').click();assert.equal(await history97(),before97);
    const storage97=await page.evaluate(()=>{
      const oldSet=Storage.prototype.setItem,oldRemove=Storage.prototype.removeItem;
      try{
        Storage.prototype.setItem=function(k,v){if(k===STORE_KEY)throw Error('試験');return oldSet.call(this,k,v);};
        const failed=persist()===false&&storageWarning.includes('自動保存できません');
        Storage.prototype.setItem=oldSet;
        const recovered=persist()===true&&!storageWarning;
        Storage.prototype.removeItem=function(k){if(k===STORE_KEY)throw Error('試験');return oldRemove.call(this,k);};
        const clearFailed=disableAutosave()===false&&storageWarning.includes('消去できません')&&localStorage.getItem(STORE_KEY)!==null;
        return {failed,recovered,clearFailed};
      }finally{Storage.prototype.setItem=oldSet;Storage.prototype.removeItem=oldRemove;ui.autosave=true;localStorage.setItem(AUTOSAVE_KEY,'1');persist();renderToolbar();}
    });
    assert.deepEqual(storage97,{failed:true,recovered:true,clearFailed:true});
    pass('#97 JSON置換取消・異常入力・履歴保持・自動保存と消去の失敗通知');
    assert.equal(await page.locator('#toolbarVersion').innerText(),'v'+appVersion);
    await click('[data-menu="mFile"]');assert.equal(await page.locator('#fileVersion').innerText(),'アプリのバージョン：'+appVersion);await snap('17-file-version');await page.keyboard.press('Escape');
    await page.evaluate(()=>{ui.selected=null;ui.multi=[];setPanelOpen(true);renderPanel();});
    const about=page.locator('.app-about');await about.locator('..').evaluate(el=>{const d=el.closest('details');if(d)d.open=true;});
    assert(await about.locator('img').evaluate(el=>el.complete&&el.naturalWidth===96));
    assert((await about.innerText()).includes('Version '+appVersion));await about.scrollIntoViewIfNeeded();await snap('18-about');
    assert(!/app-about|app-version|R\.Matsu|data:image\/webp/.test(await page.evaluate(()=>buildSvg('export').svg)));
    assert(!/app-about|app-version|R\.Matsu|data:image\/webp/.test(JSON.stringify(await snapshot())));
    pass('#76 係移管3択・残存コピー・付箋・取消・単一Undo/Redo・上書き取消・JSON警告／#77 オフライン作者画像・版番号・出力分離');
    await page.setViewportSize({ width: 1024, height: 768 });
    await page.evaluate(()=>setUiSize('large',false));
    await assertDiagram();
    assert(await page.locator('#toolbarVersion').isHidden());
    await click('[data-menu="mFile"]');assert.equal(await page.locator('#fileVersion').innerText(),'アプリのバージョン：'+appVersion);await page.keyboard.press('Escape');
    await startChoice();await page.locator('#actionDlg[open]').waitFor();
    const fits=await page.locator('#actionDlg').evaluate(el=>{const r=el.getBoundingClientRect(),f=el.querySelector('#actionChoices').getBoundingClientRect();return r.left>=0&&r.right<=innerWidth&&r.top>=0&&r.bottom<=innerHeight&&f.bottom<=r.bottom&&parseFloat(getComputedStyle(el.querySelector('#actionSummary')).fontSize)>=16;});
    assert(fits);await snap('19-narrow-large-dialog');await page.keyboard.press('Escape');assert.deepEqual(await snapshot(),choiceBefore);
    await menu('mFile','#btnClearStore');await apply();
    assert(await page.evaluate(()=>!ui.autosave&&localStorage.getItem(STORE_KEY)===null));
    assert.deepEqual(await snapshot(),choiceBefore);
    await page.evaluate(()=>{ui.autosave=true;localStorage.setItem(AUTOSAVE_KEY,'1');persist();renderToolbar();});
    await menu('mFile','#btnTutorial');await apply();assert(await page.locator('#tutorial').isVisible());
    await click('#tutorialEnd');await menu('mFile','#btnNew');await click('#projectBlank');await click('#projectPresetCreate');await apply();
    assert(!(await snapshot()).current.length&&!(await snapshot()).revised.length);
    await page.evaluate(s=>{setState(s);renderAll();persist();},choiceBefore);
    await page.evaluate(()=>setUiSize('medium',false));await assertDiagram();
    pass('#76 保存データ消去・チュートリアル再実行・白紙新規作成の確定、狭幅×文字大、#77 狭幅の版番号');

    // #133 代表プリセット。実際の画面操作と固定列・表示・出力の回帰。
    await page.setViewportSize({width:1024,height:768});await page.evaluate(()=>setUiSize('large',false));
    const old133=await snapshot();
    await menu('mFile','#btnNew');await click('#projectBlank');
    assert(await page.locator('#projectPreset').evaluate(el=>el===document.activeElement));
    await page.locator('#projectPreset').selectOption('three');
    assert((await page.locator('#projectPresetPreview').innerText()).includes('初期非表示'));
    const presetFits=await page.locator('#newProjectDlg').evaluate(el=>{const r=el.getBoundingClientRect();return r.left>=0&&r.right<=innerWidth&&r.top>=0&&r.bottom<=innerHeight;});
    assert(presetFits);await snap('133-preset-narrow');await click('#projectPresetCreate');await apply();
    let p133=await snapshot();assert.deepEqual(p133.meta.settings.visibleLayers,[false,true,true,true,true,true]);assert.equal(p133.current.length,0);
    await page.evaluate(()=>openImport(true,'current'));
    assert((await page.locator('#impLayerMapping').innerText()).includes('L1＝局（非表示）'));
    assert((await page.locator('#impLayerMappingInput').innerText()).includes('L1を使わない例'));
    await snap('133-import-mapping');await click('#impCancel');
    await page.evaluate(()=>addRoot('current',1));assert((await snapshot()).meta.settings.visibleLayers[0]);
    await menu('mFile','#btnNew');await click('#projectBlank');await page.locator('#projectPreset').selectOption('budget');
    await click('#projectPresetCreate');await apply();p133=await snapshot();
    assert.deepEqual(p133.meta.headers,['会計','款','項','目','業務','詳細']);assert.equal(p133.meta.title,'令和○年度 予算体系の遷移図');
    assert(await page.evaluate(()=>JSON.parse(localStorage.getItem(STORE_KEY)).meta.title===state.meta.title&&!undoStack.length&&!redoStack.length));
    const checked133=await page.evaluate(()=>{
      const s=state;
      const text='L1,L2,L3,L4,L5,L6,状態\n一般会計,総務費,総務管理費,庁舎費,管理業務,,\n一般会計,民生費,社会福祉費,福祉費,,,';
      const a=schema7PlanImport(parseImport(text),'current','append',s).next;
      const standard=JSON.parse(JSON.stringify(a));standard.meta.headers=['局','部','課','係','業務','詳細'];
      const rows1=schema7SummaryRows(a),rows2=schema7SummaryRows(standard);
      setState(a);renderAll();persist();
      const svg=buildSvg('export').svg;
      return {rows:JSON.stringify(rows1.slice(1))===JSON.stringify(rows2.slice(1)),header:rows1[0].includes('現行_款'),note:svg.includes('L2（款）')&&svg.includes('L4（目）'),stored:JSON.parse(localStorage.getItem(STORE_KEY)).meta.headers[1]==='款'};
    });
    assert.deepEqual(checked133,{rows:true,header:true,note:true,stored:true});await snap('133-budget');
    await menu('mFile','#btnNew');await click('#projectBlank');await page.locator('#projectPreset').selectOption('custom');await click('#projectPresetCreate');await apply();
    assert(await page.locator('#panel input[data-field="title"]').evaluate(el=>el===document.activeElement));
    assert.deepEqual((await snapshot()).meta.headers,['局','部','課','係','業務','詳細']);
    await page.evaluate(s=>{setState(s);renderAll();persist();setUiSize('medium',false);},old133);
    pass('#133 階層名プリセット・狭幅文字大・3階層L1追加・取込案内・予算の保存/CSV区分/出力・自由設定');

    // #133 承認済み重点回帰：新規作成時の保護、実取り込み、非標準表示・移管・出力を代表図で連続検証。
    const prior133=await snapshot();
    await page.setViewportSize({width:1440,height:900});
    await page.evaluate(()=>openProjectDialog(true));await click('#projectBlank');
    await page.locator('#projectPreset').selectOption('three');await click('#projectPresetCreate');
    assert(!(await page.locator('#actionDlg[open]').count()));
    assert.deepEqual((await snapshot()).meta.settings.visibleLayers,[false,true,true,true,true,true]);
    await page.evaluate(()=>openImport(false,'current'));
    await page.locator('#impText').fill('L1,L2,L3,L4,L5,L6,状態\n,架空部,架空課,架空係,業務,,\n架空局,別部,別課,別係,別業務,,');
    assert(!(await page.locator('#impRun').isDisabled()));await click('#impRun');
    if(await page.locator('#actionChoices [data-choice="none"]').isVisible())await click('#actionChoices [data-choice="none"]');
    assert(await page.evaluate(()=>!state.meta.settings.visibleLayers[0]&&state.current.some(n=>n.layer===1)&&state.current.some(n=>n.layer===2)));
    await click('[data-menu="mView"]');await click('#chkLayer1 + span');await page.keyboard.press('Escape');
    assert(await page.evaluate(()=>state.meta.settings.visibleLayers[0]&&JSON.parse(localStorage.getItem(STORE_KEY)).meta.settings.visibleLayers[0]));
    const savedThree=await download('mFile','#btnSave','133-three.json');
    assert.deepEqual(JSON.parse(savedThree),await snapshot());
    // 既存の自動保存OFF・失敗警告・候補生成失敗時の保護を新規作成経路でも確認。
    const protection133=await page.evaluate(()=>{
      const oldSet=Storage.prototype.setItem,oldBlank=schema7PresetBlank;
      const before=JSON.stringify([state,undoStack,redoStack,lastSnap,dirty,localStorage.getItem(STORE_KEY)]);
      let kept=false,off=false,failed=false;
      try{
        schema7PresetBlank=()=>{throw Error('架空候補生成失敗');};
        createNewProject('blank',true,false,'budget');
        kept=before===JSON.stringify([state,undoStack,redoStack,lastSnap,dirty,localStorage.getItem(STORE_KEY)]);
        if(pendingAction)finishAction(pendingAction.spec.safe);schema7PresetBlank=oldBlank;
        ui.autosave=false;const stored=localStorage.getItem(STORE_KEY);
        createNewProject('blank',true,false,'budget');off=localStorage.getItem(STORE_KEY)===stored&&!ui.autosave;
        ui.autosave=true;Storage.prototype.setItem=function(k,v){if(k===STORE_KEY)throw Error('試験');return oldSet.call(this,k,v);};
        createNewProject('blank',true,false,'division');failed=storageWarning.includes('自動保存できません')&&state.meta.headers[3]==='班';
        return {kept,off,failed};
      }finally{Storage.prototype.setItem=oldSet;schema7PresetBlank=oldBlank;ui.autosave=true;persist();renderAll();}
    });
    assert.deepEqual(protection133,{kept:true,off:true,failed:true});
    for(const preset of ['division','budget']){
      await menu('mFile','#btnNew');await click('#projectBlank');await page.locator('#projectPreset').selectOption(preset);await click('#projectPresetCreate');await apply();
      const fixture133=await page.evaluate(()=>{
        const raw='L1,L2,L3,L4,L5,L6,状態\n架空A,基準A,中間,末端A,業務A,,\n架空A,基準A,中間,末端B,業務B,,\n架空A,基準A,中間,空分類,,,\n架空A,基準B,中間,末端C,業務C,,';
        const plan=schema7PlanImport(parseImport(raw),'current','append',state);
        const s=schema7PlanCopy(plan.next),I=schema7Index(s),get=(side,name)=>[...I.values()].find(e=>e.side===side&&e.node.name===name).node.id;
        setState(s);renderAll();persist();
        return {a:get('current','末端A'),b:get('current','末端B'),inner:get('revised','末端B'),outer:get('revised','末端C'),scope:get('current','基準A')};
      });
      const oldFixture=await snapshot();
      // 同一L2内・別L2間のL4移管を既存選択画面から確定。
      for(const [from,to] of [[fixture133.a,fixture133.inner],[fixture133.b,fixture133.outer]]){
        await page.evaluate(([from,to])=>{const I=buildIndex();chooseTeamTransfer(I.get(from).node,I.get(to));},[from,to]);
        assert(await page.locator('#actionDlg[open]').isVisible());assert((await page.locator('#actionSummary').innerText()).includes(preset==='budget'?'L4（目）':'L4（班）'));
        await click('#actionChoices [data-choice="team"]');
        if(await page.locator('#actionChoices [data-choice="delete"]').isVisible())await click('#actionChoices [data-choice="delete"]');
        assert(await page.evaluate(([from,to])=>state.links.some(l=>l.fromId===from&&l.toId===to&&l.relation==='coverage'),[from,to]));
      }
      const transferred=await snapshot();
      await click('#btnUndo');await click('#btnUndo');assert.deepEqual(await snapshot(),oldFixture);
      await click('#btnRedo');await click('#btnRedo');assert.deepEqual(await snapshot(),transferred);
      const checks133=await page.evaluate(({scope})=>{
        const a=schema7Analyze(state),standard=JSON.parse(JSON.stringify(state));standard.meta.headers=['局','部','課','係','業務','詳細'];
        const s2=schema7Analyze(standard),rows=schema7SummaryRows(state,a),std=schema7SummaryRows(standard,s2);
        const raw=managedCsvText(state,'current'),round=managedPlanInput(state,managedImportSession(state,raw));
        const saved=JSON.stringify(state),fold=toggleDeptFold(scope),foldSame=saved===JSON.stringify(state);toggleDeptFold(scope);
        const svg=buildSvg('export'),pages=makePrintPages(),dept=departmentExportPlan('current','all');
        const note='L2（'+state.meta.headers[1]+'）';
        return {scopes:state.links.map(l=>schema7LinkScope(l,a.index)),
          rows:JSON.stringify(rows.slice(1))===JSON.stringify(std.slice(1)),
          counts:['work','organization'].every(unit=>JSON.stringify(schema7SummaryCounts(a,null,unit))===JSON.stringify(schema7SummaryCounts(s2,null,unit))),
          org:a.rows.some(v=>v.unit==='organization'),managed:!round.changed&&!round.issues.length,fold,foldSame,
          dept:dept.length===2,brackets:svg.svg.includes('括弧：部内の係移管')&&svg.svg.includes('括弧：他部の係移管'),
          note:svg.svg.includes(note),print:!!pages?.length&&pages.at(-1).svg.includes(note),
          saved:JSON.stringify(schema7Parse(localStorage.getItem(STORE_KEY)))===saved};
      },fixture133);
      assert.deepEqual(checks133,{scopes:['inner','outer'],rows:true,counts:true,org:true,managed:true,fold:true,foldSame:true,dept:true,brackets:true,note:true,print:true,saved:true});
      await click('[data-menu="mView"]');assert((await page.locator('#scopeRoleMenu').innerText()).includes(preset==='budget'?'L2（款）':'L2（課）'));
      await openGroup('menuDepts');const scopeCheck=page.locator('#deptList input[data-scope-id="'+fixture133.scope+'"]');
      await scopeCheck.uncheck();assert((await snapshot()).meta.settings.hidden.includes(fixture133.scope));await scopeCheck.check();
      await page.keyboard.press('Escape');await page.evaluate(()=>{ui.selected=null;renderAll();});
      const saved133=await download('mFile','#btnSave','133-'+preset+'.json');assert.deepEqual(JSON.parse(saved133),await snapshot());
      await download('mExport','#btnSvg','133-'+preset+'.svg');await download('mExport','#btnPng','133-'+preset+'.png');
      await download('mExport','#btnCsv','133-'+preset+'.csv');
      await page.evaluate(()=>openDeptZip());await page.locator('#scopeRoleZip').waitFor({state:'visible'});
      const [zip133]=await Promise.all([page.waitForEvent('download',{timeout:90000}),click('#deptZipRun')]);await zip133.saveAs(path.join(out,'133-'+preset+'-dept.zip'));assert.equal(await zip133.failure(),null);
      await page.waitForFunction(()=>!ui.zipBusy);
      await page.evaluate(()=>{state.meta.headers[1]='長い階層名<&'+'あ'.repeat(60);state.meta.headers[3]='任意の末端<&';commit();});
      assert(await page.evaluate(()=>{const svg=buildSvg('export').svg,p=makePrintPages();return svg.includes('&lt;&amp;')&&!!p?.length&&p.at(-1).svg.includes('&lt;&amp;')&&$('#scopeRoleMenu').textContent.includes('<&');}));
      await page.setViewportSize({width:1024,height:768});await page.evaluate(()=>setUiSize('large',false));await click('[data-menu="mView"]');
      assert(await page.locator('#alignLevel').evaluate(el=>el.scrollWidth<=el.clientWidth+1));await snap('133-'+preset+'-long-name');await page.keyboard.press('Escape');
      await page.setViewportSize({width:1440,height:900});await page.evaluate(()=>setUiSize('medium',false));
      assert(await page.evaluate(()=>{const n=schema7PlanNextCurrent(state).next;return JSON.stringify(n.meta.headers)===JSON.stringify(state.meta.headers)&&n.meta.settings.visibleLayers.every(Boolean)&&n.meta.title===blankState().meta.title;}));
    }
    await page.evaluate(s=>{setState(s);renderAll();persist();},prior133);
    pass('#133 初回・実取込・候補失敗/OFF/保存失敗保護、代表2用途の内外移管・管理CSV・絞り込み/折りたたみ・出力・長い任意見出し・次回現行');

    // #81 実際の取り込みダイアログから同名組織を取り込み、予測・確定・履歴・保存を確認。
    await page.setViewportSize({width:1440,height:900});
    await page.evaluate(()=>{setState(defaultState());renderAll();});
    const csv81='L1,L2,L3,L4,L5,L6,状態\n,架空A部,総務課,庶務係,文書管理,,\n,架空B部,総務課,庶務係,施設管理,,';
    const import81=async(side,csv)=>{
      await page.evaluate(side=>openImport(false,side),side);
      await page.locator('input[name=impMode][value=replace]').check();
      await page.locator('#impText').fill(csv);
    };
    await import81('current',csv81);await click('#impRun');
    if(await page.locator('#actionChoices [data-choice="apply"]').isVisible())await apply();
    await click('#actionChoices [data-choice="none"]');
    const base81=await snapshot();
    await import81('revised',csv81.split('\n').map((v,i,a)=>i===0?v:a[a.length-i]).join('\n'));
    assert.equal(await page.locator('#impTree .imp-status').filter({hasText:'対応済み'}).count(),6);
    // 予測ツリーがスクロール領域内に隠れない状態で画面を撮影する。
    const preview81=page.locator('#impTree');
    await preview81.scrollIntoViewIfNeeded();
    await preview81.locator('.imp-status').filter({hasText:'対応済み'}).last().scrollIntoViewIfNeeded();
    await snap('20-org-match-preview');
    await preview81.screenshot({path:path.join(out,'22-org-match-tree.png'),animations:'disabled'});
    await click('#impRun');if(await page.locator('#actionDlg[open]').isVisible())await apply();
    const done81=await snapshot();
    assert(await page.evaluate(()=>{const I=buildIndex();return [...I.values()].filter(x=>x.kind==='node'&&x.side==='revised').every(x=>I.has(x.node.originId)&&pathOf(x)===pathOf(I.get(x.node.originId)));}));
    await click('#btnUndo');assert.deepEqual(await snapshot(),base81);
    await click('#btnRedo');assert.deepEqual(await snapshot(),done81);
    const save81=await download('mFile','#btnSave','org-match.json');assert.deepEqual(JSON.parse(save81),done81);
    await loadJson(path.join(out,'org-match.json'));
    await page.waitForFunction(()=>state.revised.length===2);
    assert.deepEqual(await snapshot(),done81);
    await page.evaluate(()=>{state.meta.settings.alignLevel=4;renderAll();});
    await assertDiagram();await snap('21-org-match-confirmed');
    pass('#81 同名課・係の取り込み予測・確定・Undo/Redo・保存再開・行揃え');

    // #80 係名・業務箱・課名の実ポインター操作と単一履歴を確認する。
    const bulk80=await page.evaluate(()=>{
      const s=defaultState(),a=mkNode(2,'架空左部'),b=mkNode(2,'架空右部'),c=mkNode(3,'移管課'),d=mkNode(3,'受入課');
      const x=mkNode(4,'甲係'),y=mkNode(4,'乙係'),z=mkNode(4,'甲係'),w=mkNode(4,'独立係');
      const p=mkTask('文書管理');p.details=[mkDetail('受付'),mkDetail('保存')];x.children=[p];y.children=[mkTask('集計')];z.originId=x.id;z.children=[cloneTask(p,true)];w.children=[mkTask('独自業務','new')];
      c.children=[x,y];d.children=[z,w];a.children=[c];b.children=[d];s.current=[a];s.revised=[b];s.meta.settings.alignLevel=3;
      setState(s);renderAll();setZoom(.65);return {c:c.id,d:d.id,x:x.id,z:z.id};
    });
    await page.evaluate(()=>$('#toast').classList.remove('show'));
    const before80=await snapshot();
    const stable80=()=>page.evaluate(()=>JSON.stringify([undoStack,redoStack,lastSnap,localStorage.getItem(STORE_KEY)]));
    const history80=await stable80();
    const check80=async()=>{assert.deepEqual(await snapshot(),before80);assert.equal(await stable80(),history80);};
    await drag(rect('node',bulk80.x),rect('node',bulk80.z),async()=>{await assertDropToast('team','係全体');await check80();});
    await page.locator('#actionDlg[open]').waitFor();await check80();await snap('23-bulk-team-choice');
    await page.keyboard.press('Escape');await check80();
    // 業務行に当たらない箱の左端を使う。
    const rail80=async id=>{const box=await rect('taskbox',id).boundingBox();assert(box);return {x:box.x+2,y:box.y+box.height/2};};
    const a80=await rail80(bulk80.x),b80=await rail80(bulk80.z);
    assert.equal(await page.evaluate(p=>document.elementFromPoint(p.x,p.y)?.closest('[data-kind]')?.dataset.kind,a80),'taskbox','現行の業務箱外周は係全体の当たり領域');

    await page.mouse.move(a80.x,a80.y);await page.mouse.down();await page.mouse.move(b80.x,b80.y,{steps:10});
    await assertDropToast('team','係全体');await check80();await snap('27-bulk-taskbox-drag');await page.mouse.up();
    await page.locator('#actionDlg[open]').waitFor();await click('#actionChoices [data-choice="team"]');
    assert.equal((await snapshot()).links.length,1);await click('#btnUndo');assert.deepEqual(await snapshot(),before80);
    await drag(rect('node',bulk80.c),rect('node',bulk80.d),async()=>{await assertDropToast('team','課全体');await snap('24-bulk-section-drag');},true);
    assert.deepEqual(await snapshot(),before80);
    await drag(rect('node',bulk80.c),rect('node',bulk80.d),async()=>{await assertDropToast('team','課全体');});
    await page.locator('#actionDlg[open]').waitFor();assert.deepEqual(await snapshot(),before80);
    assert((await page.locator('#actionItems').innerText()).includes('再利用')&&(await page.locator('#actionItems').innerText()).includes('新設'));
    await snap('25-bulk-section-choice');await apply();
    const done80=await snapshot();assert.equal(done80.links.length,2);assert.equal(done80.revised[0].children[0].children.length,3);
    assert.equal(done80.revised[0].children[0].children[0].children[0].details.length,2);
    assert.equal(done80.revised[0].children[0].children[1].children[0].text,'独自業務');
    await assertDiagram();await snap('26-bulk-section-confirmed');
    await click('#btnUndo');assert.deepEqual(await snapshot(),before80);await click('#btnRedo');assert.deepEqual(await snapshot(),done80);
    const save80=await download('mFile','#btnSave','bulk-transfer.json');assert.deepEqual(JSON.parse(save80),done80);
    await loadJson(path.join(out,'bulk-transfer.json'));await page.waitForFunction(()=>state.links.length===2);
    assert.deepEqual(await snapshot(),done80);
    // 別の課に残存コピーを置き、詳細非表示・別倍率でも課全体の移管と整理を確認する。
    const residual80=await page.evaluate(s=>{
      const dest=s.revised[0].children[0],source=s.current[0].children[0],other=mkNode(3,'元の課'),team=mkNode(4,'元の係');
      team.children=[cloneTask(source.children[1].children[0],true)];other.children=[team];s.revised[0].children.push(other);
      s.meta.settings.visibleLayers[5]=false;setState(s);renderAll();setZoom(.60);$('#toast').classList.remove('show');
      return {from:source.id,to:dest.id,other:team.id};
    },before80);
    const saved80=await snapshot(),hist80=await stable80();
    await drag(rect('node',residual80.from),rect('node',residual80.to),async()=>{await assertDropToast('team','課全体');});
    await page.locator('#actionDlg[open]').waitFor();await apply();
    await page.locator('#actionTitle').filter({hasText:'コピーが残っています'}).waitFor();
    assert.deepEqual(await snapshot(),saved80);assert.equal(await stable80(),hist80);
    await snap('28-bulk-leftover-choice');
    await page.keyboard.press('Escape');
    assert.equal(await page.evaluate(id=>buildIndex().get(id).node.children.length,residual80.other),1);
    await click('#btnUndo');assert.deepEqual(await snapshot(),saved80);
    await drag(rect('node',residual80.from),rect('node',residual80.to),async()=>{await assertDropToast('team','課全体');});
    await page.locator('#actionDlg[open]').waitFor();await apply();
    await page.locator('#actionTitle').filter({hasText:'コピーが残っています'}).waitFor();
    await click('#actionChoices [data-choice="delete"]');
    assert.equal(await page.evaluate(id=>buildIndex().get(id).node.children.length,residual80.other),0);
    assert.equal(await page.evaluate(()=>undoStack.length),1);await click('#btnUndo');assert.deepEqual(await snapshot(),saved80);
    pass('#80 課移管の残存コピー一括確認・Esc保持・削除・Undo、詳細非表示と別倍率');
    pass('#80 係名・業務箱・課名の実ドラッグ・選択中止・一括確定・Undo/Redo・保存再開');

    // #90 現行課→改正後部の実ドラッグ、確認・取消、既存コピーの再利用、保存再開。
    const dept90=await page.evaluate(()=>{
      const s=defaultState(),a=mkNode(2,'架空現行部'),b=mkNode(2,'架空移管先部'),c=mkNode(2,'架空別部'),sec=mkNode(3,'架空移管課'),tm=mkNode(4,'甲係'),k=mkTask('文書管理');
      k.details=[mkDetail('受付'),mkDetail('保存')];tm.children=[k,mkTask('集計')];sec.children=[tm];a.children=[sec];
      for(const dept of [b,c]){const sc=mkNode(3,'独立課','new'),team=mkNode(4,'独立係','new');team.children=[mkTask('独自業務','new')];sc.children=[team];dept.children=[sc];}
      s.current=[a];s.revised=[b,c];setState(s);renderAll();setZoom(.60);$('#toast').classList.remove('show');
      return {from:sec.id,b:b.id,c:c.id};
    });
    const before90=await snapshot(),hist90=await stable80();
    const check90=async()=>{assert.deepEqual(await snapshot(),before90);assert.equal(await stable80(),hist90);};
    await drag(rect('node',dept90.from),rect('node',dept90.b),async()=>{await assertDropToast('team','所属変更');assert(await rect('node',dept90.b).evaluate(el=>el.classList.contains('drop-target')));await check90();await snap('36-section-department-drag');},true);
    await check90();
    await drag(rect('node',dept90.from),rect('node',dept90.b),async()=>{await assertDropToast('team','所属変更');});
    await page.locator('#actionDlg[open]').waitFor();await check90();
    assert((await page.locator('#actionTitle').innerText()).includes('所属変更'));assert((await page.locator('#actionItems').innerText()).includes('課を新規作成'));await page.keyboard.press('Escape');await check90();
    await drag(rect('node',dept90.from),rect('node',dept90.b),async()=>{await assertDropToast('team','所属変更');});
    await page.locator('#actionDlg[open]').waitFor();await apply();
    const done90=await snapshot(),copy90=done90.revised[0].children[1];
    assert.deepEqual(done90.current,before90.current);assert.equal(copy90.originId,dept90.from);assert.equal(copy90.children[0].children[0].details.length,2);assert.equal(done90.links.length,1);
    await assertDiagram();await snap('37-section-department-confirmed');
    await click('#btnUndo');assert.deepEqual(await snapshot(),before90);await click('#btnRedo');assert.deepEqual(await snapshot(),done90);
    const save90=await download('mFile','#btnSave','section-department.json');assert.deepEqual(JSON.parse(save90),done90);
    await loadJson(path.join(out,'section-department.json'));await page.waitForFunction(()=>state.links.length===1);assert.deepEqual(await snapshot(),done90);
    const mixed90=await page.evaluate(({copy,from})=>{
      const I=buildIndex(),n=I.get(copy).node,source=I.get(from);
      n.name='編集済み課';n.prevName='架空移管課';n.status='renamed';n.children[0].children[0].text='編集済み業務';
      const direct=mkTask('独自の直轄業務'),directNote={id:newObjectId(),targetId:direct.id,text:'直轄業務の付箋',color:'yellow'};
      n.children.push(direct);state.notes.push(directNote);
      const linkSource=mkTask('部から移す業務');source.parent.children.push(linkSource);
      state.links.push({id:newObjectId(),relation:'individual',fromId:linkSource.id,toId:direct.id,color:'#335577'});
      const team=mkNode(4,'不足する係');team.children=[mkTask('追加の係業務')];source.node.children.push(team);
      commit();setZoom(.60);
      return {direct:direct.id,team:team.id};
    },{copy:copy90.id,from:dept90.from});
    const edited90=await snapshot();
    await drag(rect('node',dept90.from),rect('node',dept90.c),async()=>{await assertDropToast('team','所属変更');});
    await page.locator('#actionDlg[open]').waitFor();assert((await page.locator('#actionItems').innerText()).includes('既存対応課を再利用'));await apply();
    const reparent90=await snapshot();
    assert.equal(reparent90.revised[0].children.length,1);
    const moved90=reparent90.revised[1].children[1],existing90=edited90.revised[0].children[1],added90=moved90.children.at(-1);
    assert.deepEqual({...moved90,children:moved90.children.slice(0,-1)},existing90);
    assert(moved90.children.some(n=>n.layer===5&&n.id===mixed90.direct));
    assert.equal(added90.layer,4);assert.equal(added90.originId,mixed90.team);
    assert.deepEqual(reparent90.notes,edited90.notes);
    assert.deepEqual(reparent90.links.slice(0,-1),edited90.links);
    assert(reparent90.links.some(l=>l.relation==='coverage'&&l.fromId===mixed90.team&&l.toId===added90.id));
    assert.equal(await page.evaluate(()=>undoStack.length),2);
    assert(await page.evaluate(id=>{const I=buildIndex(),x=I.get(id),svg=buildSvg('export').svg;return x.scope.id===state.revised[1].id&&svg.includes('編集済み課')&&svg.includes('編集済み業務')&&!svg.includes('drop-target');},copy90.id));
    await assertDiagram();await snap('38-section-department-reused');
    await click('#btnUndo');assert.deepEqual(await snapshot(),edited90);await click('#btnRedo');assert.deepEqual(await snapshot(),reparent90);
    pass('#90/#106 課→部の実ドラッグ・既存対応課再利用・直轄業務と付箋の保持・不足する係の追加・Undo/Redo・保存再開・SVG');
    // #90 管理者が再現した内蔵見本そのものをドラッグする。
    const sample90=await page.evaluate(()=>{
      setState(sampleState());renderAll();setZoom(.55);$('#toast').classList.remove('show');
      return {from:state.current[1].children[0].id,to:state.revised[1].id,copy:state.revised[1].children[0].id,dx:state.revised[2].children[0].children[0].id};
    });
    const sampleBefore90=await snapshot(),sampleHist90=await stable80();
    await drag(rect('node',sample90.from),rect('node',sample90.to),async()=>{await assertDropToast('team','所属変更');});
    await page.locator('#actionDlg[open]').waitFor();assert.equal(await page.locator('#actionTitle').innerText(),'課の所属変更を確認');
    assert((await page.locator('#actionItems').innerText()).includes('既存対応課を再利用'));assert((await page.locator('#actionItems').innerText()).includes('既存の別課への移管を維持'));
    assert.deepEqual(await snapshot(),sampleBefore90);assert.equal(await stable80(),sampleHist90);
    await snap('39-section-department-sample-choice');await apply();
    const sampleDone90=await snapshot();
    assert.deepEqual(sampleDone90.current,sampleBefore90.current);assert.equal(sampleDone90.revised[1].children.length,1);assert.equal(sampleDone90.revised[1].children[0].id,sample90.copy);assert.equal(sampleDone90.revised[1].children[0].children.length,1);assert.deepEqual(sampleDone90.revised[2],sampleBefore90.revised[2]);
    assert(sampleBefore90.links.every(l=>sampleDone90.links.some(k=>k.id===l.id&&JSON.stringify(k)===JSON.stringify(l))));
    await assertDiagram();await snap('40-section-department-sample-confirmed');
    await click('#btnUndo');assert.deepEqual(await snapshot(),sampleBefore90);await click('#btnRedo');assert.deepEqual(await snapshot(),sampleDone90);
    pass('#90 管理者再現の内蔵見本：企画政策課→企画部・既存課再利用・情報政策係の移管維持・Undo/Redo');
    // #80 管理者承認のガイド簡略化。幅・文字サイズ・開閉・状態不変を確認。
    const beforeGuide=await snapshot();
    const exportGuide=await page.evaluate(()=>buildSvg('export').svg);
    await page.evaluate(()=>{ui.selected=null;ui.multi=[];setPanelOpen(true);setUiSize('medium',false);setPanelWidth(340,false);renderPanel();});
    const groupsGuide=page.locator('.guide-group');
    assert.equal(await groupsGuide.count(),8);
    await groupsGuide.evaluateAll(els=>els.forEach(e=>{e.open=e.dataset.guideKey==='flow';}));
    await page.locator('[data-guide-key="flow"] summary').scrollIntoViewIfNeeded();
    await snap('31-guide-flow');
    await groupsGuide.evaluateAll(els=>els.forEach(e=>{e.open=e.dataset.guideKey==='transfer';}));
    const guideTransfer=page.locator('[data-guide-key="transfer"]');
    await guideTransfer.locator('summary').first().scrollIntoViewIfNeeded();
    assert.equal(await guideTransfer.locator('.guide-move').count(),3);
    assert(await guideTransfer.locator('.guide-move').last().isVisible());
    await guideTransfer.locator('.guide-move').last().scrollIntoViewIfNeeded();
    await snap('29-guide-transfer');
    await page.setViewportSize({width:1024,height:768});
    await page.evaluate(()=>{setPanelWidth(280,false);setUiSize('large',false);});
    await guideTransfer.locator('.guide-move').first().scrollIntoViewIfNeeded();
    assert(await page.evaluate(()=>[...document.querySelectorAll('.guide-move,.guide-move-text,.guide-move-visual')].every(el=>el.scrollWidth<=el.clientWidth+1)));
    await snap('30-guide-narrow');
    assert.deepEqual(await snapshot(),beforeGuide);
    assert.equal(await page.evaluate(()=>buildSvg('export').svg),exportGuide);
    await page.evaluate(()=>{setUiSize('medium',false);setPanelWidth(340,false);});
    pass('#80 簡潔な8分類ガイド・3種の図解・狭幅×文字大・保存と出力不変');
    await snap('06-narrow');
    pass('狭幅・ページ全体の横溢れなし');
    // #64 正式リリース前：既存の重点検証で不足する連続フローと実ファイル。
    await page.setViewportSize({width:1440,height:900});
    await menu('mFile','#btnNew');await click('#projectBlank');await click('#projectPresetCreate');await apply();
    assert(!(await snapshot()).current.length&&!(await snapshot()).revised.length);
    const currentCsv=await fs.readFile(path.join(root,'samples/sample-city-current.csv'),'utf8');
    const revisedCsv=await fs.readFile(path.join(root,'samples/sample-city-revised.csv'),'utf8');
    await menu('mFile','#btnImport');
    await page.locator('input[name=impSide][value=current]').check();
    await page.locator('input[name=impMode][value=replace]').check();
    await page.locator('#impText').fill(currentCsv+'\n"未閉じ引用符');
    assert((await page.locator('#impWarnings').innerText()).includes('引用符'));
    await snap('64-01-import-warning');
    assert(!(await snapshot()).current.length);
    await click('#impRun');await apply();await click('#actionChoices [data-choice="none"]');
    const current64=await snapshot();
    const n64=await page.evaluate(()=>[...buildIndex().values()].filter(x=>x.side==='current'&&x.kind==='task').length);
    assert.equal(n64,73);assert.equal(current64.current.length,6);
    await menu('mFile','#btnCopy');
    if(await page.locator('#actionDlg[open]').isVisible())await apply();
    const copied64=await snapshot();
    assert(copied64.revised.length);
    assert.deepEqual(copied64.current,current64.current);
    assert.deepEqual(await page.evaluate(()=>runChecks()),{leaks:[],orphans:[]});
    await snap('64-02-copy');
    await click('#btnUndo');assert.deepEqual(await snapshot(),current64);
    await click('#btnRedo');assert.deepEqual(await snapshot(),copied64);
    await menu('mFile','#btnImport');
    await page.locator('input[name=impSide][value=revised]').check();
    await page.locator('input[name=impMode][value=replace]').check();
    await page.locator('#impText').fill(revisedCsv);
    await snap('64-03-revised-preview');
    assert.deepEqual(await snapshot(),copied64);
    await click('#impRun');await apply();
    const imported64=await snapshot();
    const check64=await page.evaluate(()=>{const c=runChecks();return {leaks:c.leaks.length,orphans:c.orphans.length};});
    report.cityImport=check64;
    assert.deepEqual(check64,{leaks:6,orphans:4},'都市CSVの引き継ぎ漏れ・出所不明件数');
    const importSaved64=await download('mFile','#btnSave','64-city-import.json');
    assert.deepEqual(JSON.parse(importSaved64),imported64);
    await loadJson(path.join(root,'samples/sample-city-reorg.json'));
    await page.waitForFunction(()=>state.meta.title.includes('サンプル市')&&runChecks().leaks.length===0&&runChecks().orphans.length===0);
    const city64=await snapshot();
    await loadJson(path.join(out,'64-city-import.json'));
    await page.waitForFunction(c=>runChecks().leaks.length===c.leaks&&runChecks().orphans.length===c.orphans,check64);
    assert.deepEqual(await snapshot(),imported64);
    await snap('64-04-imported-checks');
    pass('#64 白紙・CSV警告・現行73業務・コピー・Undo/Redo・両側取込・JSON往復');

    // 完成済みの都市・詳細・付箋・折れ線サンプルで出力と実ブラウザの描画を確認。
    await loadJson(path.join(root,'samples/sample-city-reorg.json'));
    await page.waitForFunction(()=>state.meta.title.includes('サンプル市')&&runChecks().leaks.length===0&&runChecks().orphans.length===0);
    assert.deepEqual(await snapshot(),city64);
    const expectedCsv64=await page.evaluate(()=>transitionRows());
    const csv64=await download('mExport','#btnCsv','64-city.csv');
    assert.equal(csv64.subarray(0,3).toString('hex'),'efbbbf');
    const encodeCsv64=rows=>'\uFEFF'+rows.map(r=>r.map(v=>{const t=String(v??'');return /[",\r\n]/.test(t)?'"'+t.replace(/"/g,'""')+'"':t;}).join(',')).join('\r\n');
    assert.equal(csv64.toString('utf8'),encodeCsv64(expectedCsv64));
    assert(expectedCsv64.every(row=>row.length===14));
    assert(expectedCsv64.some(row=>row.includes('土地・家屋の評価')));
    await fs.writeFile(path.join(out,'64-city-rows.json'),JSON.stringify(expectedCsv64,null,2));
    const data64=await snapshot();
    for(const [level,style] of [[2,'curve'],[3,'elbow'],[4,'straight']]){
      await page.evaluate(([level,style])=>{state.meta.settings.alignLevel=level;state.meta.settings.arrowStyle=style;renderAll();},[level,style]);
      await assertDiagram();
      const output=await page.evaluate(()=>buildSvg('export').svg);
      assert(output.includes('職員研修')&&!/data-kind=|context-add|linkhit|tutorial-target/.test(output));
      await fs.writeFile(path.join(out,'64-city-'+style+'.svg'),output);
      await snap('64-city-'+style);
      assert.deepEqual(await page.evaluate(()=>transitionRows()),expectedCsv64);
    }
    assert.deepEqual((await snapshot()).links,data64.links);
    await page.evaluate(()=>{state.meta.settings.alignLevel=3;state.meta.settings.arrowStyle='curve';renderAll();});
    await menu('mView','#btnSearch');
    await page.locator('#searchQuery').fill('職員研修');
    assert(!(await page.locator('#searchCount').innerText()).includes('/0'));
    await snap('64-05-search');await page.keyboard.press('Escape');
    await click('#btnZoomIn');await click('#btnZoomFit');
    await click('[data-menu="mExport"]');await openGroup('menuImageOptions');await page.locator('#chkSlideExport').check();await page.keyboard.press('Escape');
    const slide64=await download('mExport','#btnPng','64-city-slide.png');
    assert.equal(slide64.readUInt32BE(16)*9,slide64.readUInt32BE(20)*16);
    const slideSvg64=(await download('mExport','#btnSvg','64-city-slide.svg')).toString('utf8');
    const wh64=slideSvg64.match(/<svg\b[^>]*width="(\d+)"[^>]*height="(\d+)"/);
    assert(wh64&&Number(wh64[1])*9===Number(wh64[2])*16);
    await menu('mExport','#btnDeptZip');
    const zipPlan64=await page.evaluate(()=>departmentExportPlan('current','all').length);
    assert(zipPlan64>=6);
    const [zip64]=await Promise.all([page.waitForEvent('download',{timeout:90000}),click('#deptZipRun')]);
    await zip64.saveAs(path.join(out,'64-city-departments.zip'));assert.equal(await zip64.failure(),null);
    const zipBytes64=await fs.readFile(path.join(out,'64-city-departments.zip'));
    assert.equal(zipBytes64.readUInt32LE(0),0x04034b50);
    assert.equal(zipBytes64.readUInt16LE(zipBytes64.length-12),zipPlan64);
    report.departmentImages=zipPlan64;
    assert.deepEqual(await snapshot(),data64);
    pass('#64 都市CSV実出力・3種の行揃え/矢印・検索ズーム・16:9 PNG/SVG・部別ZIP実出力');

    // ネイティブ印刷呼出のみ代替し、アプリ生成の印刷DOMをChromeのPDFへ。
    await page.evaluate(()=>{window.print=()=>{};});
    report.print64=[];
    for(const paper of ['A4','A3']){
      await click('[data-menu="mExport"]');
      await openGroup('menuPrintOptions');await page.locator('input[name=printPaper][value='+paper+']').check();
      await page.keyboard.press('Escape');
      const printState64=await snapshot();
      await menu('mExport','#btnPrint');
      const p64=await page.locator('#printArea .printPage').evaluateAll(els=>els.map(el=>el.innerHTML));
      assert(p64.length>1,'都市サンプルの複数頁');
      assert(p64.join('').includes('職員研修'));
      assert(!/data-kind=|context-add|linkhit|tutorial-target/.test(p64.join('')));
      report.print64.push({paper,pages:p64.length,refs:p64.join('').match(/\d+頁#\d+/g)||[]});
      for(let i=0;i<p64.length;i++)await fs.writeFile(path.join(out,'64-'+paper+'-page-'+(i+1)+'.svg'),p64[i]);
      await page.pdf({path:path.join(out,'64-city-'+paper+'.pdf'),preferCSSPageSize:true,printBackground:true});
      await page.evaluate(()=>document.querySelector('#printArea').innerHTML='');
      assert.deepEqual(await snapshot(),printState64);
    }
    pass('#64 A4/A3複数頁の印刷DOM・Chrome PDF実ファイル（標準印刷ダイアログは未検証）');
    // 詳細の統合・分割と付箋を完成図の実ファイルで確認。
    for(const name of ['sample-task-details','sample-sticky-notes','sample-elbow-arrows']){
      const input64=JSON.parse(await fs.readFile(path.join(root,'samples',name+'.json'),'utf8'));
      await loadJson(path.join(root,'samples',name+'.json'));
      await page.waitForFunction(title=>state.meta.title===title,input64.meta.title);
      await assertDiagram();
      if(name==='sample-sticky-notes')await page.evaluate(()=>{state.meta.settings.includeNotes=true;renderAll();});
      const rows64=await page.evaluate(()=>transitionRows());
      if(name==='sample-task-details'){
        assert.deepEqual(await page.evaluate(()=>runChecks()),{leaks:[],orphans:[]});
        const detailCsv64=await download('mExport','#btnCsv','64-details.csv');
        assert.equal(detailCsv64.toString('utf8'),encodeCsv64(rows64));
        assert(rows64.some(row=>row.includes('台帳・目録')));
        assert(rows64.some(row=>row.includes('庁内連絡'))&&rows64.some(row=>row.includes('庁外連絡')));
      }
      const sampleSvg64=await download('mExport','#btnSvg','64-'+name+'.svg');
      assert(sampleSvg64.toString('utf8').includes('<svg'));
      await snap('64-'+name);
    }
    pass('#64 詳細・付箋・折れ線サンプルの実ブラウザとSVG/詳細CSV');

    // #64 ページ間参照：既存関数テストの架空8係×9業務を実PDFでも確認。
    const fixture64=await page.evaluate(()=>{
      const d=defaultState(),c=mkNode(2,'架空部'),r=mkNode(2,'架空部'),cs=mkNode(3,'課'),rs=mkNode(3,'課');
      r.originId=c.id;rs.originId=cs.id;c.children=[cs];r.children=[rs];d.current=[c];d.revised=[r];
      const source=mkTask('共通移管');source.details=[mkDetail('移管元')];
      for(let i=0;i<8;i++){
        const a=mkNode(4,'係'+i),b=mkNode(4,'係'+i);b.originId=a.id;cs.children.push(a);rs.children.push(b);
        for(let j=0;j<9;j++){const k=mkTask('定例'+i+'-'+j);a.children.push(k);b.children.push(cloneTask(k,true));}
        if(i===0)a.children.push(source);
        const t=mkTask('移管先'+i);t.details=[mkDetail('移管先')];b.children.push(t);
        d.links.push({id:'across'+i,relation:'individual',fromId:source.details[0].id,toId:t.details[0].id,color:''});
      }
      d.meta.title='架空・ページ間参照検証';d.meta.settings.alignLevel=4;d.meta.settings.arrowStyle='elbow';d.meta.settings.visibleLayers[5]=true;
      setState(d);renderAll();return state;
    });
    await fs.writeFile(path.join(out,'64-print-ref.json'),JSON.stringify(fixture64,null,2));
    report.crossPage64=[];
    for(const paper of ['A4','A3']){
      await click('[data-menu="mExport"]');
      await openGroup('menuPrintOptions');await page.locator('input[name=printPaper][value='+paper+']').check();await page.keyboard.press('Escape');
      const expected=await page.evaluate(()=>{
        const pages=makePrintPages(),pageOf=id=>pages.findIndex(p=>p.anchors.task[id]);
        return displayLinks(buildIndex()).map(l=>({number:l.number,from:pageOf(l.fromId),to:pageOf(l.toId)})).filter(l=>l.from!==l.to);
      });
      assert(expected.length>0);
      await menu('mExport','#btnPrint');
      const svgs=await page.locator('#printArea .printPage').evaluateAll(els=>els.map(el=>el.innerHTML));
      for(const l of expected){assert(l.from>=0&&l.to>=0&&svgs[l.from].includes('#'+l.number)&&svgs[l.to].includes('#'+l.number));}
      report.crossPage64.push({paper,pages:svgs.length,expected});
      for(let i=0;i<svgs.length;i++)await fs.writeFile(path.join(out,'64-refs-'+paper+'-page-'+(i+1)+'.svg'),svgs[i]);
      await page.pdf({path:path.join(out,'64-refs-'+paper+'.pdf'),preferCSSPageSize:true,printBackground:true});
      await page.evaluate(()=>document.querySelector('#printArea').innerHTML='');
    }
    pass('#64 ページ間参照・同一番号の両端・A4/A3実PDF');

    // #95 独立監査 P2-02：同じ既存の複数頁fixtureを詳細非表示の2本集約へ拡張。
    const projectedPrint=await page.evaluate(()=>{
      const s=structuredClone(state),I=schema7Index(s),links=s.links.slice(),source=I.get(links[0].fromId).parentTask;
      const extra=mkDetail('移管元2');source.details.push(extra);
      for(const l of links){
        const t=I.get(l.toId).parentTask,d=mkDetail('移管先2');t.details.push(d);
        s.links.push({...l,id:newObjectId(),fromId:extra.id,toId:d.id});
      }
      s.meta.settings.visibleLayers[5]=false;setState(s);renderAll();return state;
    });
    await fs.writeFile(path.join(out,'95-audit-print-fixture.json'),JSON.stringify(projectedPrint,null,2));
    report.projectionPrint95=[];
    for(const paper of ['A4','A3']){
      await click('[data-menu="mExport"]');await openGroup('menuPrintOptions');await page.locator('input[name=printPaper][value='+paper+']').check();await page.keyboard.press('Escape');
      const expected=await page.evaluate(()=>{
        const pages=makePrintPages(),pageOf=id=>pages.findIndex(p=>p.anchors.task[id]);
        return displayLinks(buildIndex()).map(l=>({number:l.number,count:l.members.length,from:pageOf(l.fromId),to:pageOf(l.toId)})).filter(l=>l.from!==l.to);
      });
      assert(expected.length>0&&expected.every(l=>l.count===2&&l.from>=0&&l.to>=0));
      await menu('mExport','#btnPrint');
      const svgs=await page.locator('#printArea .printPage').evaluateAll(els=>els.map(el=>el.innerHTML));
      for(let i=0;i<svgs.length;i++){
        const refs=expected.filter(l=>l.from===i||l.to===i);
        const parts=[...svgs[i].matchAll(/<g class="print-reference(?: print-reference-detail)?">.*?<\/g>/g)].map(m=>m[0]);
        for(const l of refs)assert(parts.some(v=>v.includes('#'+l.number+'</text>')));
        assert.equal(parts.filter(v=>v.includes('個別集約 2本')).length,refs.length);
        await fs.writeFile(path.join(out,'95-audit-print-'+paper+'-page-'+(i+1)+'.svg'),svgs[i]);
      }
      report.projectionPrint95.push({paper,pages:svgs.length,expected});
      await page.pdf({path:path.join(out,'95-audit-print-'+paper+'.pdf'),preferCSSPageSize:true,printBackground:true});
      await page.evaluate(()=>document.querySelector('#printArea').innerHTML='');
    }
    pass('#95 投影集約の参照番号・種類・元本数を両端に保持 A4/A3');


    // #97 外部入力の表示・CSV実出力・SVG・印刷。架空データの文字列と保存モデルを照合する。
    const special97=await page.evaluate(()=>{
      const d=defaultState(),dep=mkNode(2,'架空部'),sec=mkNode(3,'架空課'),team=mkNode(4,'架空係');
      d.meta.title='架空 ＜確認＞';dep.children=[sec];sec.children=[team];team.children=[mkTask('=文字列'),mkTask('<確認>&"')];d.current=[dep];return d;
    });
    await page.locator('#fileInput').setInputFiles({name:'security-fixture.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(special97))});
    await apply();await page.waitForFunction(()=>state.meta.title==='架空 ＜確認＞');
    const specialState97=await snapshot();
    assert.deepEqual(specialState97,special97);
    assert(await page.locator('#diagram text').evaluateAll(els=>els.some(e=>e.textContent==='<確認>&"')));
    const safeCsv97=(await download('mExport','#btnCsv','97-safe.csv')).toString('utf8');
    assert(safeCsv97.includes("\"'=文字列\"")&&safeCsv97.includes('<確認>&""'));
    const safeSvg97=(await download('mExport','#btnSvg','97-safe.svg')).toString('utf8');
    assert(safeSvg97.includes('&lt;確認&gt;&amp;&quot;'));
    assert(await page.evaluate(svg=>{const doc=new DOMParser().parseFromString(svg,'image/svg+xml');return !doc.querySelector('parsererror')&&[...doc.querySelectorAll('text')].some(t=>t.textContent==='<確認>&"');},safeSvg97));
    await menu('mExport','#btnPrint');
    assert(await page.locator('#printArea text').evaluateAll(els=>els.some(e=>e.textContent==='<確認>&"')));
    await page.evaluate(()=>document.querySelector('#printArea').innerHTML='');
    assert.deepEqual(await snapshot(),specialState97);
    await snap('97-special-text');
    pass('#97 外部入力文字列の編集・CSV実出力・SVG・印刷DOMと元データ保持');
    await page.evaluate(()=>{localStorage.setItem(STORE_KEY,'invalid');localStorage.setItem(AUTOSAVE_KEY,'1');});
    report.csp.push(...await page.evaluate(()=>window.__ciCsp||[]));
    await page.reload();
    await page.waitForFunction(()=>!ui.autosave&&storageWarning.includes('復元できません'));
    assert.equal(await page.evaluate(()=>localStorage.getItem(STORE_KEY)),'invalid');
    await page.evaluate(()=>{localStorage.removeItem(STORE_KEY);localStorage.setItem(AUTOSAVE_KEY,'1');});
    pass('#97 自動保存の復元失敗時に元の保存データを保護');
    report.csp.push(...await page.evaluate(() => window.__ciCsp || []));
    await loadJson(path.join(root,'samples/sample-schema7-quality.json'));
    await page.waitForFunction(()=>buildIndex().has('c_bureau'));
    await assertDiagram();await click('#btnZoomFit');await snap('94-schema7-quality');
    const mixed=await snapshot();
    // #95: 実UIから切り替え、データ・分析・出力の不変条件を確認。
    {
      const read95=()=>page.evaluate(()=>{
        const {visibleLayers,...settings}=state.meta.settings;
        const view=buildSvg('export');
        return {data:JSON.stringify({...state,meta:{...state.meta,settings}}),rows:JSON.stringify(transitionRows()),checks:JSON.stringify(runChecks()),
          mask:visibleLayers,columns:schema7LayoutColumns(state,buildIndex()).layers,org:Object.keys(view.anchors.org),task:Object.keys(view.anchors.task),
          valid:!(/NaN|Infinity|undefined/.test(view.svg))};
      });
      const baseline=await read95(),results=[];
      const toggle=async(layer)=>{
        const button=page.locator('[data-menu="mView"]');
        if(await button.getAttribute('aria-expanded')!=='true')await button.click();
        await page.locator((layer===6?'#chkDetails':'#chkLayer'+layer)+' + span').click();
      };
      for(const layer of [1,2,3,4,5,6]){
        await toggle(layer);
        const actual=await read95();
        assert.equal(actual.mask[layer-1],false);
        assert.equal(actual.data,baseline.data);assert.equal(actual.rows,baseline.rows);assert.equal(actual.checks,baseline.checks);assert(actual.valid);
        if(layer===5)assert(await page.locator('#chkDetails').isDisabled());
        results.push({layer,columns:actual.columns,org:actual.org,task:actual.task});
        if(await page.locator('[data-menu="mView"]').getAttribute('aria-expanded')==='true')await page.keyboard.press('Escape');
        await click('#btnZoomFit');await snap('95-hide-L'+layer);
        await toggle(layer);
      }
      for(const layer of [1,2,3,4])await toggle(layer);
      await toggle(5);
      const work=await read95();
      assert.deepEqual(work.columns,[5]);assert.equal(work.org.length,0);assert(work.task.includes('c_direct'));assert.equal(work.data,baseline.data);
      if(await page.locator('[data-menu="mView"]').getAttribute('aria-expanded')==='true')await page.keyboard.press('Escape');
      await click('#btnZoomFit');await snap('95-work-only');
      const saved95=await download('mFile','#btnSave','95-work-only.json');
      assert.deepEqual(JSON.parse(saved95).meta.settings.visibleLayers,[false,false,false,false,true,true]);
      await loadJson(path.join(out,'95-work-only.json'));await page.waitForFunction(()=>state.meta.settings.visibleLayers[0]===false);
      assert.deepEqual(await read95(),work);
      await fs.writeFile(path.join(out,'95-layer-comparison.json'),JSON.stringify({baseline,results,work},null,2));
      await loadJson(path.join(root,'samples/sample-schema7-quality.json'));await page.waitForFunction(()=>state.meta.settings.visibleLayers.every(Boolean));
      assert.deepEqual(await snapshot(),mixed);
      pass('#95 六層実UI切替・業務のみ・全非表示拒否・保存再読込・データ比較');
    }

    // #95 代表的な投影密集・投影不能・一時表示・元リンク操作と出力。
    {
      const ids=await page.evaluate(()=>{
        const s=defaultState(),c=mkNode(1,'架空現行局'),r=mkNode(1,'架空改正後局'),a=mkNode(2,'非表示部'),b=mkNode(2,'非表示部');
        const t=mkNode(4,'表示係'),u=mkNode(4,'表示係'),p=mkTask('投影業務A'),q=mkTask('投影業務B'),v=mkTask('投影業務C'),w=mkTask('投影業務D');
        const alone=mkNode(2,'投影不能の現行部'),other=mkNode(2,'投影不能の改正後部');
        a.children=[p,q,t];b.children=[v,w,u];c.children=[a];r.children=[b];s.current=[c,alone];s.revised=[r,other];
        const link=(relation,fromId,toId,color)=>({id:newObjectId(),relation,fromId,toId,color});
        s.links=[link('organization',a.id,b.id,''),link('coverage',a.id,b.id,''),link('individual',p.id,v.id,'#123456'),link('individual',q.id,w.id,'#123456'),link('organization',alone.id,other.id,'')];
        const note={id:newObjectId(),targetId:p.id,text:'非表示の付箋',color:'yellow'};s.notes=[note];
        s.meta.title='架空の投影確認';s.meta.settings.visibleLayers=[true,false,false,true,false,true];s.meta.settings.alignLevel=1;
        setState(s);renderAll();return {p:p.id,note:note.id,members:[s.links[2].id,s.links[3].id],unprojectable:s.links[4].id};
      });
      const baseline=await snapshot(),data=await page.evaluate(()=>({rows:transitionRows(),checks:runChecks()}));
      await fs.writeFile(path.join(out,'95-projection-fixture.json'),JSON.stringify(baseline,null,2));
      await click('#btnZoomFit');
      const summary=await page.evaluate(()=>{
        const layout=buildSvg('edit');return {groups:layout.interactionLinks.map(g=>({relation:g.relation,members:g.members})),unprojectable:layout.visibilityReport.unprojectable,split:layout.legendUsed.has('split'),merge:layout.legendUsed.has('merge')};
      });
      assert.equal(summary.groups.length,3);assert(summary.groups.some(g=>g.relation==='individual'&&g.members.length===2));assert.deepEqual(summary.unprojectable,[ids.unprojectable]);assert(!summary.split&&!summary.merge);
      await snap('95-projection-group');
      await page.locator('#diagram .projection-label rect[data-id="'+ids.members[0]+'"]').click();
      assert((await page.locator('#panel').innerText()).includes('元リンク 2本'));
      await page.locator('#panel label').filter({hasText:/^青緑$/}).click();
      const colored=await snapshot();
      assert.deepEqual(colored.links,baseline.links.map(l=>l.id===ids.members[0]?{...l,color:'#00875F'}:l));
      assert.equal(await page.evaluate(()=>buildSvg('edit').projectionLabels.filter(p=>p.o.l.relation==='individual').length),2);
      await click('#btnUndo');assert.deepEqual(await snapshot(),baseline);
      await click('#btnRedo');assert.deepEqual(await snapshot(),colored);
      await click('#btnUndo');assert.deepEqual(await snapshot(),baseline);
      // 透明な当たり判定パスの実座標を使い、集約矢印を実クリックする。
      const point=await page.evaluate(id=>{
        const el=[...document.querySelectorAll('#diagram .linkhit')].find(e=>e.dataset.id===id);
        const total=el.getTotalLength(),m=el.getScreenCTM();
        for(let i=1;i<40;i++){const p=el.getPointAtLength(total*i/40).matrixTransform(m),target=document.elementFromPoint(p.x,p.y)?.closest('[data-kind="link"]');if(target?.dataset.id===id)return {x:p.x,y:p.y};}
        return null;
      },ids.members[0]);
      assert(point,'集約矢印の操作可能な当たり判定');
      await page.mouse.click(point.x,point.y);
      assert((await page.locator('#panel').innerText()).includes('元リンク 2本'));
      assert.deepEqual(await page.evaluate(()=>ui.fixedConnection?.ids),[ids.members[0]]);
      await snap('95-projection-panel');
      await page.locator('#panel .linklist li > span').last().click();
      assert.equal(await page.evaluate(()=>ui.selected.id),ids.members[1]);
      await page.getByRole('button',{name:'選択中の元リンクだけを解除',exact:true}).click();
      assert.deepEqual((await snapshot()).links,baseline.links.filter(l=>l.id!==ids.members[1]));
      await click('#btnUndo');assert.deepEqual(await snapshot(),baseline);
      await click('#btnRedo');assert.deepEqual((await snapshot()).links,baseline.links.filter(l=>l.id!==ids.members[1]));
      await click('#btnUndo');assert.deepEqual(await snapshot(),baseline);
      await menu('mView','#btnSearch');await page.locator('#searchQuery').fill('投影業務A');
      await page.waitForFunction(id=>!!document.querySelector('#diagram [data-kind="task"][data-id="'+id+'"]'),ids.p);
      assert(await page.evaluate(id=>!buildSvg('export').anchors.task[id],ids.p));
      assert.deepEqual(await snapshot(),baseline);await snap('95-projection-search');await page.keyboard.press('Escape');
      assert(await page.evaluate(id=>!document.querySelector('#diagram [data-kind="task"][data-id="'+id+'"]'),ids.p));
      const note=page.locator('[data-note-list-id="'+ids.note+'"]'),details=page.locator('#panel details').filter({has:note});
      if(!(await details.getAttribute('open')!==null))await details.locator('summary').click();
      await note.click();assert.equal((await snapshot()).meta.settings.visibleLayers[4],true);
      assert(await page.evaluate(id=>lastNoteIds.includes(id),ids.note));
      await click('#btnUndo');assert.deepEqual(await snapshot(),baseline);
      await click('#segPreview');assert(await page.locator('#diagram text').evaluateAll(els=>els.some(e=>e.textContent.includes('表示可能な祖先がない移管リンク'))));await click('#segEdit');
      const svg95=(await download('mExport','#btnSvg','95-projection.svg')).toString('utf8');
      assert(svg95.includes('個別集約 2本')&&svg95.includes('表示可能な祖先がない移管リンク')&&!svg95.includes('data-kind='));
      const png95=await download('mExport','#btnPng','95-projection.png');assert.equal(png95.subarray(0,8).toString('hex'),'89504e470d0a1a0a');
      await menu('mExport','#btnPrint');assert(await page.locator('#printArea .printPage').count()>0);
      assert(await page.locator('#printArea text').evaluateAll(els=>els.some(e=>e.textContent.includes('表示可能な祖先がない移管リンク'))));
      await page.evaluate(()=>document.querySelector('#printArea').innerHTML='');
      assert.deepEqual(await snapshot(),baseline);assert.deepEqual(await page.evaluate(()=>({rows:transitionRows(),checks:runChecks()})),data);
      await fs.writeFile(path.join(out,'95-projection-result.json'),JSON.stringify({summary,data},null,2));
      await loadJson(path.join(root,'samples/sample-schema7-quality.json'));await page.waitForFunction(()=>state.meta.settings.visibleLayers.every(Boolean));assert.deepEqual(await snapshot(),mixed);
      pass('#95 投影の意味別集約・投影不能・元リンク1本の解除とUndo・検索一時表示・付箋再表示・SVG/PNG/印刷DOM');
    }

    // #95 P2: 指摘の実データ・3線種・107%。PR #109では指摘時の実HTMLも別ページで起動する。
    {
      await loadJson(path.join(root,'samples/sample-task-details.json'));
      await page.waitForFunction(()=>state.meta.settings.visibleLayers[5]);
      await page.evaluate(()=>{state.meta.settings.visibleLayers[5]=false;ui.selected=null;ui.multi=[];setPanelOpen(false);renderAll();setZoom(1.07);});
      const baseline=await snapshot(),rows=await page.evaluate(()=>JSON.stringify(transitionRows())),result=[];
      const originalViewport=page.viewportSize();
      let oldPage=null,tempDir=null;
      const oldHead='e31b26ffa58bcb42a5cd783adc39aaab0962f64b';
      if(process.env.GITHUB_REF==='refs/pull/109/merge'){
        // CI専用の固定コミット取得。アプリの通信・依存には含めない。
        const {execFileSync}=require('node:child_process');
        execFileSync('git',['fetch','--no-tags','--depth=1','origin',oldHead],{cwd:root,stdio:'pipe'});
        const oldHtml=execFileSync('git',['show',oldHead+':org-transition-maker.html'],{cwd:root,maxBuffer:4*1024*1024});
        tempDir=await fs.mkdtemp(path.join(require('node:os').tmpdir(),'otm-95-before-'));
        const oldFile=path.join(tempDir,'org-transition-maker.html');await fs.writeFile(oldFile,oldHtml);
        oldPage=await context.newPage();oldPage.on('pageerror',e=>report.errors.push('baseline: '+e.message));
        oldPage.on('console',m=>{if(m.type()==='error')report.errors.push('baseline: '+m.text());});
        await oldPage.goto(pathToFileURL(oldFile).href);
        if(await oldPage.locator('#newProjectDlg[open]').count()){await oldPage.locator('#projectBlank').click();if(await oldPage.locator('#projectPresetCreate').isVisible())await oldPage.locator('#projectPresetCreate').click();}
      }
      const capture=async(p,name)=>{
        const dimensions=await p.locator('#diagram').boundingBox();
        await p.setViewportSize({width:Math.max(1440,Math.ceil(dimensions.width)+160),height:Math.max(900,Math.ceil(dimensions.height)+200)});
        await p.mouse.move(2,2);
        await p.evaluate(()=>{const w=document.querySelector('#canvasWrap');w.scrollLeft=0;w.scrollTop=0;updateDiagramInteraction(null);});
        await p.evaluate(()=>document.fonts.ready);
        const box=await p.locator('#diagram').boundingBox(),vp=p.viewportSize();
        assert(box.x>=0&&box.y>=0&&box.x+box.width<=vp.width&&box.y+box.height<=vp.height,'全図が画面内に収まること');
        await p.locator('#diagram').screenshot({path:path.join(out,name+'-full.png'),animations:'disabled'});
        await p.setViewportSize(originalViewport);await p.mouse.move(2,2);
        await p.evaluate(()=>{const w=document.querySelector('#canvasWrap');w.scrollLeft=(w.scrollWidth-w.clientWidth)/2;w.scrollTop=0;updateDiagramInteraction(null);});
        await p.screenshot({path:path.join(out,name+'-detail.png'),animations:'disabled'});
      };
      try{
        for(const style of ['curve','elbow','straight']){
          await page.evaluate(style=>{state.meta.settings.arrowStyle=style;ui.selected=null;ui.multi=[];renderAll();setZoom(1.07);},style);
          const info=await page.evaluate(()=>{
            const layout=buildSvg('edit'),svg=document.querySelector('#diagram'),labels=layout.projectionLabels;
            const boxes=labels.map(p=>({id:p.id,label:p.label,x:p.x,y:p.y,w:p.w,h:p.h,oldX:p.oldX,oldY:p.oldY,ax:p.ax,ay:p.ay}));
            const overlaps=(a,b)=>a.x<b.x+b.w&&b.x<a.x+a.w&&a.y<b.y+b.h&&b.y<a.y+a.h;
            const count=rs=>rs.reduce((n,a,i)=>n+rs.slice(i+1).filter(b=>overlaps(a,b)).length,0);
            const old=boxes.map(p=>({...p,x:p.oldX-(p.w-8)/2,w:p.w-8,y:p.oldY,h:14}));
            const elements=[...svg.querySelectorAll('.projection-label')];
            const valid=elements.length===boxes.length&&elements.every((el,i)=>el.closest('[data-kind=link]')?.dataset.id===boxes[i].id);
            const edit=JSON.stringify(labels.map(p=>p.label)),preview=JSON.stringify(buildSvg('preview').projectionLabels.map(p=>p.label)),output=JSON.stringify(buildSvg('export').projectionLabels.map(p=>p.label));
            return {boxes,before:count(old),after:count(boxes),valid,consistent:edit===preview&&edit===output,W:layout.W,H:layout.H};
          });
          assert(info.boxes.length>1&&info.valid&&info.consistent);
          assert.equal(info.after,0,'P2 代表密集ラベル重複なし '+style);
          await capture(page,'95-p2-'+style+'-after');
          if(oldPage){
            const s=await snapshot();
            await oldPage.evaluate(s=>{setState(s);ui.selected=null;ui.multi=[];setPanelOpen(false);renderAll();setZoom(1.07);},s);
            const old=await oldPage.evaluate(()=>{
              const layout=buildSvg('edit'),labels=[...document.querySelectorAll('#diagram text')].filter(e=>/^(組織自体|業務包括|個別集約) \d+本$/.test(e.textContent)).map(e=>{const b=e.getBBox();return {x:b.x,y:b.y,w:b.width,h:b.height,label:e.textContent};});
              const count=labels.reduce((n,a,i)=>n+labels.slice(i+1).filter(b=>a.x<b.x+b.w&&b.x<a.x+a.w&&a.y<b.y+b.h&&b.y<a.y+a.h).length,0);
              return {W:layout.W,H:layout.H,count,labels,version:APP_VERSION};
            });
            assert.equal(old.labels.length,info.boxes.length);assert.deepEqual([old.W,old.H],[info.W,info.H],'図寸法を変更しない');
            info.actualBefore=old;info.baselineHead=oldHead;
            await capture(oldPage,'95-p2-'+style+'-before');
          }
          assert.equal(await page.evaluate(()=>JSON.stringify(transitionRows())),rows);
          const actual=await snapshot();assert.deepEqual({...actual.meta.settings,arrowStyle:baseline.meta.settings.arrowStyle},baseline.meta.settings);
          for(const key of ['current','revised','links','notes'])assert.deepEqual(actual[key],baseline[key]);
          result.push({style,...info});
        }
      }finally{if(oldPage)await oldPage.close();if(tempDir)await fs.rm(tempDir,{recursive:true,force:true});}
      await fs.writeFile(path.join(out,'95-p2-label-comparison.json'),JSON.stringify(result,null,2));
      // #95 独立監査 P2-01：実在しない局を追加で非表示にしても真の分割・統合を維持。
      const realRelations=await page.evaluate(()=>{
        const original=state.meta.settings.visibleLayers.slice(),styles=[];
        state.meta.settings.visibleLayers[0]=false;
        for(const style of ['curve','elbow','straight']){
          state.meta.settings.arrowStyle=style;const v=buildSvg('export');
          styles.push({style,split:v.legendUsed.has('split'),merge:v.projectionLabels.some(p=>p.label.includes('統合')),finite:!(/NaN|Infinity|undefined/.test(v.svg))});
        }
        renderAll();return {styles,original};
      });
      assert(realRelations.styles.every(v=>v.split&&v.merge&&v.finite));
      await snap('95-audit-real-relations');
      await page.evaluate(mask=>{state.meta.settings.visibleLayers=mask;renderAll();},realRelations.original);
      await fs.writeFile(path.join(out,'95-audit-real-relations.json'),JSON.stringify(realRelations,null,2));
      // #95 P2-03：可視の空組織を実端点とする分割・統合。別の組織には通常業務を登録する。
      const originalP203=await snapshot();
      const orgFixture=await page.evaluate(()=>{
        const s=defaultState(),org=name=>mkNode(4,name);
        const a=org('分割元'),b=org('統合元1'),c=org('統合元2'),d=org('単独元'),cw=org('現行業務あり');
        const x=org('分割先1'),y=org('分割先2'),z=org('統合先'),w=org('単独先'),rw=org('改正後業務あり');
        cw.children=[mkTask('通常業務')];rw.children=[cloneTask(cw.children[0],true)];rw.originId=cw.id;
        s.current=[a,b,c,d,cw];s.revised=[x,y,z,w,rw];
        const link=(f,t,color='')=>({id:newObjectId(),relation:'organization',fromId:f.id,toId:t.id,color});
        s.links=[link(a,x,'#123456'),link(a,y,'#654321'),link(b,z),link(c,z),link(d,w)];
        schema7Validate(s);setState(s);ui.selected=null;ui.multi=[];setPanelOpen(false);renderAll();setZoom(1.07);
        return structuredClone(state);
      });
      await fs.writeFile(path.join(out,'95-p2-03-fixture.json'),JSON.stringify(orgFixture,null,2));
      const orgResults=[];
      for(const style of ['curve','elbow','straight']){
        const info=await page.evaluate(({style,fixture})=>{
          setState(structuredClone(fixture));state.meta.settings.arrowStyle=style;renderAll();
          const fingerprint=()=>JSON.stringify([state.current,state.revised,state.links,state.notes,transitionRows(),runChecks()]);
          const before=fingerprint(),full=buildSvg('export');
          setLayerVisibility(1,false);
          const hidden=state.meta.settings.visibleLayers[0]===false;
          undo();const undone=state.meta.settings.visibleLayers[0]===true&&fingerprint()===before;
          redo();const redone=state.meta.settings.visibleLayers[0]===false&&fingerprint()===before;
          const view=buildSvg('edit'),output=buildSvg('export'),preview=buildSvg('preview'),groups=displayLinks(buildIndex());
          const labels=view.projectionLabels.map(p=>({id:p.id,label:p.label,x:p.x,y:p.y,w:p.w,h:p.h}));
          const sameLabels=v=>JSON.stringify(v.projectionLabels.map(p=>[p.id,p.label]))===JSON.stringify(labels.map(p=>[p.id,p.label]));
          const domLabels=[...document.querySelectorAll('#diagram .projection-label')].map(e=>({id:e.closest('[data-kind=link]')?.dataset.id,text:e.querySelector('text')?.textContent}));
          return {style,fullSplit:full.legendUsed.has('split'),fullMerge:full.legendUsed.has('merge'),hidden,undone,redone,
            data:before===fingerprint(),notProjected:groups.length===5&&groups.every(g=>!g.projected&&g.members.length===1),
            routed:view.projectionPadding.some(n=>n>0),split:view.legendUsed.has('split'),merge:view.legendUsed.has('merge'),
            finite:!(/NaN|Infinity|undefined/.test(output.svg)),consistent:sameLabels(output)&&sameLabels(preview),labels,domLabels,svg:output.svg};
        },{style,fixture:orgFixture});
        const {svg,...evidence}=info,labels=new Map(info.labels.map(p=>[p.id,p.label]));
        assert(info.fullSplit&&info.fullMerge&&info.hidden&&info.undone&&info.redone&&info.data&&info.notProjected&&info.routed&&info.finite&&info.consistent&&!info.split&&!info.merge);
        assert.equal(info.labels.length,4);
        assert(orgFixture.links.slice(0,2).every(l=>labels.get(l.id)==='組織自体 1本（分割）'));
        assert(orgFixture.links.slice(2,4).every(l=>labels.get(l.id)==='組織自体 1本（統合）'));
        assert(!labels.has(orgFixture.links[4].id));
        assert.deepEqual(info.domLabels,info.labels.map(p=>({id:p.id,text:p.label})));
        await fs.writeFile(path.join(out,'95-p2-03-'+style+'.svg'),svg);
        await capture(page,'95-p2-03-'+style);
        orgResults.push(evidence);
      }
      await fs.writeFile(path.join(out,'95-p2-03-result.json'),JSON.stringify(orgResults,null,2));
      await page.evaluate(s=>{setState(s);renderAll();setZoom(1.07);},originalP203);
      pass('#95 P2-03 可視組織の分割統合・迂回ラベル・単独リンク・Undo/Redo・保存/CSV/品質不変');
      // 検索中CSVと検索終了後CSVは実ファイルで比較する。
      await menu('mView','#btnSearch');await page.locator('#searchQuery').fill('受付');
      await page.waitForFunction(()=>ui.search?.ids.length>0);
      const activeCsv=await download('mExport','#btnCsv','95-p2-search-active.csv');
      assert(await page.evaluate(()=>!!ui.search?.ids.length),'CSV出力中も検索状態を保持');
      await page.keyboard.press('Escape');
      if(await page.locator('#searchBar').isVisible())await page.keyboard.press('Escape');
      const closedCsv=await download('mExport','#btnCsv','95-p2-search-closed.csv');
      assert.deepEqual(activeCsv,closedCsv);
      // 整列計画は保存データを変えず、適用時も所属・ID・リンクを維持する。
      const optimized=await page.evaluate(()=>{
        const before=JSON.stringify(state),fingerprint=()=>JSON.stringify({entries:[...buildIndex()].map(([id,e])=>[id,e.side,e.parentId,e.layer,e.node.name??e.node.text,e.node.status,e.node.originId]).sort((a,b)=>a[0].localeCompare(b[0])),links:state.links,notes:state.notes});
        const data=fingerprint(),plan=planOrderOptimization(),planned=JSON.stringify(state)===before;
        const applied=applyOrderOptimization(plan),same=data===fingerprint(),after=JSON.stringify(state);
        if(applied)undo();
        const undone=JSON.stringify(state)===before;
        if(applied){redo();const redone=JSON.stringify(state)===after;undo();return {before:plan.before,after:plan.after,applied,planned,same,undone,redone};}
        return {before:plan.before,after:plan.after,applied,planned,same,undone,redone:null};
      });
      assert(optimized.planned&&optimized.same&&optimized.undone);
      if(optimized.applied)assert(optimized.redone&&optimized.before>optimized.after);
      // 確実に交差のある最小架空ケースで、整列適用・所属保持・Undo/Redoまで確認。
      const optimizedApplied=await page.evaluate(()=>{
        const s=defaultState(),c=mkNode(4,'架空現行係'),r=mkNode(4,'架空改正後係'),a=mkTask('A'),b=mkTask('B'),x=mkTask('A'),y=mkTask('B');
        c.children=[a,b];r.children=[y,x];s.current=[c];s.revised=[r];
        s.links=[{id:newObjectId(),relation:'individual',fromId:a.id,toId:x.id,color:''},{id:newObjectId(),relation:'individual',fromId:b.id,toId:y.id,color:''}];
        s.meta.title='架空の交差確認';s.meta.settings.visibleLayers[5]=false;s.meta.settings.alignLevel=4;
        setState(s);renderAll();
        const original=JSON.stringify(state),plan=planOrderOptimization(),planned=JSON.stringify(state)===original;
        const applied=applyOrderOptimization(plan),after=JSON.stringify(state),originalState=JSON.parse(original);
        const sorted=v=>JSON.stringify([...v].sort((a,b)=>a.id.localeCompare(b.id)));
        const same=JSON.stringify(state.current)===JSON.stringify(originalState.current)&&JSON.stringify(state.links)===JSON.stringify(originalState.links)&&JSON.stringify(state.notes)===JSON.stringify(originalState.notes)&&JSON.stringify(state.meta)===JSON.stringify(originalState.meta)&&state.revised[0].id===r.id&&sorted(state.revised[0].children)===sorted(originalState.revised[0].children);
        if(applied)undo();const undone=JSON.stringify(state)===original;
        if(applied)redo();const redone=JSON.stringify(state)===after;
        return {before:plan.before,after:plan.after,planned,applied,same,undone,redone};
      });
      assert(optimizedApplied.applied&&optimizedApplied.before>optimizedApplied.after&&optimizedApplied.planned&&optimizedApplied.same&&optimizedApplied.undone&&optimizedApplied.redone);
      await loadJson(path.join(root,'samples/sample-elbow-arrows.json'));
      await page.waitForFunction(title=>state.meta.title===title,"【サンプル】折れ線・曲線・直線の比較");
      const elbowCheck=await page.evaluate(()=>{
        const before=JSON.stringify([state.current,state.revised,state.links,state.notes]),rows=JSON.stringify(transitionRows());
        state.meta.settings.visibleLayers[5]=false;state.meta.settings.arrowStyle='elbow';renderAll();
        const v=buildSvg('edit');
        return {labels:v.projectionLabels.length,valid:!(/NaN|Infinity|undefined/.test(v.svg)),data:before===JSON.stringify([state.current,state.revised,state.links,state.notes]),rows:rows===JSON.stringify(transitionRows())};
      });
      assert(elbowCheck.valid&&elbowCheck.data&&elbowCheck.rows);
      await page.evaluate(()=>{setPanelOpen(false);setZoom(1.07);});await snap('95-p2-elbow-sample');
      await loadJson(path.join(root,'samples/sample-schema7-quality.json'));await page.waitForFunction(()=>state.meta.settings.visibleLayers.every(Boolean));assert.deepEqual(await snapshot(),mixed);
      const folded=await page.evaluate(()=>{
        const id='c_legacy_dept',task='c_plan_task',before=JSON.stringify(state);
        toggleDeptFold(id);const first=ui.foldedDepts.has(id)&&!buildSvg('edit').anchors.task[task];
        setLayerVisibility(2,false);const hidden=ui.foldedDepts.has(id)&&!!buildSvg('edit').anchors.task[task];
        setLayerVisibility(2,true);const restored=ui.foldedDepts.has(id)&&!buildSvg('edit').anchors.task[task];
        toggleDeptFold(id);
        return {first,hidden,restored,unchanged:before===JSON.stringify(state)};
      });
      assert.deepEqual(folded,{first:true,hidden:true,restored:true,unchanged:true});
      const sameName=await page.evaluate(()=>{
        const before=JSON.stringify([state.current,state.revised,state.links,state.notes]),rows=JSON.stringify(transitionRows());
        setLayerVisibility(2,false);setLayerVisibility(3,false);
        const v=buildSvg('edit'),I=buildIndex(),a=I.get('r_document'),b=I.get('r_archive');
        return {sameText:a.node.text===b.node.text,distinct:a.parentId!==b.parentId&&v.anchors.task[a.node.id]?.y!==v.anchors.task[b.node.id]?.y,affiliation:v.svg.includes('所属：')&&v.svg.includes('総務部')&&v.svg.includes('部を置かない情報課'),data:before===JSON.stringify([state.current,state.revised,state.links,state.notes]),rows:rows===JSON.stringify(transitionRows())};
      });
      assert.deepEqual(sameName,{sameText:true,distinct:true,affiliation:true,data:true,rows:true});
      await page.setViewportSize({width:900,height:800});
      await page.evaluate(()=>{setUiSize('large',false);setZoom(1.25);setPanelOpen(true);renderAll();});
      await assertDiagram();await click('[data-menu="mView"]');assert(await page.locator('#chkLayer2').isVisible());await page.keyboard.press('Escape');
      await page.mouse.move(2,2);await snap('95-p2-narrow-large-125');
      await page.setViewportSize(originalViewport);await page.evaluate(()=>{setUiSize('medium',false);setZoom(1);});
      await loadJson(path.join(root,'samples/sample-schema7-quality.json'));await page.waitForFunction(()=>state.meta.settings.visibleLayers.every(Boolean));assert.deepEqual(await snapshot(),mixed);
      await page.evaluate(()=>{setPanelOpen(true);renderAll();});
      await fs.writeFile(path.join(out,'95-p2-remaining.json'),JSON.stringify({searchCsvEqual:true,optimized,optimizedApplied,folded,sameName,elbowCheck,narrow:{width:900,uiSize:'large',appZoom:125}},null,2));
      pass('#95 P2 密集ラベル3線種・実SVG比較・検索CSV・折りたたみ再表示・整列データ');
    }

    assert.deepEqual(await page.evaluate(()=>schema7LayoutColumns(state).layers),[1,2,3,4,5]);
    assert(await page.evaluate(()=>{const o=buildSvg('export');return ['c_direct','c_system','c_receive'].every(id=>o.anchors.task[id])&&o.anchors.org.c_empty&&!/NaN|data-kind=/.test(o.svg);}));
    await rect('node','c_bureau').click();
    await page.getByRole('button',{name:'＋ 課を追加',exact:true}).click();
    const added=await page.evaluate(()=>buildIndex().get(ui.selected.id));
    assert.equal(added.layer,3);assert.equal(added.parentId,'c_bureau');
    assert.notDeepEqual(await snapshot(),mixed);await click('#btnUndo');assert.deepEqual(await snapshot(),mixed);
    await rect('node','c_section').click();
    const retire=()=>page.locator('#panel label').filter({hasText:/^廃止$/}).click();
    await retire();assert.match(await page.locator('#actionDlg').innerText(),/影響する業務・詳細.*リンク.*コピー元/);
    await page.keyboard.press('Escape');assert.deepEqual(await snapshot(),mixed);
    await retire();await apply();
    assert(await page.evaluate(()=>buildIndex().get('c_section').node.status==='abolished'&&!state.links.some(l=>l.fromId==='c_store')&&schema7Validate(state).size>0));
    await click('#btnUndo');assert.deepEqual(await snapshot(),mixed);
    await menu('mFile','#btnImport');
    await page.locator('input[name=impSide][value=current]').check();
    const csv7='L1,L2,L3,L4,L5,L6,状態\n架空局,,架空課,,業務,,通常';
    const conflict=csv7+'\n架空局,,架空課,,業務,,廃止';
    const guarded=()=>page.evaluate(()=>JSON.stringify([state,undoStack,redoStack,lastSnap,localStorage.getItem(STORE_KEY)]));
    const beforeConflict=await guarded();
    for(const mode of ['append','replace']){
      await page.locator('input[name=impMode][value='+mode+']').check();
      await page.locator('#impText').fill(conflict);
      assert(await page.locator('#impRun').isDisabled());
      assert.match(await page.locator('#impWarnings').innerText(),/3行目と2行目.*架空局.*業務/);
      assert.equal(await guarded(),beforeConflict);
    }
    await page.locator('input[name=impMode][value=append]').check();
    await page.locator('#impText').fill(csv7);await click('#impRun');await click('#actionChoices [data-choice="none"]');
    const addedCsv=await snapshot();assert.equal(addedCsv.current.at(-1).children[0].children[0].text,'業務');
    assert.equal(addedCsv.current.at(-1).children[0].layer,3);
    await click('#btnUndo');assert.deepEqual(await snapshot(),mixed);
    await click('#btnRedo');assert.deepEqual(await snapshot(),addedCsv);
    pass('#94-A スキーマ7の4階層・省略・直轄・空組織の編集とCSV状態矛盾の原子的中止');
    if(!await page.evaluate(()=>ui.autosave)){await click('[data-menu="mFile"]');await page.locator('label.switch:has(#chkAutosave)').click();await page.keyboard.press('Escape');}
    const storage7=await page.evaluate(()=>{
      const oldData='otm:v1:'+location.pathname,oldPref='otm:autosave:'+location.pathname;
      localStorage.setItem(oldData,'old-format');localStorage.setItem(oldPref,'0');
      const saved=localStorage.getItem(STORE_KEY);localStorage.removeItem(AUTOSAVE_KEY);
      return {oldData,oldPref,saved};
    });
    assert.deepEqual(JSON.parse(storage7.saved),addedCsv);
    report.csp.push(...await page.evaluate(()=>window.__ciCsp||[]));
    await page.reload();await page.waitForFunction(()=>!ui.autosave);
    assert.notDeepEqual(await snapshot(),addedCsv);
    await page.evaluate(()=>localStorage.setItem(AUTOSAVE_KEY,'1'));
    report.csp.push(...await page.evaluate(()=>window.__ciCsp||[]));
    await page.reload();await page.waitForFunction(()=>ui.autosave&&state.current.at(-1)?.name==='架空局');
    assert.deepEqual(await snapshot(),addedCsv);
    assert.deepEqual(await page.evaluate(({oldData,oldPref})=>[localStorage.getItem(oldData),localStorage.getItem(oldPref)],storage7),['old-format','0']);
    pass('#94-A 新自動保存領域の保存・復元と旧データ・旧OFFの保護');

    const review106=await page.evaluate(()=>{
      const fixture=schema7Blank(),used=new Set();
      for(const side of ['current','revised']){
        const prefix=side==='current'?'c_':'r_';
        const node=(layer,key,children=[])=>{
          const n={...schema7Node(layer,key,used),id:prefix+key};
          if(layer<=4)n.children=children;
          if(layer===5)n.details=children;
          if(side==='revised'&&layer<=4)n.originId='c_'+key;
          return n;
        };
        fixture[side].push(node(1,'bureau',[
          node(2,'selected',[node(4,'team',[node(5,'task',[node(6,'detail')])])]),
          node(2,'sibling',[node(5,'siblingWork')]),
          node(3,'omitted',[node(5,'omittedWork')]),node(5,'direct')
        ]));
      }
      const relation=(key,type)=>({id:'link_'+key,fromId:'c_'+key,toId:'r_'+key,relation:type,color:''});
      fixture.links=[{...relation('bureau','organization'),color:'#123456'},relation('detail','individual'),relation('siblingWork','individual')];
      fixture.notes=['detail','siblingWork','bureau'].map(key=>({id:'note_'+key,targetId:'c_'+key,text:'付箋 '+key,color:'yellow'}));
      Object.assign(fixture.meta.settings,{includeNotes:true,alignLevel:1});
      setState(fixture);
      const I=schema7Validate(state),before=JSON.stringify(state);
      const deptScope=departmentExportPlan('current','all').find(d=>d.focusId==='c_selected');
      const output=imageLayout({deptScope},false);
      const scene=o=>({
        organizations:Object.keys(o.anchors.org).sort(),rows:Object.keys(o.anchors.task).sort(),notes:o.noteIds.sort()
      });
      const selected=scene(output);
      const aligned=bandRows(output.bands[0]).some(r=>r.current?.n.id==='c_bureau'&&r.revised?.n.id==='r_bureau');
      const outputLinks={individual:output.legendUsed.has('inner'),outside:output.svg.includes('#123456')};
      const unchanged=JSON.stringify(state)===before;
      state.meta.settings.hidden=['c_selected','r_selected','c_sibling','r_sibling'];
      const filtered=buildSvg('edit');
      const filteredLinks=filtered.interactionLinks.flatMap(l=>l.members);
      fixture.meta.settings.hidden=[];
      fixture.meta.settings.alignLevel=3;

      const checks=runChecks(),row=I.get('c_direct');
      const related=rowLinks(row,I,rowLinkIndex()).map(l=>l.relation);
      const coverage=JSON.parse(JSON.stringify(state));
      coverage.links[0].relation='coverage';
      const covered=schema7Analyze(coverage);
      const coveredRelated=rowLinks(row,I,rowLinkIndex(coverage)).map(l=>l.relation);
      const detailRelated=rowLinks(I.get('c_detail'),I,rowLinkIndex()).map(l=>l.relation);
      const quality={
        organizationOnly:[checks.leaks.includes('c_direct'),checks.orphans.includes('r_direct')],
        coverage:[covered.leaks.includes('c_direct'),covered.orphans.includes('r_direct')],
        detail:[checks.leaks.includes('c_detail'),checks.orphans.includes('r_detail')]
      };

      const copied=schema7PlanCopy(fixture);
      copied.meta.settings.alignLevel=1;
      copied.meta.settings.onlyChanged=true;
      copied.revised[0].children[1].children[0].text='変更した業務';
      setState(copied);
      const changed=Object.keys(buildSvg('edit').anchors.task).map(id=>buildIndex().get(id).node.text).sort();

      setState(schema7Parse(JSON.stringify(fixture)));renderAll();
      toggleDeptFold('c_selected');toggleDeptFold('c_bureau');
      const folds=()=>[...ui.foldedDepts].sort();
      state.meta.title='折りたたみ中の編集';commit();
      const edited=folds(),visibleAfterEdit=!!document.querySelector('[data-kind="deptFold"][data-id="c_selected"]');
      undo();const undone=folds();
      redo();const redone=folds();
      deleteNode(buildIndex().get('c_selected'),true);const deleted=folds();
      const validated=schema7Validate(schema7Parse(JSON.stringify(state)));
      const referencesRemoved=!validated.has('c_selected')&&!state.notes.some(n=>n.id==='note_detail')&&!state.links.some(l=>l.id==='link_detail');
      undo();const restored=folds();
      redo();const redeleted=folds();
      return {selected,aligned,outputLinks,unchanged,filtered:scene(filtered),filteredLinks,
        changed,related,coveredRelated,detailRelated,quality,edited,visibleAfterEdit,undone,redone,deleted,restored,redeleted,referencesRemoved};
    });
    report.review106=review106;
    assert.deepEqual(review106.selected,{
      organizations:['c_bureau','c_selected','c_team','r_bureau','r_selected','r_team'],
      rows:['c_detail','c_task','r_detail','r_task'],notes:['note_detail']
    });
    assert(review106.aligned&&review106.unchanged);
    assert.deepEqual(review106.outputLinks,{individual:true,outside:false});
    assert.deepEqual(review106.filtered,{
      organizations:['c_bureau','c_omitted','r_bureau','r_omitted'],
      rows:['c_direct','c_omittedWork','r_direct','r_omittedWork'],notes:['note_bureau']
    });
    assert.deepEqual(review106.filteredLinks,['link_bureau']);
    assert.deepEqual(review106.changed,['siblingWork','変更した業務']);
    assert.deepEqual(review106.related,[]);
    assert.deepEqual(review106.coveredRelated,['coverage']);
    assert.deepEqual(review106.detailRelated,['individual']);
    assert.deepEqual(review106.quality,{organizationOnly:[true,true],coverage:[false,false],detail:[false,false]});
    for(const key of ['edited','undone','redone'])assert.deepEqual(review106[key],['c_bureau','c_selected']);
    for(const key of ['deleted','restored','redeleted'])assert.deepEqual(review106[key],['c_bureau']);
    assert(review106.visibleAfterEdit&&review106.referencesRemoved);
    pass('#106 局行揃えと部別出力・省略経路と直轄の絞り込み・移管リンクの意味・折りたたみと履歴');
    // #94-B 代表の混在階層で実ドラッグ、二段目Esc、組織リンク、編集パネル、成果物を確認。
    const b94=await page.evaluate(()=>{
      const d=defaultState(),c=mkNode(1,'現行局'),target=mkNode(1,'改正後受入局'),outside=mkNode(1,'対象外の局');
      const dept=mkNode(2,'移管する部'),section=mkNode(3,'移管する課'),team=mkNode(4,'移管する空の係');
      const work=mkTask('=部の直轄業務'),parent=mkTask('課の直轄業務'),detail=mkDetail('受理');
      parent.details=[detail];section.children=[parent,team];dept.children=[work,section];c.children=[dept];
      const left=mkNode(1,'空の局'),right=mkNode(3,'接続先の空の課'),unrelated=mkNode(3,'対象外の課');
      const copy=cloneTask(work,true),independent=mkNode(2,'関連のない部');
      unrelated.children=[copy];outside.children=[unrelated,independent];target.children=[right];
      d.current=[c,left];d.revised=[target,outside];
      d.notes=[{id:newObjectId(d),targetId:copy.id,text:'確認用の付箋',color:'yellow'}];
      Object.assign(d.meta.settings,{arrowStyle:'elbow',showCounts:true,alignLevel:4});
      setState(d);setPanelOpen(false);renderAll();setZoom(.55);
      const ids={};for(const [k,v] of Object.entries({dept,target,outside,left,right,work,detail,copy,team,independent}))ids[k]=v.id;
      return ids;
    });
    const initial94=await snapshot(),history94=await stable80();
    const drag94=()=>drag(rect('node',b94.dept),rect('node',b94.target),()=>assertDropToast('team','所属変更'));
    await drag94();await page.locator('#actionDlg[open]').waitFor();await page.keyboard.press('Escape');
    assert.deepEqual(await snapshot(),initial94);assert.equal(await stable80(),history94);
    await drag94();await apply();
    assert((await page.locator('#actionItems').innerText()).includes('確認用の付箋'));
    await page.keyboard.press('Escape');assert.deepEqual(await snapshot(),initial94);assert.equal(await stable80(),history94);
    await drag94();await apply();await click('#actionChoices [data-choice="keep"]');
    const moved94=await snapshot(),branch94=moved94.revised[0].children.find(n=>n.originId===b94.dept);
    assert(branch94&&branch94.layer===2&&branch94.children[0].originId===b94.work&&
      branch94.children[1].children[0].details[0].originId===b94.detail&&branch94.children[1].children[1].originId===b94.team);
    assert.deepEqual(moved94.notes,initial94.notes);
    assert.equal(await page.evaluate(()=>undoStack.length),1);
    await click('#btnUndo');assert.deepEqual(await snapshot(),initial94);await click('#btnRedo');assert.deepEqual(await snapshot(),moved94);

    await rect('node',b94.left).click({button:'right'});
    await page.locator('#ctx').getByRole('button',{name:'組織自体をつなぐ…',exact:true}).click();
    await rect('node',b94.right).click();
    await page.getByRole('button',{name:'組織をつなぐ',exact:true}).click();
    const linked94=await snapshot();
    assert.deepEqual(linked94.links.map(({relation,fromId,toId})=>[relation,fromId,toId]),[['organization',b94.left,b94.right]]);
    await rect('node',b94.right).click();
    await click('#btnPanel');
    assert(await page.locator('#panel .linklist').getByText('組織自体',{exact:false}).isVisible());
    const layer94=page.getByRole('combobox',{name:'レイヤー',exact:true});
    await layer94.selectOption('4');await apply();
    const changed94=await snapshot();assert.equal(changed94.revised[0].children.find(n=>n.id===b94.right).layer,4);
    assert.deepEqual(changed94.links,linked94.links);
    await click('#btnUndo');assert.deepEqual(await snapshot(),linked94);
    await click('#btnRedo');assert.deepEqual(await snapshot(),changed94);

    const output94=await page.evaluate(ids=>{
      const I=buildIndex(),analysis=schema7Analyze(state);
      const opts=departmentExportPlan('current','all').find(e=>e.focusId===ids.dept);
      const scope=imageLayout({deptScope:opts},false);
      const filtered=JSON.parse(JSON.stringify(state));
      filtered.meta.settings.hidden=[ids.left,ids.outside,ids.target];
      const saved=state;let projected;
      try{state=filtered;projected=buildSvg('export');}finally{state=saved;}
      const arrow=displayLinks(I).find(l=>l.relation==='organization');
      return {
        link:[arrow.fromId,arrow.toId,arrow.fromKind,arrow.toKind],counts:schema7SummaryCounts(analysis,ids.dept,'organization'),
        work:analysis.rows.filter(row=>row.fromId===ids.work&&row.kind==='継続').map(row=>row.unit),
        rows:schema7SummaryRows(state,analysis).length-1,columns:schema7SummaryRows(state,analysis)[0].length,
        scoped:Object.hasOwn(scope.anchors.org,ids.dept)&&!Object.hasOwn(scope.anchors.org,ids.independent)&&!scope.svg.includes('関連のない部'),
        aligned:makeBands(4,I,{current:scopeOrganizations('current',I),revised:scopeOrganizations('revised',I)})
          .some(b=>b.current.some(u=>u.n.id===ids.left)&&b.revised.some(u=>u.n.id===ids.right)),
        filtered:!projected.svg.includes('接続先の空の課')&&!projected.svg.includes('対象外の課')
      };
    },b94);
    assert.deepEqual(output94.link,[b94.left,b94.right,'organization','organization']);
    assert.equal(output94.columns,14);assert.deepEqual(output94.work,['work']);
    assert.equal(output94.counts['組織間移管'],1);assert(output94.scoped&&output94.aligned&&output94.filtered);
    const saved94=await download('mFile','#btnSave','94-b-transfer.json');
    assert.deepEqual(JSON.parse(saved94),changed94);
    const csv94=(await download('mExport','#btnCsv','94-b-summary.csv')).toString('utf8');
    assert(csv94.includes("'=部の直轄業務")&&csv94.includes('組織'));
    assert.equal(csv94.trimEnd().split(/\r?\n/).length,output94.rows+1);
    const svg94=(await download('mExport','#btnSvg','94-b-elbow.svg')).toString('utf8');
    assert(svg94.includes('接続先の空の課')&&svg94.includes('組織自体・組織間移管')&&!svg94.includes('drop-target'));
    await snap('94-b-organization-transfer');
    await loadJson(path.join(out,'94-b-transfer.json'));
    assert.deepEqual(await snapshot(),changed94);
    report.organization94B=output94;
    pass('#94-B 部→局の実ドラッグ・二段目Esc・組織リンクの右クリック・レイヤー変更・履歴・保存再開・CSV/SVG');

    // #134：組織だけの図を実ドラッグで所属移管し、明示linksなしの保存・再表示・出力を確認する。
    {
      const ids=await page.evaluate(()=>{
        const s=defaultState(),a=mkNode(2,'架空A部'),b=mkNode(2,'架空B部'),section=mkNode(3,'架空移管課'),team=mkNode(4,'架空係');
        section.children=[team];a.children=[section];s.current=[a,b];
        const copy=schema7PlanCopy(s),target=copy.revised.find(n=>n.originId===b.id),moved=copy.revised.find(n=>n.originId===a.id).children[0];
        Object.assign(copy.meta.settings,{visibleLayers:[true,true,true,true,false,true],alignLevel:3,arrowStyle:'curve'});
        setState(copy);ui.selected=null;ui.multi=[];setPanelOpen(false);renderAll();setZoom(.65);
        return {source:section.id,target:target.id,copy:moved.id};
      });
      const before=await snapshot();
      const readArrow=()=>page.evaluate(ids=>{
        const layout=buildSvg('edit'),links=layout.interactionLinks,link=links.find(l=>l.fromId===ids.source&&l.toId===ids.copy);
        const a=layout.anchors.org[ids.source],b=layout.anchors.org[ids.copy];
        const groups=[...document.querySelectorAll('#diagram [data-rel-kind="arrow"]')].filter(e=>link&&JSON.parse(e.dataset.relLinks).includes(link.id));
        const circles=groups.flatMap(e=>[...e.querySelectorAll('circle')]),heads=groups.flatMap(e=>[...e.querySelectorAll('polygon')]);
        const near=(v,w)=>Math.abs(v-w)<.1;
        return {count:links.length,from:link?.fromId,to:link?.toId,kinds:link?[link.fromKind,link.toKind]:[],
          start:!!a&&circles.some(e=>near(+e.getAttribute('cx'),a.x+3)&&(+e.getAttribute('cy')>=a.top+6&&+e.getAttribute('cy')<=a.bottom-6)),
          end:!!b&&heads.some(e=>{const [x,y]=e.getAttribute('points').trim().split(/\s+/)[0].split(',').map(Number);return near(x,b.x-3)&&y>=b.top+6&&y<=b.bottom-6;}),
          paths:groups.flatMap(e=>[...e.querySelectorAll('path')]).filter(e=>e.getAttribute('stroke')!=='transparent').map(e=>e.getAttribute('d')),
          editable:groups.some(e=>e.dataset.kind==='link'||e.querySelector('[data-kind="link"]')),
          legend:layout.legendUsed.has('organization-outer'),
          summary:schema7Analyze(state).rows.filter(r=>r.unit==='organization'&&r.fromId===ids.source&&r.toId===ids.copy).map(r=>r.kind)};
      },ids);
      assert.equal((await readArrow()).count,0);
      await drag(rect('node',ids.source),rect('node',ids.target),()=>assertDropToast('team','所属変更'));
      await apply();
      const after=await snapshot();
      assert.equal(after.links.length,0);assert(after.revised.find(n=>n.id===ids.target).children.some(n=>n.id===ids.copy));
      const actual=await readArrow();assert.equal(actual.count,1);assert.deepEqual([actual.from,actual.to],[ids.source,ids.copy]);
      assert.deepEqual(actual.kinds,['organization','organization']);assert(actual.start&&actual.end&&actual.paths.length&&actual.legend&&!actual.editable);
      assert.equal(actual.summary.length,1);await snap('134-after-drag');
      await click('#btnUndo');assert.deepEqual(await snapshot(),before);assert.equal((await readArrow()).count,0);
      await click('#btnRedo');assert.deepEqual(await snapshot(),after);assert.equal((await readArrow()).count,1);
      assert.deepEqual(JSON.parse(await download('mFile','#btnSave','134-placement.json')),after);
      await loadJson(path.join(out,'134-placement.json'));assert.deepEqual(await snapshot(),after);assert.deepEqual(await readArrow(),actual);
      const svg=(await download('mExport','#btnSvg','134-placement.svg')).toString('utf8');
      assert(actual.paths.every(d=>svg.includes('d="'+d+'"'))&&!svg.includes('data-kind='));
      const png=await download('mExport','#btnPng','134-placement.png');assert.equal(png.subarray(0,8).toString('hex'),'89504e470d0a1a0a');
      await page.evaluate(()=>{window.print=()=>{};}); // 再読込後の標準印刷呼び出しを抑止し、CDP PDFを生成する。
      await menu('mExport','#btnPrint');
      const print=await page.locator('#printArea .printPage').evaluateAll(els=>els.map(el=>el.innerHTML));
      assert(print.length&&print.join('').includes('組織自体・'));for(let i=0;i<print.length;i++)await fs.writeFile(path.join(out,'134-print-'+(i+1)+'.svg'),print[i]);
      // 先行テストが使用したpageのCDP印刷状態を引き継がない、新しいページで同じ本体の印刷DOMからPDFを出力する。
      const printPage=await context.newPage();
      try{
        printPage.on('pageerror',e=>report.errors.push('134 print: '+e.message));
        printPage.on('console',m=>{if(m.type()==='error')report.errors.push('134 print: '+m.text());});
        await printPage.addInitScript(()=>{window.print=()=>{};});
        await printPage.goto(pathToFileURL(path.join(root,'org-transition-maker.html')).href);
        if(await printPage.locator('#newProjectDlg[open]').count())await printPage.locator('#projectCancel').click();
        await printPage.evaluate(s=>{window.print=()=>{};setState(structuredClone(s));renderAll();},after);
        await printPage.evaluate(()=>document.fonts.ready);
        await printPage.evaluate(()=>doPrint());
        if(await printPage.locator('#actionDlg[open] [data-choice="print"]').count())await printPage.locator('#actionDlg[open] [data-choice="print"]').click();
        const printAgain=await printPage.locator('#printArea .printPage').evaluateAll(els=>els.map(el=>el.innerHTML));
        assert.deepEqual(printAgain,print);
        await printPage.pdf({path:path.join(out,'134-print.pdf'),preferCSSPageSize:true,printBackground:true});
        report.csp.push(...await printPage.evaluate(()=>window.__ciCsp||[]));
      }finally{await printPage.close();}
      await page.evaluate(()=>document.querySelector('#printArea').innerHTML='');
      assert.deepEqual(await snapshot(),after);
      report.placement134=actual;await fs.writeFile(path.join(out,'134-result.json'),JSON.stringify(actual,null,2));
      pass('#134 実ドラッグ・組織実端点・Undo/Redo・保存復元・PNG/SVG/印刷');

      // P2-01：手動部折りたたみは業務表示中のみ。既存の所属変更済みfixtureを使う。
      const foldIds=await page.evaluate(s=>{
        const f=structuredClone(s);f.meta.settings.visibleLayers[4]=true;
        setState(f);ui.selected=null;ui.multi=[];renderAll();
        const i=buildIndex(),a=i.get(f.current[0].id),b=i.get(f.revised.find(n=>n.children.length).id);
        return [a.node.id,b.node.id];
      },after);
      const foldSnapshot=await page.evaluate(()=>JSON.stringify([state,undoStack,redoStack,lastSnap,dirty,localStorage.getItem(STORE_KEY)]));
      const foldOutput=await page.evaluate(()=>[buildSvg('preview').svg,buildSvg('export').svg]);
      for(const id of foldIds){
        await page.evaluate(id=>toggleDeptFold(id),id);
        const result=await page.evaluate(id=>{
          const box=document.querySelector('#diagram [data-kind="deptFold"][data-id="'+id+'"]');
          return {text:box?.querySelector('title')?.textContent,count:!!box,lines:buildSvg('edit').interactionLinks.filter(l=>l.placement).length};
        },id);
        assert(result.count&&result.text.includes('遷移リンク 1本（省略）')&&result.lines===0,'#134 P2-01 省略件数と線の消失');
      }
      // SVG titleにも同じ文言があるため、画面に描画されるtextだけを数える。
      const foldedDom=await page.locator('#diagram text').allTextContents();
      assert.equal(foldedDom.filter(t=>t==='遷移リンク 1本（省略）').length,2);
      await snap('134-folded-counts');
      assert.deepEqual(await page.evaluate(()=>[buildSvg('preview').svg,buildSvg('export').svg]),foldOutput);
      for(const id of foldIds)await page.evaluate(id=>toggleDeptFold(id),id);
      assert.equal(await page.evaluate(()=>buildSvg('edit').interactionLinks.filter(l=>l.placement).length),1);
      assert.equal(await page.evaluate(()=>JSON.stringify([state,undoStack,redoStack,lastSnap,dirty,localStorage.getItem(STORE_KEY)])),foldSnapshot);
      pass('#134 P2-01 片側・両側折りたたみ・省略件数・展開・正本と出力不変');
    }

    // #136：実ブラウザの原事象、明示・導出混在、実際に異なる頁の組織リンク。
    {
      const fixture=await page.evaluate(()=>{
        const s=defaultState(),a=mkNode(2,'架空A部'),b=mkNode(2,'架空B部');
        const section=name=>{const n=mkNode(3,name);n.children=[mkNode(4,'架空係')];return n;};
        const moved=section('架空移管課');a.children=[moved,section('架空残留課')];b.children=[section('架空受入課')];s.current=[a,b];
        const copy=schema7PlanCopy(s),dest=copy.revised.find(n=>n.originId===b.id),src=copy.revised.find(n=>n.originId===a.id),target=src.children.shift();
        dest.children.unshift(target);Object.assign(copy.meta.settings,{visibleLayers:[true,true,true,true,false,true],alignLevel:3,arrowStyle:'curve'});
        setState(copy);ui.selected=null;ui.multi=[];setPanelOpen(false);renderAll();setZoom(.65);
        return {data:structuredClone(copy),from:moved.id,to:target.id};
      });
      report.routing136=[];
      for(const style of ['curve','straight','elbow']){
        const result=await page.evaluate(({style,from,to})=>{
          state.meta.settings.arrowStyle=style;ui.selected=null;renderAll();
          const view=buildSvg('edit'),out=buildSvg('export'),base=buildSvg('export',{accessBaseline:true});
          const link=view.interactionLinks.find(l=>l.placement&&l.fromId===from&&l.toId===to),a=view.anchors.org[from],b=view.anchors.org[to];
          const groups=[...document.querySelectorAll('#diagram [data-rel-kind="arrow"]')].filter(e=>link&&JSON.parse(e.dataset.relLinks).includes(link.id));
          const start=groups.flatMap(e=>[...e.querySelectorAll('circle')]).find(e=>Math.abs(+e.getAttribute('cx')-a.x-3)<.1);
          const end=groups.flatMap(e=>[...e.querySelectorAll('polygon')]).map(e=>e.getAttribute('points').trim().split(/\s+/)[0].split(',').map(Number)).find(p=>Math.abs(p[0]-b.x+3)<.1);
          return {style,start:start?Math.abs(+start.getAttribute('cy')-a.y):0,end:end?Math.abs(end[1]-b.y):0,
            width:out.W,baseWidth:base.W,fallback:!!out.accessFallback,retries:out.accessStats?.retries,links:view.interactionLinks.length,
            editable:groups.some(e=>e.dataset.kind==='link'||e.querySelector('[data-kind="link"]')),svg:out.svg};
        },{style,from:fixture.from,to:fixture.to});
        assert(result.start>=8&&result.end>=8&&!result.fallback&&result.links===1&&!result.editable);
        assert(result.width-result.baseWidth<=48&&result.retries<=4&&!result.svg.includes('data-kind='));
        await fs.writeFile(path.join(out,'136-'+style+'.svg'),result.svg);
        delete result.svg;report.routing136.push(result);
      }
      await page.evaluate(()=>{state.meta.settings.arrowStyle='curve';renderAll();});
      await snap('136-original-improved');
      const svg=await download('mExport','#btnSvg','136-original.svg');
      assert(svg.toString('utf8').includes('組織自体・'));
      const png=await download('mExport','#btnPng','136-original.png');
      assert.equal(png.subarray(0,8).toString('hex'),'89504e470d0a1a0a');
      const mixed=await page.evaluate(f=>{
        const next=structuredClone(f.data),id=newObjectId(next);
        next.links.push({id,fromId:f.from,toId:f.to,relation:'coverage',color:''});
        setState(next);ui.selected=null;setPanelOpen(false);renderAll();setZoom(.65);return {id,data:structuredClone(next)};
      },fixture);
      const actualPoint=async(id,side)=>page.evaluate(({id,side})=>{
        const paths=[...document.querySelectorAll('#diagram .linkhit')].filter(e=>e.dataset.id===id);
        const p=side==='a'?paths[0]:paths.at(-1);if(!p)return null;
        const nums=p.getAttribute('d').match(/-?\d+(?:\.\d+)?/g)?.map(Number)||[];
        if(nums.length<8)return null;
        const point=new DOMPoint((nums[2]+nums[4])/2,(nums[3]+nums[5])/2).matrixTransform(p.getScreenCTM());
        const target=document.elementFromPoint(point.x,point.y)?.closest('[data-kind]');
        return {x:point.x,y:point.y,id:target?.dataset.id,kind:target?.dataset.kind};
      },{id,side});
      for(const style of ['curve','straight','elbow']){
        await page.evaluate(style=>{state.meta.settings.arrowStyle=style;ui.selected=null;setPanelOpen(false);renderAll();setZoom(.65);},style);
        const layout=await page.evaluate(()=>{const p=buildSvg('edit');return {fallback:!!p.accessFallback,changed:p.accessPlan?.changed,links:p.interactionLinks.length,placement:p.interactionLinks.filter(l=>l.placement).length};});
        assert(!layout.fallback&&layout.changed&&layout.links===2&&layout.placement===1,'#136 通常混在で改善を断念しない');
        const before=await snapshot();
        for(const side of ['a','b']){
          let p=await actualPoint(mixed.id,side);
          assert(p&&p.id===mixed.id&&p.kind==='link','#136 実アクセス中央の当たり判定 '+style+' '+side);
          await page.mouse.click(p.x,p.y);assert.equal(await page.evaluate(()=>ui.selected?.id),mixed.id);
          await page.evaluate(()=>{ui.selected=null;setPanelOpen(false);renderAll();});
          p=await actualPoint(mixed.id,side);assert(p&&p.id===mixed.id);
          await page.mouse.click(p.x,p.y,{button:'right'});assert.equal(await page.evaluate(()=>ui.selected?.id),mixed.id);
          await page.keyboard.press('Escape');
          await page.evaluate(()=>{ui.selected=null;setPanelOpen(false);renderAll();});
        }
        assert.deepEqual(await snapshot(),before);
      }
      await snap('136-mixed');
      // 明示リンク2本の実操作。導出混在とは別条件。
      const two=await page.evaluate(()=>{
        const d=defaultState(),a=mkNode(2,'架空A部'),b=mkNode(2,'架空B部');
        const section=name=>{const n=mkNode(3,name);n.children=[mkNode(4,'架空係')];return n;};
        const m=section('架空移管課');a.children=[m,section('架空残留課')];b.children=[section('架空受入課'),section('架空受入課2')];d.current=[a,b];
        const s=schema7PlanCopy(d),dest=s.revised.find(n=>n.originId===b.id);
        for(const n of dest.children)s.links.push({id:newObjectId(s),fromId:m.id,toId:n.id,relation:'organization',color:''});
        Object.assign(s.meta.settings,{visibleLayers:[true,true,true,true,false,true],alignLevel:3});
        setState(s);ui.selected=null;setPanelOpen(false);renderAll();setZoom(.65);return s.links.map(l=>l.id);
      });
      for(const style of ['curve','straight','elbow']){
        await page.evaluate(style=>{state.meta.settings.arrowStyle=style;ui.selected=null;setPanelOpen(false);renderAll();setZoom(.65);},style);
        const before=await snapshot();
        assert(await page.evaluate(()=>{const p=buildSvg('edit');return !p.accessFallback&&p.accessPlan?.changed&&p.interactionLinks.length===2;}),'#136 明示2本の通常改善 '+style);
        for(const id of two)for(const side of ['a','b']){
          let p=await actualPoint(id,side);assert(p?.id===id&&p.kind==='link','#136 近接明示の実当たり '+style+' '+side);
          await page.mouse.click(p.x,p.y);assert.equal(await page.evaluate(()=>ui.selected?.id),id);
          await page.evaluate(()=>{ui.selected=null;setPanelOpen(false);renderAll();});
          p=await actualPoint(id,side);assert(p?.id===id);
          await page.mouse.click(p.x,p.y,{button:'right'});assert.equal(await page.evaluate(()=>ui.selected?.id),id);
          await page.keyboard.press('Escape');await page.evaluate(()=>{ui.selected=null;setPanelOpen(false);renderAll();});
        }
        assert.deepEqual(await snapshot(),before);
      }
      await snap('136-two-explicit');
      // P3: 既存の明示2本fixtureで増分あり成功（再試行上限近傍）と別高さ直線を固定。
      const boundary=await page.evaluate(()=>{
        state.meta.settings.arrowStyle='straight';ui.selected=null;renderAll();
        const saved=JSON.stringify(state),base=buildSvg('export',{accessBaseline:true}),next=buildSvg('export');
        const extra=Object.entries(next.structureWidths).flatMap(([side,values])=>values.map((v,i)=>Math.max(0,v-base.structureWidths[side][i])));
        const view=buildSvg('edit'),different=view.interactionLinks.some(l=>view.anchors.org[l.fromId]?.y!==view.anchors.org[l.toId]?.y);
        const measure=baseline=>{const start=performance.now();for(let i=0;i<5;i++)buildSvg('export',baseline?{accessBaseline:true}:{});return (performance.now()-start)/5;};
        return {fallback:!!next.accessFallback,retries:next.accessStats?.retries,attempts:next.accessStats?.attempts,extra,
          width:next.W-base.W,different,baseMs:measure(true),nextMs:measure(false),same:JSON.stringify(state)===saved};
      });
      assert(!boundary.fallback&&boundary.width>0&&boundary.width<=48&&boundary.retries>=3&&boundary.retries<=4&&boundary.extra.every(v=>v<=24)&&boundary.extra.reduce((a,b)=>a+b,0)<=48&&boundary.different&&boundary.same,'#136 P3 増分あり上限近傍・別高さ直線');
      assert([boundary.baseMs,boundary.nextMs].every(v=>Number.isFinite(v)&&v>=0),'#136 P3 実測時間');
      report.routing136Boundary=boundary;
      // 付箋・係括弧・箱のある同一図で、既存の操作対象を維持する。
      const protectedFixture=await page.evaluate(()=>{
        const d=defaultState(),a=mkNode(2,'架空A部'),b=mkNode(2,'架空B部'),c=mkNode(2,'架空C部');
        const section=name=>{const n=mkNode(3,name);n.children=[mkNode(4,'架空係')];return n;};
        const m=section('架空移管課'),n=section('架空保護課'),team=n.children[0];team.children=[mkNode(5,'架空業務')];
        a.children=[m,section('架空残留課')];b.children=[section('架空受入課')];c.children=[n];d.current=[a,b,c];
        const s=schema7PlanCopy(d),dest=s.revised.find(n=>n.originId===b.id),src=s.revised.find(n=>n.originId===a.id),ct=s.revised.find(n=>n.originId===c.id).children[0].children[0];
        dest.children.unshift(src.children.shift());
        const linkId=newObjectId(s);s.links.push({id:linkId,fromId:team.id,toId:ct.id,relation:'coverage',color:''});
        const noteId=newObjectId(s);s.notes.push({id:noteId,targetId:team.id,text:'架空メモ',color:'yellow'});
        Object.assign(s.meta.settings,{visibleLayers:[true,true,true,true,true,true],alignLevel:3,arrowStyle:'straight',includeNotes:true});
        setState(s);ui.selected=null;ui.multi=[];setPanelOpen(false);renderAll();setZoom(.5);
        const view=buildSvg('edit'),out=buildSvg('export');
        return {linkId,noteId,boxId:m.id,ok:!view.accessFallback&&view.accessPlan?.changed&&!out.accessFallback&&out.legendUsed.has('team-inner')&&out.legendUsed.has('note')&&view.interactionLinks.some(l=>l.placement)};
      });
      assert(protectedFixture.ok,'#136 P3 付箋・係括弧のある通常改善');
      const protectedBefore=await snapshot();
      for(const [kind,id] of [['note',protectedFixture.noteId],['node',protectedFixture.boxId]]){
        await page.locator('#diagram rect[data-kind="'+kind+'"][data-id="'+id+'"]:not(.hitpad)').click();
        assert.deepEqual(await page.evaluate(()=>ui.selected),{kind,id});
        await page.evaluate(()=>{ui.selected=null;setPanelOpen(false);renderAll();});
      }
      // 係包括の実線中心のクリックで別の移管リンクに吸われないことを確認。
      const coverage=page.locator('#diagram .linkhit[data-id="'+protectedFixture.linkId+'"]').first();
      await coverage.scrollIntoViewIfNeeded();
      const coveragePoint=await coverage.evaluate(p=>{const q=p.getPointAtLength(p.getTotalLength()/2),v=new DOMPoint(q.x,q.y).matrixTransform(p.getScreenCTM());return {x:v.x,y:v.y,id:document.elementFromPoint(v.x,v.y)?.closest('[data-kind]')?.dataset.id};});
      assert.equal(coveragePoint.id,protectedFixture.linkId);
      await page.mouse.click(coveragePoint.x,coveragePoint.y);
      assert.equal(await page.evaluate(()=>ui.selected?.id),protectedFixture.linkId);
      assert.deepEqual(await snapshot(),protectedBefore);
      await snap('136-protected-operations');
      pass('#136 P3 増分あり上限近傍・時間比較・付箋・箱・係包括の実操作');
      pass('#136 近接明示2本の3線種・左右の実クリック/右クリック');
      // 別帯の固定直線がアクセス境界へ侵入する実スキーマ7合成例。
      const fixedBoundary=await page.evaluate(()=>{
        const d=defaultState();
        const section=name=>{const n=mkNode(3,name),t=mkNode(4,'架空係');t.children=[mkNode(5,'架空業務')];n.children=[t];return n;};
        for(let i=0;i<15;i++){const p=mkNode(2,'架空部'+i);p.children=[section('架空課'+i),section('架空残留課'+i)];d.current.push(p);}
        const s=schema7PlanCopy(d);
        s.revised[2].children.unshift(s.revised[1].children.shift());
        const target=section('架空新規課');s.revised[0].children.push(target);
        s.links.push({id:newObjectId(s),fromId:d.current[14].children[0].children[0].children[0].id,toId:target.children[0].children[0].id,relation:'individual',color:''});
        Object.assign(s.meta.settings,{visibleLayers:[true,true,true,true,true,true],alignLevel:3,arrowStyle:'straight'});
        setState(schema7Parse(JSON.stringify(s)));
        ui.selected=null;ui.multi=[];setPanelOpen(false);renderAll();
        const saved=JSON.stringify(state);
        const modes=['edit','preview','export'].map(mode=>{
          const base=buildSvg(mode,{accessBaseline:true}),out=buildSvg(mode);
          return {mode,fallback:!!out.accessFallback,reason:out.accessStats?.reason,same:out.svg===base.svg&&out.W===base.W&&out.H===base.H};
        });
        return {modes,unchanged:saved===JSON.stringify(state)};
      });
      assert(fixedBoundary.unchanged&&fixedBoundary.modes.every(v=>v.fallback&&v.reason==='fixed-boundary'&&v.same),'#136 固定直線の境界競合は画面・プレビュー・出力で完全復帰');
      report.routing136FixedBoundary=fixedBoundary;
      await snap('136-fixed-boundary-fallback');
      pass('#136 固定直線境界の別帯実例・完全復帰と正本保護');
      // 密集例は全頁を基準へ戻し、印刷前の選択を実UIで確認する。
      const densePrint=await page.evaluate(f=>{
        const s=structuredClone(f.data),dest=s.revised.at(-1);
        for(let i=0;i<6;i++){const n=mkNode(3,'架空密集先'+i);n.children=[mkNode(4,'架空係')];dest.children.push(n);s.links.push({id:newObjectId(s),relation:'organization',fromId:f.from,toId:n.id,color:''});}
        setState(s);ui.selected=null;setPanelOpen(false);renderAll();
        const base=makePrintPagesBase(),out=makePrintPages();window.__print136=0;window.print=()=>{window.__print136++;};
        return {pages:out?.length,all:!!base&&out?.length===base.length&&out.every((p,i)=>p.accessFallback&&p.svg===base[i].svg&&p.W===base[i].W&&p.H===base[i].H)};
      },fixture);
      assert(densePrint.pages>1&&densePrint.all,'#136 密集印刷全頁が基準一致');
      const denseBefore=await snapshot();
      await page.evaluate(()=>doPrint());await page.locator('#actionDlg[open]').waitFor();
      assert((await page.locator('#actionSummary').innerText()).includes('従来の経路'));
      await page.locator('#actionDlg[open] [data-choice="cancel"]').click();
      assert.equal(await page.evaluate(()=>window.__print136),0);
      await page.evaluate(()=>doPrint());await page.locator('#actionDlg[open] [data-choice="print"]').click();
      assert.equal(await page.evaluate(()=>window.__print136),1);
      assert.equal(await page.locator('#printArea .printPage').count(),densePrint.pages);
      await page.evaluate(()=>{document.querySelector('#printArea').innerHTML='';window.print=()=>{};});
      assert.deepEqual(await snapshot(),denseBefore);
      pass('#136 密集印刷の全頁基準復帰・事前警告・中止と続行');
      // 通常改善と密集復帰が混在する部別ZIP。各実PNG生成に渡るSVGを基準と照合。
      const zipCase=await page.evaluate(()=>{
        const d=defaultState(),a=mkNode(2,'架空A部'),b=mkNode(2,'架空B部'),c=mkNode(2,'架空C部'),e=mkNode(2,'架空D部');
        const section=name=>{const n=mkNode(3,name);n.children=[mkNode(4,'架空係')];return n;};
        const moved=section('架空移管課'),dense=section('架空密集課');a.children=[moved,section('架空残留課')];b.children=[section('架空受入課')];c.children=[dense,section('架空残留課')];e.children=[section('架空受入課')];d.current=[a,b,c,e];
        const s=schema7PlanCopy(d),dest=s.revised.find(n=>n.originId===b.id),src=s.revised.find(n=>n.originId===a.id),dest2=s.revised.find(n=>n.originId===e.id),src2=s.revised.find(n=>n.originId===c.id);
        dest.children.unshift(src.children.shift());dest2.children.unshift(src2.children.shift());
        for(let i=0;i<6;i++){const n=section('架空密集先'+i);dest2.children.push(n);s.links.push({id:newObjectId(s),relation:'organization',fromId:dense.id,toId:n.id,color:''});}
        Object.assign(s.meta.settings,{visibleLayers:[true,true,true,true,false,true],alignLevel:3,arrowStyle:'curve'});
        setState(s);ui.selected=null;setPanelOpen(false);ui.slideExport=true;renderAll();
        const plan=departmentExportPlan('current','all'),layouts=plan.map(deptScope=>imageLayout({deptScope},true)),baseline=plan.map(deptScope=>imageLayout({deptScope,accessBaseline:true},true));
        const original=toPngBlob,seen=[];window.__routingZip136={original,seen};
        toPngBlob=async layout=>{const base=baseline[seen.length];seen.push(!!base&&layout.svg===base.svg&&layout.W===base.W&&layout.H===base.H&&layout.W*9===layout.H*16);return original(layout);};
        return {count:plan.length,improved:layouts.filter(p=>!p.accessFallback&&p.accessPlan?.changed).length,fallback:layouts.filter(p=>p.accessFallback).length};
      });
      try{
        assert(zipCase.improved>0&&zipCase.fallback>0,'#136 通常改善と密集復帰の混在fixture');
        const before=await snapshot();
        await menu('mExport','#btnDeptZip');
        await page.locator('input[name="zipSide"][value="current"]').check();await page.locator('input[name="zipRange"][value="all"]').check();
        const [zip]=await Promise.all([page.waitForEvent('download',{timeout:90000}),click('#deptZipRun')]);
        await zip.saveAs(path.join(out,'136-fallback-departments.zip'));assert.equal(await zip.failure(),null);
        await page.waitForFunction(()=>!ui.zipBusy);
        const actual=await page.evaluate(()=>({seen:window.__routingZip136.seen,warning:document.querySelector('#toast').textContent}));
        assert.equal(actual.seen.length,zipCase.count);assert(actual.seen.every(Boolean)&&actual.warning.includes('従来の経路'),'#136 16:9部別ZIP全対象の基準復帰と警告');
        const bytes=await fs.readFile(path.join(out,'136-fallback-departments.zip'));
        assert.equal(bytes.readUInt32LE(0),0x04034b50);assert.equal(bytes.readUInt16LE(bytes.length-12),zipCase.count);
        assert.deepEqual(await snapshot(),before);report.routingZip136={...zipCase,allBaseline:true,warning:true};
      }finally{await page.evaluate(()=>{toPngBlob=window.__routingZip136.original;delete window.__routingZip136;ui.slideExport=false;});}
      pass('#136 16:9部別ZIP全対象の基準復帰・実PNG生成・警告・正本保護');
      // 異なる既存対応行をまたぐ実組織リンク。ページ番号を直接与えない。
      const ids=await page.evaluate(()=>{
        const d=defaultState();
        for(let i=0;i<16;i++){const dept=mkNode(2,'架空部'+i),section=mkNode(3,'架空課'+i);section.children=[mkNode(4,'架空係')];dept.children=[section];d.current.push(dept);}
        const copy=schema7PlanCopy(d),from=d.current[0].children[0].id,to=copy.revised.at(-1).children[0].id;
        copy.links.push({id:newObjectId(copy),relation:'organization',fromId:from,toId:to,color:''});
        Object.assign(copy.meta.settings,{visibleLayers:[true,true,true,true,false,true],alignLevel:2,arrowStyle:'curve',printPaper:'A4'});
        setState(copy);ui.selected=null;setPanelOpen(false);renderAll();window.print=()=>{};return {from,to};
      });
      report.print136=[];
      for(const paper of ['A4','A3']){
        const p=await page.evaluate(({ids,paper})=>{
          state.meta.settings.printPaper=paper;const pages=makePrintPages(),from=pages.findIndex(p=>p.anchors.org[ids.from]),to=pages.findIndex(p=>p.anchors.org[ids.to]);
          return {from,to,pages:pages.map(p=>({W:p.W,H:p.H,svg:p.svg,fallback:!!p.accessFallback}))};
        },{ids,paper});
        assert(p.from>=0&&p.to>=0&&p.from!==p.to,'#136 実組織端点の跨ページ');
        assert(p.pages[p.from].svg.includes((p.to+1)+'頁#1')&&p.pages[p.to].svg.includes((p.from+1)+'頁#1'));
        assert(p.pages.every(v=>v.W===p.pages[0].W&&v.H===p.pages[0].H&&!v.svg.includes('data-kind=')));
        await menu('mExport','#btnPrint');
        const rendered=await page.locator('#printArea .printPage').evaluateAll(els=>els.map(el=>el.innerHTML));
        assert.equal(rendered.length,p.pages.length);
        for(let i=0;i<rendered.length;i++)await fs.writeFile(path.join(out,'136-'+paper+'-page-'+(i+1)+'.svg'),rendered[i]);
        // #134と同様、既存のCDP印刷状態を引き継がない独立ページを用紙ごとに用意する。
        const printState=await snapshot(),printPage=await context.newPage();
        try{
          printPage.on('pageerror',e=>report.errors.push('136 print '+paper+': '+e.message));
          printPage.on('console',m=>{if(m.type()==='error')report.errors.push('136 print '+paper+': '+m.text());});
          await printPage.addInitScript(()=>{window.print=()=>{};});
          await printPage.goto(pathToFileURL(path.join(root,'org-transition-maker.html')).href);
          if(await printPage.locator('#newProjectDlg[open]').count())await printPage.locator('#projectCancel').click();
          await printPage.evaluate(s=>{window.print=()=>{};setState(structuredClone(s));renderAll();},printState);
          await printPage.evaluate(()=>document.fonts.ready);
          await printPage.evaluate(()=>doPrint());
          if(await printPage.locator('#actionDlg[open] [data-choice="print"]').count()){
            assert((await printPage.locator('#actionSummary').innerText()).includes('従来の経路'));
            await printPage.locator('#actionDlg[open] [data-choice="print"]').click();
          }
          const printAgain=await printPage.locator('#printArea .printPage').evaluateAll(els=>els.map(el=>el.innerHTML));
          assert.deepEqual(printAgain,rendered,'#136 独立印刷頁のDOMは本体操作結果と一致 '+paper);
          const pdf=await printPage.pdf({path:path.join(out,'136-cross-'+paper+'.pdf'),preferCSSPageSize:true,printBackground:true});
          assert.equal(pdf.subarray(0,5).toString('ascii'),'%PDF-');
          report.csp.push(...await printPage.evaluate(()=>window.__ciCsp||[]));
        }finally{await printPage.close();}
        await page.evaluate(()=>document.querySelector('#printArea').innerHTML='');
        report.print136.push({paper,from:p.from+1,to:p.to+1,pages:p.pages.length,fallback:p.pages.some(v=>v.fallback)});
      }
      pass('#136 原事象3線種・明示と導出の実アクセス操作・PNG/SVG・実跨ページA4/A3 PDF');
    }

    // #94-B 独立レビューP1。以前に作成した組織対応と、後から追加した同名業務を保持する。
    const p1=await page.evaluate(()=>{
      const d=defaultState(),c=mkNode(1,'現行局'),old=mkNode(1,'改正後の旧所属局'),to=mkNode(1,'改正後の受入局');
      const dept=mkNode(2,'現行部'),copy=mkNode(2,'対応部'),a=mkNode(3,'現行課A'),b=mkNode(3,'独自名の課B','renamed');
      b.prevName='改正後の旧名称';copy.originId=dept.id;
      dept.children=[a];copy.children=[b];c.children=[dept];old.children=[copy];d.current=[c];d.revised=[old,to];
      addTransition(d,a.id,b.id,'organization');
      const aw=mkTask('後から登録した同名業務'),bw=mkTask(aw.text);a.children=[aw];b.children=[bw];
      const note={id:newObjectId(d),targetId:b.id,text:'課Bの既存付箋',color:'yellow'};d.notes=[note];
      setState(d);setPanelOpen(false);renderAll();setZoom(.55);
      return {dept:dept.id,copy:copy.id,to:to.id,a:a.id,b:b.id,aw:aw.id,bw:bw.id,note:note.id};
    });
    const originalP1=await snapshot(),historyP1=await stable80();
    const dragP1=()=>drag(rect('node',p1.dept),rect('node',p1.to),()=>assertDropToast('team','所属変更'));
    await dragP1();await page.locator('#actionDlg[open]').waitFor();
    assert((await page.locator('#actionItems').innerText()).includes('組織対応を再利用'));
    await page.keyboard.press('Escape');assert.deepEqual(await snapshot(),originalP1);assert.equal(await stable80(),historyP1);
    await dragP1();await apply();
    const movedP1=await snapshot();
    assert.deepEqual(movedP1.revised[0].children,[]);
    assert.deepEqual(movedP1.revised[1].children,originalP1.revised[0].children);
    assert.deepEqual(movedP1.links,originalP1.links);assert.deepEqual(movedP1.notes,originalP1.notes);
    const outputP1=await page.evaluate(ids=>{
      const analysis=schema7Analyze(state);
      const work=id=>isRow(analysis.index.get(id));
      return {ids,leaks:analysis.leaks.filter(work),orphans:analysis.orphans.filter(work),
        links:analysis.rows.filter(r=>r.unit==='organization'&&r.fromId===ids.a&&r.toId===ids.b).length,
        rows:schema7SummaryRows(state,analysis).length,history:undoStack.length};
    },p1);
    assert.deepEqual(outputP1.leaks,[p1.aw]);assert.deepEqual(outputP1.orphans,[p1.bw]);
    assert.equal(outputP1.links,1);assert.equal(outputP1.history,1);
    assert.deepEqual(JSON.parse(await download('mFile','#btnSave','94-b-p1-transfer.json')),movedP1);
    const csvP1=(await download('mExport','#btnCsv','94-b-p1-summary.csv')).toString('utf8').trimEnd().split(/\r?\n/);
    assert.equal(csvP1.length,outputP1.rows);
    assert(csvP1.every(row=>row.split(',').length===14));
    assert.equal(csvP1.filter(row=>row.includes('現行課A')&&row.includes('独自名の課B')&&row.endsWith(',組織')).length,1);
    report.organization94BReviewP1=outputP1;
    pass('#94-B P1 既存組織対応つきの部→局・取消・課B再利用・業務警告・14列CSV');


    // #94-C 正式タグそのものをfile://で起動し、旧アプリの保存機能で生成したJSONを変換。
    const converterDir=await fs.mkdtemp(path.join(require('node:os').tmpdir(),'otm-converter-'));
    const sha256=buf=>require('node:crypto').createHash('sha256').update(buf).digest('hex');
    const collectCsp=async()=>report.csp.push(...await page.evaluate(()=>window.__ciCsp||[]));
    report.converter94C=[];
    try{
      const tags=[['v1.0.0','a55b65901f5c585ed39eb8bc84e0f5730b8ac084'],['v1.0.1','e76b458b7f0dfb85d29935c0b6d38ccb85e707ee']];
      const git=(...args)=>require('node:child_process').execFileSync('git',args,{cwd:root,maxBuffer:8*1024*1024});
      for(const [tag,sha] of tags){
        assert.equal(git('rev-parse',tag+'^{commit}').toString().trim(),sha);
        const oldPath=path.join(converterDir,tag+'.html');
        await fs.writeFile(oldPath,git('show',sha+':org-transition-maker.html'));
        await collectCsp();await page.goto(pathToFileURL(oldPath).href);
        if(await page.locator('#newProjectDlg[open]').isVisible()){await click('#projectBlank');if(await page.locator('#projectPresetCreate').isVisible())await click('#projectPresetCreate');}
        const ids=await page.evaluate(()=>{
          const s=defaultState();
          const add=(side,name)=>{
            const d=mkNode(0,name+'部'),sec=mkNode(1,name+'課'),team=mkNode(2,name+'係');
            d.children=[sec];sec.children=[team];s[side].push(d);return {d,sec,team};
          };
          const a=add('current','架空現行'),b=add('revised','架空改正後');
          b.d.originId=a.d.id;b.sec.originId=a.sec.id;b.sec.status='renamed';b.sec.prevName=a.sec.name;b.sec.note='注釈保持';
          const w=mkTask('通常業務'),x=mkTask('通常業務'),p=mkTask('詳細業務'),q=mkTask('詳細業務');
          p.details=[mkDetail('受付'),mkDetail('保存')];q.details=[mkDetail('受付'),mkDetail('保存')];
          q.originId=p.id;q.details.forEach((n,i)=>n.originId=p.details[i].id);
          const split=mkTask('分割先'),merge=mkTask('統合元'),abolished=mkTask('廃止','abolished'),fresh=mkTask('新設','new');
          a.team.tasks=[w,p,merge,abolished];b.team.tasks=[x,q,split,fresh];
          // 係包括と明示個別の重複・分割統合。名称一致ではなく実IDを保存する。
          const link=(fromType,fromId,toType,toId,color='')=>({id:uid('link'),fromType,fromId,toType,toId,color});
          s.links=[link('team',a.team.id,'team',b.team.id,'#123456'),link('task',w.id,'task',x.id),link('task',w.id,'task',split.id),link('task',merge.id,'task',x.id)];
          const a2=mkNode(2,'空組織'),b2=mkNode(2,'空組織');b2.originId=a2.id;a.sec.children.push(a2);b.sec.children.push(b2);
          const c=mkNode(2,'包括元'),z=mkTask('包括業務'),t=mkTask('包括先');c.tasks=[z];a.sec.children.push(c);b.team.tasks.push(t);
          s.links.push(link('team',c.id,'task',t.id),link('detail',p.details[0].id,'detail',q.details[0].id));
          s.notes=[{id:uid('note'),targetId:w.id,text:'付箋 <img src=x>',color:'pink'}];
          s.meta.title='架空の旧版変換試験';s.meta.settings.showDetails=false;s.meta.settings.includeNotes=true;s.meta.settings.hidden=[a.d.id];s.meta.settings.alignLevel=2;
          setState(s);renderAll();return {w:w.id,x:x.id,split:split.id,merge:merge.id,abolished:abolished.id,fresh:fresh.id,empty:a2.id,emptyTo:b2.id,coverage:c.id,coverageWork:z.id,coverageTo:t.id,detailFrom:p.details[0].id,detailTo:q.details[0].id};
        });
        const oldName='94-c-'+tag+'-old.json',oldFile=path.join(out,oldName);
        const raw=await download('mFile','#btnSave',oldName);assert.equal(JSON.parse(raw).schemaVersion,6);
        const oldHash=sha256(raw),old=JSON.parse(raw);
        const oldChecks=await page.evaluate(()=>runChecks());
        await download('mExport','#btnCsv','94-c-'+tag+'-old.csv');
        // 旧版で実際に保存した安全な省略・名称付き候補・参照付き拒否データ。
        await page.evaluate(()=>{
          const sec=mkNode(1,''),team=mkNode(2,'');sec.skip=true;team.skip=true;
          team.tasks=[mkTask('直轄業務')];sec.children=[team];state.current[0].children.push(sec);
          const named=mkNode(2,'実在確認が必要な係');named.skip=true;state.current[0].children[0].children.push(named);
          renderAll();
        });
        const warningName='94-c-'+tag+'-warning-old.json';
        await download('mFile','#btnSave',warningName);
        await page.evaluate(()=>{
          const team=state.current[0].children.at(-1).children[0];
          state.notes.push({id:uid('note'),targetId:team.id,text:'省略組織への参照',color:'blue'});renderAll();
        });
        const rejectName='94-c-'+tag+'-reject-old.json';await download('mFile','#btnSave',rejectName);
        await collectCsp();
        await page.goto(pathToFileURL(path.join(root,'org-transition-json-converter.html')).href);
        const choose=async name=>{
          await page.locator('#file').setInputFiles(path.join(out,name));
          await page.waitForFunction(()=>document.querySelector('#status').className!=='neutral');
        };
        await choose(oldName);assert.equal(await page.locator('#status').getAttribute('class'),'ok');assert(await page.locator('#save').isDisabled());
        await page.screenshot({path:path.join(out,'94-c-'+tag+'-normal.png'),fullPage:true,animations:'disabled'});
        await page.locator('#confirm').check();assert(await page.locator('#save').isEnabled());
        await click('#cancel');assert(await page.locator('#save').isDisabled());
        assert.equal(await page.locator('#selectedFile').innerText(),'未選択');
        await choose(oldName);await page.locator('#confirm').check();
        const [picker]=await Promise.all([page.waitForEvent('filechooser'),click('#choose')]);
        assert(await page.locator('#save').isDisabled());
        await picker.setFiles([]);assert(await page.locator('#save').isDisabled());
        await choose(warningName);assert.equal(await page.locator('#status').getAttribute('class'),'warn');
        assert((await page.locator('#result').innerText()).includes('実在確認が必要な係'));await page.screenshot({path:path.join(out,'94-c-'+tag+'-warning.png'),fullPage:true,animations:'disabled'});
        await page.locator('#confirm').check();const [warningDownload]=await Promise.all([page.waitForEvent('download'),click('#save')]);
        await warningDownload.saveAs(path.join(out,'94-c-'+tag+'-warning-new.json'));
        await choose(rejectName);assert.equal(await page.locator('#status').getAttribute('class'),'bad');
        assert.equal(await page.locator('#selectedFile').innerText(),rejectName);
        assert((await page.locator('#status').innerText()).includes('［ファイル］→［保存］'));
        assert((await page.locator('#status').innerText()).includes('必要な情報を残したまま'));
        assert(await page.locator('#save').isDisabled());assert(await page.locator('#confirm').isDisabled());await page.screenshot({path:path.join(out,'94-c-'+tag+'-reject.png'),fullPage:true,animations:'disabled'});
        const rejection=await page.locator('#status').innerText();
        await page.locator('#file').setInputFiles({name:'bad.json',mimeType:'application/json',buffer:Buffer.from('{')});
        await page.waitForFunction(()=>document.querySelector('#status').className==='bad');assert(await page.locator('#save').isDisabled());
        assert.equal(await page.locator('#selectedFile').innerText(),'bad.json');
        assert(await page.locator('#confirm').isDisabled());
        await choose(oldName);assert.equal(await page.locator('#selectedFile').innerText(),oldName);await page.locator('#confirm').check();
        const [converted]=await Promise.all([page.waitForEvent('download'),click('#save')]);
        assert(converted.suggestedFilename().endsWith('-schema7.json'));
        const newName='94-c-'+tag+'-new.json';await converted.saveAs(path.join(out,newName));assert.equal(await converted.failure(),null);
        const n=JSON.parse(await fs.readFile(path.join(out,newName)));
        assert.equal(await page.evaluate(()=>window.__converterStorageReads),0);
        assert.equal(sha256(await fs.readFile(oldFile)),oldHash);
        const flatten=(s,legacy)=>{
          const out=[];const walk=(nodes,layer,side,parents)=>{for(const node of nodes){
            const l=legacy?layer:node.layer;
            const {children,tasks,details,skip,layer:ignored,...attrs}=node;
            out.push({layer:l,side,parents,attrs});
            walk((legacy&&l===4?tasks:l===5?details:children)||[],l+1,side,[...parents,node.id]);
          }};for(const side of ['current','revised'])walk(s[side],2,side,[]);return out;
        };
        assert.deepEqual(flatten(n,false),flatten(old,true));
        assert.deepEqual(n.notes,old.notes);
        assert.deepEqual(n.links,old.links.map(({fromType,toType,...l})=>({...l,relation:fromType==='team'?'coverage':'individual'})));
        assert.deepEqual(n.meta.headers,['局',...old.meta.headers,'詳細']);
        assert.deepEqual(n.meta.settings.diagramWidths,[112,...old.meta.settings.diagramWidths]);assert.equal(n.meta.settings.visibleLayers[5],false);
        const warned=JSON.parse(await fs.readFile(path.join(out,'94-c-'+tag+'-warning-new.json')));
        assert(flatten(warned,false).some(e=>e.attrs.text==='直轄業務'&&e.parents.length===1));
        assert(flatten(warned,false).some(e=>e.attrs.name==='実在確認が必要な係'));
        await collectCsp();await page.goto(pathToFileURL(path.join(root,'org-transition-maker.html')).href);
        if(await page.locator('#newProjectDlg[open]').isVisible()){await click('#projectBlank');await click('#projectPresetCreate');}
        await loadJson(path.join(out,newName));await page.waitForFunction(id=>state.diagramId===id,n.diagramId);
        assert.deepEqual(await snapshot(),n);
        const analysis=await page.evaluate(()=>{const a=schema7Analyze(state);return {leaks:a.leaks,orphans:a.orphans,rows:a.rows.map(r=>({fromId:r.fromId,toId:r.toId,kind:r.kind,unit:r.unit}))};});
        for(const [fromId,toId] of [[ids.w,ids.x],[ids.w,ids.split],[ids.merge,ids.x],[ids.empty,ids.emptyTo],[ids.coverageWork,ids.coverageTo],[ids.detailFrom,ids.detailTo]])assert(analysis.rows.some(r=>r.fromId===fromId&&r.toId===toId));
        const csv=(await download('mExport','#btnCsv','94-c-'+tag+'-new.csv')).toString('utf8').trimEnd();
        assert(csv.split(/\r?\n/).every(row=>row.split(',').length===14));
        const saved=await download('mFile','#btnSave','94-c-'+tag+'-resaved.json');assert.deepEqual(JSON.parse(saved),n);
        await loadJson(path.join(out,'94-c-'+tag+'-resaved.json'));assert.deepEqual(await snapshot(),n);
        await snap('94-c-'+tag+'-main');
        if(tag==='v1.0.1'){
          const toggle=async layer=>{const button=page.locator('[data-menu="mView"]');if(await button.getAttribute('aria-expanded')!=='true')await button.click();await page.locator('#chkLayer'+layer+' + span').click();if(await button.getAttribute('aria-expanded')==='true')await page.keyboard.press('Escape');};
          await toggle(5);
          const hidden=await snapshot(),expected=JSON.parse(JSON.stringify(n));expected.meta.settings.visibleLayers[4]=false;
          assert.deepEqual(hidden,expected);assert(await page.locator('#chkDetails').isDisabled());
          assert(await page.evaluate(()=>Object.keys(buildSvg('export').anchors.task).length===0));
          await click('#btnUndo');assert.deepEqual(await snapshot(),n);
          await click('#btnRedo');assert.deepEqual(await snapshot(),hidden);
          await click('#btnZoomFit');await snap('95-converted-hidden-work');
          const file='95-converted-hidden-work.json',saved95=await download('mFile','#btnSave',file);assert.deepEqual(JSON.parse(saved95),hidden);
          const hiddenCsv=(await download('mExport','#btnCsv','95-converted-hidden-work.csv')).toString('utf8').trimEnd();
          assert.equal(hiddenCsv,csv);
          await loadJson(path.join(out,file));await page.waitForFunction(()=>!state.meta.settings.visibleLayers[4]);
          assert.deepEqual(await snapshot(),hidden);
          await toggle(5);assert.deepEqual(await snapshot(),n);
          assert.equal(await page.locator('#chkDetails').isChecked(),false);
          const after=await page.evaluate(()=>{const a=schema7Analyze(state);return {leaks:a.leaks,orphans:a.orphans,rows:a.rows.map(r=>({fromId:r.fromId,toId:r.toId,kind:r.kind,unit:r.unit}))};});
          assert.deepEqual(after,analysis);
          pass('#95 正式版v1.0.1実保存→変換→本体でL5切替・L6設定維持・Undo/Redo・JSON・CSV・品質');
        }
        report.converter94C.push({tag,sha,oldHash,outputHash:sha256(await fs.readFile(path.join(out,newName))),oldChecks,analysis,rejection,ids,oldCount:flatten(old,true).length,newCount:flatten(n,false).length});
      }
      pass('#94-C 両正式タグの実保存、独立変換・警告・拒否・原本ハッシュ・本体実読込・CSV・再保存');
    }finally{await fs.rm(converterDir,{recursive:true,force:true});}



    // #111: 同じ実HTML・架空派生データ・107%で前後と競合条件を確認する。
    {
      const baselineHead='bff3c373dd285f9edf638e3e18cfcc8e2f48f11e';
      const fixture=JSON.parse(await fs.readFile(path.join(root,'samples/sample-task-details.json'),'utf8'));
      const from=fixture.revised.find(n=>n.id==='dept_ra'),to=fixture.revised.find(n=>n.id==='dept_rb');
      to.children.push(...from.children.splice(from.children.findIndex(n=>n.id==='sec_ra'),1));
      fixture.meta.settings.alignLevel=4;fixture.meta.settings.arrowStyle='straight';
      const conflict=structuredClone(fixture),org=(id,layer,name,children=[])=>({id,layer,name,status:'normal',prevName:'',note:'',children});
      conflict.current[0].children.push(org('sec_111_conflict',3,'架空課',[org('team_111_b',4,'架空係B'),org('team_111_a2',4,'架空係A2')]));
      for(const [id,origin] of [['team_rb','team_111_b'],['team_ra2','team_111_a2']]){
        const node=conflict.revised.find(n=>n.id==='dept_rb').children.flatMap(n=>n.children).find(n=>n.id===id);
        node.originId=origin;node.status='normal';
      }
      await fs.writeFile(path.join(out,'111-reproduction.json'),JSON.stringify(fixture,null,2));
      await fs.writeFile(path.join(out,'111-conflict.json'),JSON.stringify(conflict,null,2));
      const result={head:report.head,baselineHead:null,zoom:107,fullViewport:{width:2400,height:1800},detailViewport:{width:1440,height:900}};
      const inspect=async(p,s,level,mask)=>p.evaluate(({s,level,mask})=>{
        schema7Validate(s);setState(s);state.meta.settings.alignLevel=level;
        if(mask)state.meta.settings.visibleLayers=mask;
        ui.selected=null;ui.multi=[];setPanelOpen(false);renderAll();setZoom(1.07);
        const I=buildIndex(),changed=changedDepts(),vis={current:visibleDepts('current',changed,I),revised:visibleDepts('revised',changed,I)};
        const fingerprint=()=>JSON.stringify([state.current,state.revised,state.links,state.notes,transitionRows(),runChecks(),undoStack,redoStack]);
        const before=fingerprint(),layout=buildSvg('export'),preview=buildSvg('preview');
        const rows=makeBands(level,I,vis).flatMap(bandRows).map(r=>Object.fromEntries(['current','revised'].map(side=>{
          const id=r[side]?.n.id;return [side,id?{id,parentId:I.get(id).parentId}:null];
        })));
        const ids=['team_ra','team_ra2','team_rb'];
        const edges=schema7StructureEdges(I,e=>state.meta.settings.visibleLayers[e.layer-1],state.meta.settings.visibleLayers[4]);
        return {rows,teams:rows.map(r=>r.revised?.id).filter(id=>ids.includes(id)),parents:ids.map(id=>[id,I.get(id).parentId]),
          structure:edges.filter(e=>ids.includes(e.toId)),anchorKeys:Object.fromEntries(Object.entries(layout.anchors).map(([k,v])=>[k,Object.keys(v).sort()])),
          consistent:JSON.stringify(layout.anchors)===JSON.stringify(preview.anchors),unchanged:before===fingerprint(),
          data:JSON.stringify([state.current,state.revised,state.links,state.notes,transitionRows(),runChecks()]),svg:layout.svg};
      },{s,level,mask});
      const capture=async(p,name)=>{
        await p.setViewportSize(result.fullViewport);await p.mouse.move(2,2);
        await p.evaluate(()=>{const w=document.querySelector('#canvasWrap');w.scrollLeft=0;w.scrollTop=0;updateDiagramInteraction(null);});
        await p.evaluate(()=>document.fonts.ready);
        await p.locator('#diagram').screenshot({path:path.join(out,name+'-full.png'),animations:'disabled'});
        await p.setViewportSize(result.detailViewport);await p.mouse.move(2,2);
        await p.evaluate(()=>{const w=document.querySelector('#canvasWrap');w.scrollLeft=w.scrollWidth-w.clientWidth;w.scrollTop=0;updateDiagramInteraction(null);});
        await p.screenshot({path:path.join(out,name+'-detail.png'),animations:'disabled'});
      };
      const open=async file=>{
        const p=await context.newPage();
        p.on('pageerror',e=>report.errors.push('111: '+e.message));
        p.on('console',m=>{if(m.type()==='error')report.errors.push('111: '+m.text());});
        p.on('websocket',ws=>report.network.push(ws.url()));
        await p.goto(pathToFileURL(file).href);
        if(await p.locator('#newProjectDlg[open]').count()){await p.locator('#projectBlank').click();if(await p.locator('#projectPresetCreate').isVisible())await p.locator('#projectPresetCreate').click();}
        return p;
      };
      const strip=({svg,data,...rest})=>rest;
      let now=null,old=null,tempDir=null;
      try{
        now=await open(path.join(root,'org-transition-maker.html'));
        const after=await inspect(now,fixture,4,null);
        assert.deepEqual(after.teams,['team_rb','team_ra','team_ra2']);
        assert(after.rows.some(r=>r.current?.id==='team_a'&&r.revised?.id==='team_ra'));
        assert(after.consistent&&after.unchanged);
        assert(after.parents.every(([id,parent])=>after.structure.some(e=>e.toId===id&&e.fromId===parent&&e.toKind==='organization')));
        await capture(now,'111-after-team');
        await fs.writeFile(path.join(out,'111-after-team.svg'),after.svg);
        const section=await inspect(now,fixture,3,null);
        assert(section.consistent&&section.unchanged&&section.data===after.data);
        await capture(now,'111-after-section');
        const competing=await inspect(now,conflict,4,null);
        assert.deepEqual(competing.teams,['team_ra','team_rb','team_ra2']);
        for(const [a,b] of [['team_a','team_ra'],['team_111_b','team_rb'],['team_111_a2','team_ra2']])assert(competing.rows.some(r=>r.current?.id===a&&r.revised?.id===b));
        assert(competing.consistent&&competing.unchanged);
        await capture(now,'111-conflict');
        const hidden=await inspect(now,fixture,4,[true,true,false,true,true,false]);
        assert(hidden.consistent&&hidden.unchanged&&hidden.data===after.data);
        assert.deepEqual(hidden.teams,after.teams);
        await capture(now,'111-hidden');
        result.after=strip(after);result.section=strip(section);result.conflict=strip(competing);result.hidden=strip(hidden);
        if(process.env.GITHUB_REF==='refs/pull/112/merge'){
          const {execFileSync}=require('node:child_process'),{createHash}=require('node:crypto');
          execFileSync('git',['fetch','--no-tags','--depth=1','origin',baselineHead],{cwd:root,stdio:'pipe'});
          assert.equal(execFileSync('git',['rev-parse',baselineHead],{cwd:root,encoding:'utf8'}).trim(),baselineHead);
          const oldHtml=execFileSync('git',['show',baselineHead+':org-transition-maker.html'],{cwd:root,maxBuffer:4*1024*1024});
          tempDir=await fs.mkdtemp(path.join(require('node:os').tmpdir(),'otm-111-before-'));
          const oldFile=path.join(tempDir,'org-transition-maker.html');await fs.writeFile(oldFile,oldHtml);
          result.baselineHead=baselineHead;result.baselineHtmlSha256=createHash('sha256').update(oldHtml).digest('hex');
          result.afterHtmlSha256=createHash('sha256').update(releaseHtml).digest('hex');
          old=await open(oldFile);
          const before=await inspect(old,fixture,4,null);
          assert.deepEqual(before.teams,['team_ra','team_rb','team_ra2']);
          assert(before.unchanged&&before.consistent&&before.data===after.data);
          assert.deepEqual(before.anchorKeys,after.anchorKeys);
          assert.deepEqual(before.parents,after.parents);
          await capture(old,'111-before-team');
          const beforeSection=await inspect(old,fixture,3,null);
          assert.deepEqual(beforeSection.rows,section.rows);
          assert.deepEqual(beforeSection.anchorKeys,section.anchorKeys);
          result.before=strip(before);result.beforeSection=strip(beforeSection);
        }
        await fs.writeFile(path.join(out,'111-comparison.json'),JSON.stringify(result,null,2));
        pass('#111 実HTML 係・課揃え・直接対応競合・非表示・SVG・正本/分析・前後比較（対象PR）');
      }finally{
        for(const p of [now,old])if(p){report.csp.push(...await p.evaluate(()=>window.__ciCsp||[]));await p.close();}
        if(tempDir)await fs.rm(tempDir,{recursive:true,force:true});
      }
    }

    report.csp.push(...await page.evaluate(()=>window.__ciCsp||[]));
    // #88-A 実ファイル出力、元図の退避と次回現行の切替・失敗保護。
    await page.goto(pathToFileURL(path.join(root,'org-transition-maker.html')).href);
    if(await page.locator('#newProjectDlg[open]').count())await click('#projectCancel');

    // P2-01: 実際の編集履歴と操作中のUIを、図の描画後に失敗する条件で復元する。
    await page.evaluate(()=>{
      setState(sampleState());ui.autosave=true;ui.mode='edit';ui.zoom=1.5;
      state.meta.title='架空の復元試験A';if(!commit())throw Error('履歴A');
      state.meta.title='架空の復元試験B';if(!commit())throw Error('履歴B');
      undo();
      toggleDeptFold(state.current[1].id);
      const ids=[TUTORIAL_SAMPLE_IDS.task,TUTORIAL_SAMPLE_IDS.drag];
      selectTask(ids[0],{});selectTask(ids[1],{ctrl:true});
      startTutorial();tutorialMove(TUTORIAL_STEPS.findIndex(x=>x[0]==='transfer'));
      if(tutorialTargets.filter(el=>el.closest('#diagram')).length!==2)throw Error('移動対象2件が必要');
      $('#tutorialJump').click(); // 初期値1とは異なる移動位置2を作る。
      const wrap=$('#canvasWrap');wrap.scrollLeft=120;wrap.scrollTop=160;
    });
    const restored88=await snapshot();
    const rollbackUi88=await page.evaluate(()=>{
      const wrap=$('#canvasWrap');
      const fingerprint=()=>JSON.stringify({
        state,undoStack,redoStack,lastSnap,dirty,stored:localStorage.getItem(STORE_KEY),autosave:ui.autosave,
        selected:ui.selected,multi:ui.multi,anchor:ui.anchor,folded:[...ui.foldedDepts],search:ui.search??null,
        searchHidden:$('#searchBar').hidden,query:$('#searchQuery').value,
        tutorial,tutorialJumpIndex,tutorialHidden:$('#tutorial').hidden,
        tutorialTextTop:$('#tutorialText').scrollTop,left:wrap.scrollLeft,top:wrap.scrollTop,zoom:ui.zoom,mode:ui.mode
      });
      const failAfterDraw=()=>{
        const before=fingerprint(),source=JSON.stringify(state),priorStored=localStorage.getItem(STORE_KEY);
        const p={source,autosave:ui.autosave,priorStored,plan:schema7PlanNextCurrent(state)};
        const realToolbar=renderToolbar;let injected=false,failed=false;
        renderToolbar=()=>{if(!injected){injected=true;throw Error('図描画後の失敗試験');}realToolbar();};
        try{switchNextCurrent(p,'次回');}
        catch(e){failed=e.message.includes('図描画後の失敗試験')&&!e.message.includes('画面の再描画に失敗');}
        finally{renderToolbar=realToolbar;}
        return {injected,failed,unchanged:fingerprint()===before};
      };
      const ready=tutorialJumpIndex===2&&ui.multi.length===2&&ui.foldedDepts.size===1&&undoStack.length===1&&redoStack.length===1&&(wrap.scrollTop>0||wrap.scrollLeft>0);
      const tutorialResult=failAfterDraw();
      endTutorial();openSearch();$('#searchQuery').value='管理';updateSearch('管理');
      if(ui.search.ids.length<2)throw Error('検索対象2件以上が必要');
      cycleSearch(1);
      const searchResult=failAfterDraw();
      closeSearch();renderAll();
      return {ready,tutorialResult,searchResult};
    });
    assert.deepEqual(rollbackUi88,{ready:true,tutorialResult:{injected:true,failed:true,unchanged:true},searchResult:{injected:true,failed:true,unchanged:true}});
    assert.deepEqual(await snapshot(),restored88);
    await click('#btnUndo');assert.notEqual((await snapshot()).meta.title,restored88.meta.title);
    await click('#btnRedo');assert.deepEqual(await snapshot(),restored88);
    await click('#btnRedo');assert.equal((await snapshot()).meta.title,'架空の復元試験B');
    await click('#btnUndo');assert.deepEqual(await snapshot(),restored88);
    await page.locator('#titleInput').fill('架空の復元後編集');await page.locator('#titleInput').press('Tab');
    assert.equal((await snapshot()).meta.title,'架空の復元後編集');
    assert(await page.evaluate(()=>ui.autosave&&localStorage.getItem(STORE_KEY)===JSON.stringify(state)));
    await click('#btnUndo');assert.deepEqual(await snapshot(),restored88);
    await click('#btnRedo');assert.equal((await snapshot()).meta.title,'架空の復元後編集');
    assert.deepEqual(JSON.parse(await download('mFile','#btnSave','88-recovered.json')),await snapshot());
    pass('#88-A P2-01 描画途中失敗後のUI・履歴復元、編集・Undo/Redo・JSON保存・自動保存');
    await page.evaluate(()=>{
      const used=new Set(),s=schema7Blank(used),n=(l,name,status)=>schema7Node(l,name,used,status);
      const c=n(3,'現行課'),r=n(2,'改正後部'),w=n(5,'=1+1'),d=n(6,'00123'),removed=n(4,'廃止係','abolished');
      c.children=[n(5,'既存業務')];w.details=[d];r.children=[n(4,''),w,removed];
      s.current=[c];s.revised=[r];s.meta.settings.visibleLayers=[true,true,false,false,true,false];s.meta.settings.hidden=[r.id];
      s.notes=[{id:schema7NewId(used),targetId:r.id,text:'架空メモ',color:'yellow'}];
      setState(s);ui.autosave=true;ui.zoom=1;
      const title=s.meta.title;state.meta.title='架空履歴A';if(!commit())throw Error('履歴A');
      state.meta.title=title;if(!commit())throw Error('履歴B');
      state.meta.title='架空履歴C';if(!commit())throw Error('履歴C');undo();
    });
    const fingerprint88=()=>page.evaluate(()=>JSON.stringify([state,undoStack,redoStack,lastSnap,dirty,localStorage.getItem(STORE_KEY)]));
    const before88=await fingerprint88(),old88=await snapshot();
    for(const side of ['current','revised']){
      await menu('mExport','#btnManagedCsv');
      const [file]=await Promise.all([page.waitForEvent('download'),click('#actionChoices [data-choice="'+side+'"]')]);
      const dest=path.join(out,'88-'+side+'.csv');await file.saveAs(dest);
      const bytes=await fs.readFile(dest);assert.deepEqual([...bytes.subarray(0,3)],[239,187,191]);
      assert.equal(bytes.toString('utf8'),await page.evaluate(side=>managedCsvText(state,side),side));
      assert(file.suggestedFilename().includes(side==='current'?'現行':'改正後'));
      assert.equal(await fingerprint88(),before88);
    }
    // 255単位を超えた既存名称は通常編集のまま保持し、管理CSVのみ全体中止。
    await page.evaluate(()=>{state.current[0].name='字'.repeat(256);});
    const over88=await fingerprint88();
    await menu('mExport','#btnManagedCsv');await click('#actionChoices [data-choice="current"]');
    assert((await page.locator('#actionTitle').innerText()).includes('出力できませんでした'));
    assert((await page.locator('#actionSummary').innerText()).includes('256単位'));
    assert.equal(await fingerprint88(),over88);await click('#actionChoices [data-choice="close"]');
    await page.evaluate(v=>{state.current[0].name=v;},old88.current[0].name);
    assert.equal(await fingerprint88(),before88);
    await menu('mFile','#btnNextCurrent');assert(await page.locator('#nextCurrentDlg').isVisible());
    await snap('88-next-current-confirmation');
    const [backup88]=await Promise.all([page.waitForEvent('download'),click('#nextCurrentBackup')]);
    await backup88.saveAs(path.join(out,'88-before.json'));
    assert.deepEqual(JSON.parse(await fs.readFile(path.join(out,'88-before.json'),'utf8')),old88);
    assert.equal(await fingerprint88(),before88);
    await click('#nextCurrentCancel');assert.equal(await fingerprint88(),before88);
    // 保存の書込み失敗・読戻し失敗・描画失敗・外部変更・OFFでの非書込み。
    const protect88=await page.evaluate(()=>{
      const initial=()=>JSON.stringify([state,undoStack,redoStack,lastSnap,dirty,localStorage.getItem(STORE_KEY),ui.mode,ui.selected,[...ui.foldedDepts]]);
      const before=initial(),source=JSON.stringify(state),old=localStorage.getItem(STORE_KEY);
      const plan=schema7PlanNextCurrent(state),p={source,autosave:true,priorStored:old,plan};
      const realRender=renderAll;
      const makeStorage=(failRead=false)=>{let value=old,reads=0;return {getItem(){if(failRead&&++reads===2)throw Error('読戻し試験');return value;},setItem(k,v){value=v;},removeItem(){value=null;}};};
      const fails=fn=>{try{fn();return false;}catch(e){return true;}};
      const writeFailed=fails(()=>switchNextCurrent(p,'次回',{getItem:()=>old,setItem(){throw Error('書込試験');}}))&&initial()===before;
      const readStore=makeStorage(true);
      const readFailed=fails(()=>switchNextCurrent(p,'次回',readStore))&&readStore.getItem()===old&&initial()===before;
      const drawStore=makeStorage();let calls=0;
      renderAll=()=>{if(++calls===1)throw Error('描画試験');realRender();};
      let drawFailed;try{drawFailed=fails(()=>switchNextCurrent(p,'次回',drawStore))&&drawStore.getItem()===old&&initial()===before;}finally{renderAll=realRender;}
      let missingValue=null;
      const missingStore={getItem(){return missingValue;},setItem(k,v){missingValue=v;},removeItem(){missingValue=null;}};
      calls=0;renderAll=()=>{if(++calls===1)throw Error('描画試験');realRender();};
      let missingRestored;try{missingRestored=fails(()=>switchNextCurrent({...p,priorStored:null},'次回',missingStore))&&missingValue===null&&initial()===before;}finally{renderAll=realRender;}
      let writes=0;const conflict=fails(()=>switchNextCurrent(p,'次回',{getItem:()=> 'other',setItem(){writes++;}}))&&writes===0&&initial()===before;
      // 予期しない値を復元で上書きしない。実保存領域ではなく模擬ストアで検証。
      let value=old,read=0;
      const foreign={getItem(){if(++read===2)value='foreign';return value;},setItem(k,v){value=v;},removeItem(){value=null;}};
      const foreignHeld=fails(()=>switchNextCurrent(p,'次回',foreign))&&value==='foreign'&&initial()===before;
      showStorageWarning('');
      return {writeFailed,readFailed,drawFailed,missingRestored,conflict,foreignHeld};
    });
    assert.deepEqual(protect88,{writeFailed:true,readFailed:true,drawFailed:true,missingRestored:true,conflict:true,foreignHeld:true});
    await menu('mFile','#btnNextCurrent');
    await page.locator('#nextCurrentName').fill('次回の架空図');
    await click('#nextCurrentApply');
    const next88=await snapshot();
    assert.equal(next88.meta.title,'次回の架空図');assert.notEqual(next88.diagramId,old88.diagramId);
    assert.equal(next88.current[0].children[0].name,'');assert.equal(next88.current[0].children.length,2);
    assert.deepEqual(next88.revised,[]);assert.deepEqual(next88.notes,[]);
    assert(await page.evaluate(()=>undoStack.length===0&&redoStack.length===0&&localStorage.getItem(STORE_KEY)===JSON.stringify(state)&&state.meta.settings.visibleLayers.every(Boolean)));
    // 新図の履歴は独立し、最初の編集を元に戻しても旧図には戻らない。
    await page.locator('#titleInput').fill('次回の架空図・編集');await page.locator('#titleInput').press('Tab');
    assert.equal((await snapshot()).meta.title,'次回の架空図・編集');
    await click('#btnUndo');assert.deepEqual(await snapshot(),next88);
    await click('#btnRedo');assert.equal((await snapshot()).meta.title,'次回の架空図・編集');
    await click('#btnUndo');assert.deepEqual(await snapshot(),next88);
    assert(await page.evaluate(()=>!undoStack.length&&localStorage.getItem(STORE_KEY)===JSON.stringify(state)));
    const [saved88]=await Promise.all([page.waitForEvent('download'),menu('mFile','#btnSave')]);
    await saved88.saveAs(path.join(out,'88-next.json'));
    assert.deepEqual(JSON.parse(await fs.readFile(path.join(out,'88-next.json'),'utf8')),next88);
    await loadJson(path.join(out,'88-next.json'));assert.deepEqual(await snapshot(),next88);
    await page.evaluate(()=>{const used=schema7UsedIds(state);state.revised=state.current.map(n=>schema7CloneForRevised(n,used)).filter(Boolean);lastSnap=JSON.stringify(state);ui.autosave=false;renderAll();});
    const offStored88=await page.evaluate(()=>localStorage.getItem(STORE_KEY));
    await menu('mFile','#btnNextCurrent');await click('#nextCurrentApply');
    assert(await page.evaluate(()=>!ui.autosave&&state.revised.length===0));
    assert.equal(await page.evaluate(()=>localStorage.getItem(STORE_KEY)),offStored88);
    // OFFの新図を明示的にJSON保存して、後続の画面遷移で正当な離脱警告を発生させない。
    const [offSaved88]=await Promise.all([page.waitForEvent('download'),menu('mFile','#btnSave')]);
    await offSaved88.saveAs(path.join(out,'88-off.json'));
    assert.deepEqual(JSON.parse(await fs.readFile(path.join(out,'88-off.json'),'utf8')),await snapshot());
    assert(await page.evaluate(()=>!dirty&&!ui.autosave));
    assert.equal(await page.evaluate(()=>localStorage.getItem(STORE_KEY)),offStored88);
    pass('#88-A 管理CSV実ダウンロード、退避JSON、取消、保存・読戻し・描画失敗、保存競合、ON/OFF、次回JSON再読込');
    report.csp.push(...await page.evaluate(()=>window.__ciCsp||[]));

    // #88-B 実画面・実ファイル・Undo/Redo・コピー案内。架空データのみ。
    await page.setViewportSize({width:1440,height:1000});
    await page.evaluate(()=>{
      const used=new Set(),s=schema7Blank(used),n=(l,name,status)=>schema7Node(l,name,used,status);
      const a=n(2,'架空部'),b=n(4,'架空係'),w=n(5,'旧業務'),d=n(6,'架空詳細');
      w.details=[d];b.children=[w];a.children=[b];s.current=[a];s.revised=[n(3,'既存改正課')];
      setState(s);ui.autosave=true;ui.mode='edit';state.meta.title='架空編集A';commit();state.meta.title='架空編集B';commit();undo();renderAll();
    });
    const guardB=()=>page.evaluate(()=>JSON.stringify([state,undoStack,redoStack,lastSnap,dirty,localStorage.getItem(STORE_KEY),ui.autosave]));
    const beforeB=await guardB(),sourceB=await snapshot();
    const inputB=await page.evaluate(()=>managedCsvText(state,'current'));
    const tsvB=await page.evaluate(raw=>[MANAGED_HEADER,...managedParseRows(raw)].map(r=>r.map(v=>/["\t\r\n]/.test(v)?'"'+v.replace(/"/g,'""')+'"':v).join('\t')).join('\r\n'),inputB);
    await fs.writeFile(path.join(out,'88b-input.csv'),inputB);
    await fs.writeFile(path.join(out,'88b-input.tsv'),tsvB);
    const saveB=async name=>{
      const d=await download('mFile','#btnSave',name);assert.deepEqual(JSON.parse(d),await snapshot());
    };
    await saveB('88b-before.json');
    const stableB=await guardB();
    await menu('mFile','#btnManagedImport');
    // #88-B 監査指摘：部分列並べ替えの注意と実際に読める符号化例。
    assert.match(await page.locator('#managedImportDlg .caution').innerText(),/A〜O列の行全体/);
    const nameHelpB=page.locator('#managedNameHelp');
    assert.equal(await nameHelpB.evaluate(e=>e.open),false);
    await nameHelpB.locator('summary').click();
    for(const value of ['t:00123','t:=1+1','t:C:\\\\new','t:t:ABC','\\t','\\n','\\r']){
      assert((await nameHelpB.locator('code').allTextContents()).includes(value));
    }
    await snap('88b-excel-edit-help');
    await nameHelpB.locator('summary').click();
    assert.equal(await guardB(),stableB);
    await page.locator('#managedImportFile').setInputFiles({name:'bad.csv',mimeType:'text/csv',buffer:Buffer.from([255])});
    await page.waitForFunction(()=>$('#managedImportError').textContent.includes('UTF-8'));
    assert(await page.locator('#managedImportApply').isDisabled());assert.equal(await guardB(),stableB);
    await page.locator('#managedImportFile').setInputFiles(path.join(out,'88b-input.csv'));
    await page.waitForFunction(()=>$('#managedFileStatus').textContent.includes('読み込みました'));
    await click('#managedImportReview');assert((await page.locator('#managedImportDiff').innerText()).includes('変更はありません'));
    assert(await page.locator('#managedImportApply').isDisabled());await click('#managedImportCancel');assert.equal(await guardB(),stableB);
    await menu('mFile','#btnManagedImport');await page.locator('#managedImportText').fill(tsvB);
    await click('#managedImportReview');assert((await page.locator('#managedImportDiff').innerText()).includes('変更はありません'));await click('#managedImportCancel');
    assert.equal(await guardB(),stableB);
    const changedB=await page.evaluate(raw=>{
      const rows=managedParseRows(raw);rows.find(r=>r[7]==='id:'+state.current[0].children[0].children[0].id)[5]='新業務';
      return [MANAGED_HEADER,...rows].map(r=>r.map(managedCsvCell).join(',')).join('\r\n');
    },inputB);
    await fs.writeFile(path.join(out,'88b-edited.csv'),changedB);
    await menu('mFile','#btnManagedImport');await page.locator('#managedImportFile').setInputFiles(path.join(out,'88b-edited.csv'));
    await page.waitForFunction(()=>$('#managedFileStatus').textContent.includes('読み込みました'));
    await click('#managedImportReview');assert(await page.locator('#managedImportApply').isDisabled());
    assert((await page.locator('#managedImportSummary').innerText()).includes('未解決 1件'));
    await snap('88b-unresolved');
    const selectB=page.locator('#managedImportIssues select').first();
    await selectB.selectOption({label:await page.evaluate(()=>managedPending.plan.issues[0].options.find(x=>x.value===state.current[0].children[0].children[0].id).label)});
    await page.locator('#managedImportIssues button').filter({hasText:'この項目を解決'}).first().click();
    assert(await page.locator('#managedImportApply').isEnabled());
    await snap('88b-confirmation');assert.equal(await guardB(),stableB);
    await click('#managedImportApply');await page.locator('#actionDlg[open]').waitFor();
    assert((await page.locator('#actionTitle').innerText()).includes('取り込みが完了'));
    const afterB=await snapshot();assert.equal(afterB.current[0].children[0].children[0].text,'新業務');assert.deepEqual(afterB.revised,sourceB.revised);
    await click('#actionChoices [data-choice="csv"]');await page.locator('#actionDlg[open]').waitFor();await click('#actionChoices [data-choice="cancel"]');
    assert.deepEqual(await snapshot(),afterB);await saveB('88b-after.json');
    await click('#btnUndo');assert.deepEqual(await snapshot(),sourceB);await saveB('88b-undo.json');
    await click('#btnRedo');assert.deepEqual(await snapshot(),afterB);await saveB('88b-redo.json');
    await menu('mExport','#btnManagedCsv');const [resultB]=await Promise.all([page.waitForEvent('download'),click('#actionChoices [data-choice="current"]')]);
    await resultB.saveAs(path.join(out,'88b-after.csv'));
    const protectedB=await page.evaluate(()=>{
      openSearch();$('#searchQuery').value='架空';updateSearch('架空');cycleSearch(1);
      const finger=()=>JSON.stringify([state,undoStack,redoStack,lastSnap,dirty,localStorage.getItem(STORE_KEY),ui.selected,[...ui.foldedDepts],ui.search]);
      const before=finger(),next=JSON.parse(JSON.stringify(state));next.current[0].name='変更試験';
      const realRender=renderAll;
      const mock=()=>{
        const values=new Map([[STORE_KEY,localStorage.getItem(STORE_KEY)],[AUTOSAVE_KEY,localStorage.getItem(AUTOSAVE_KEY)],['otm:autosave:'+location.pathname,localStorage.getItem('otm:autosave:'+location.pathname)]]);
        return {getItem:k=>values.get(k)??null,setItem:(k,v)=>values.set(k,v),removeItem:k=>values.delete(k)};
      };
      const fails=f=>{try{f();return false;}catch(e){return true;}};
      let store=mock(),g=managedCaptureGuard(store),old=store.getItem(STORE_KEY);
      store.setItem=()=>{throw Error('書込試験');};
      const write=fails(()=>managedCommit(g,next,true,store))&&finger()===before&&store.getItem(STORE_KEY)===old;
      store=mock();g=managedCaptureGuard(store);let inject=true;const get=store.getItem,set=store.setItem;
      store.setItem=(k,v)=>{set(k,v);if(inject){inject=false;store.getItem=(key)=>{store.getItem=get;throw Error('読戻し試験');};}};
      const read=fails(()=>managedCommit(g,next,true,store))&&finger()===before&&store.getItem(STORE_KEY)===old;
      store=mock();g=managedCaptureGuard(store);store.setItem(STORE_KEY,'other');
      const collision=fails(()=>managedCommit(g,next,true,store))&&finger()===before&&store.getItem(STORE_KEY)==='other';
      store=mock();g=managedCaptureGuard(store);let draws=0;
      renderAll=()=>{if(++draws===1){renderDiagram();throw Error('描画試験');}realRender();};
      let draw;try{draw=fails(()=>managedCommit(g,next,true,store))&&finger()===before&&store.getItem(STORE_KEY)===old;}finally{renderAll=realRender;}
      closeSearch();return {write,read,collision,draw};
    });
    assert.deepEqual(protectedB,{write:true,read:true,collision:true,draw:true});
    await saveB('88b-failed-preserved.json');
    // 別の取り込み確定から実コピー＋CSV出力。コピーのみUndoする。
    const editedTsv=await page.evaluate(()=>{
      const rows=managedParseRows(managedCsvText(state,'current'));rows[0][2]='修正部';
      for(const r of rows)if(r[2]==='架空部')r[2]='修正部';
      return [MANAGED_HEADER,...rows].map(r=>r.join('\t')).join('\r\n');
    });
    await fs.writeFile(path.join(out,'88b-edited.tsv'),editedTsv);
    await menu('mFile','#btnManagedImport');await page.locator('#managedImportText').fill(editedTsv);await click('#managedImportReview');
    assert(await page.locator('#managedImportApply').isEnabled());await click('#managedImportApply');
    const secondB=await snapshot();
    await click('#actionChoices [data-choice="csv"]');
    const [copyB]=await Promise.all([page.waitForEvent('download'),click('#actionChoices [data-choice="apply"]')]);
    await copyB.saveAs(path.join(out,'88b-copy.csv'));const copiedB=await snapshot();
    assert.deepEqual(copiedB.current,secondB.current);assert.equal(copiedB.revised[0].name,'修正部');
    await saveB('88b-copy.json');await click('#btnUndo');assert.deepEqual(await snapshot(),secondB);
    await click('#btnRedo');assert.deepEqual(await snapshot(),copiedB);
    await page.evaluate(()=>{ui.autosave=false;renderAll();});
    const offB=await page.evaluate(()=>localStorage.getItem(STORE_KEY));
    const offTsv=await page.evaluate(()=>{
      const rows=managedParseRows(managedCsvText(state,'revised'));
      rows.at(-1)[6]='修正詳細';return [MANAGED_HEADER,...rows].map(r=>r.join('\t')).join('\r\n');
    });
    await menu('mFile','#btnManagedImport');await page.locator('#managedImportText').fill(offTsv);await click('#managedImportReview');await click('#managedImportApply');
    assert.equal(await page.evaluate(()=>localStorage.getItem(STORE_KEY)),offB);assert.equal((await snapshot()).revised[0].children[0].children[0].details[0].text,'修正詳細');
    await saveB('88b-off.json');
    report.managedImport={protected:protectedB,files:['88b-input.csv','88b-input.tsv','88b-edited.csv','88b-edited.tsv','88b-before.json','88b-after.json','88b-undo.json','88b-redo.json','88b-after.csv','88b-failed-preserved.json','88b-copy.csv','88b-copy.json','88b-off.json']};
    pass('#88-B CSV/TSV実入力、無編集・確認・確定・Undo/Redo、保存失敗保護、コピー取消・実CSV、OFF');

    report.csp.push(...await page.evaluate(()=>window.__ciCsp||[]));

    // #88-B 残重点：実操作、失敗注入、競合、規模。既存の成功試験とは別の架空図。
    const focusB={};
    const startFocusB=async()=>{
      await page.evaluate(()=>{
        const used=new Set(),s=schema7Blank(used),n=(l,v)=>schema7Node(l,v,used);
        const a=n(3,'架空課'),b=n(3,'別課');
        a.children=[n(5,'架空業務甲'),n(5,'架空業務乙')];
        s.current=[a,b];s.revised=[n(3,'既存改正課')];
        setState(s);ui.autosave=true;ui.mode='edit';state.meta.title='架空重点試験';commit();renderAll();
      });
    };
    const prepareB=async(kind='rename')=>{
      const tsv=await page.evaluate(kind=>{
        const rows=managedParseRows(managedCsvText(state,'current'));
        if(kind==='empty'){for(const row of rows)if(row[8]==='L3')row[0]='廃止';}
        if(kind==='group')rows[0][3]='修正課';
        if(kind==='rename')rows.find(r=>r[8]==='L5')[5]='修正業務';
        return [MANAGED_HEADER,...rows].map(r=>r.map(v=>/["\t\r\n]/.test(v)?'"'+v.replace(/"/g,'""')+'"':v).join('\t')).join('\r\n');
      },kind);
      await menu('mFile','#btnManagedImport');await page.locator('#managedImportText').fill(tsv);await click('#managedImportReview');
      return tsv;
    };
    const copyChoiceB=id=>click('#actionChoices [data-choice="'+id+'"]');
    await startFocusB();
    const groupBeforeB=await guardB();
    await prepareB('group');
    assert.match(await page.locator('#managedImportSummary').innerText(),/未解決 2件/);
    const groupB=page.locator('#managedImportIssues details').first();
    const parentB=await page.evaluate(()=>state.current[0].id);
    await groupB.locator('select').first().selectOption(parentB);
    await groupB.getByRole('button',{name:'まとめて解決',exact:true}).click();
    assert(await page.locator('#managedImportApply').isEnabled());
    const selectedB=await page.evaluate(()=>JSON.stringify([...managedPending.session.resolutions]));
    await click('#managedImportReview');
    assert.equal(await page.evaluate(()=>JSON.stringify([...managedPending.session.resolutions])),selectedB);
    await page.getByRole('button',{name:'確認事項の選択をやり直す',exact:true}).click();
    assert(await page.locator('#managedImportApply').isDisabled());
    assert.match(await page.locator('#managedImportSummary').innerText(),/未解決 2件/);
    await snap('88b-focus-group');
    await groupB.locator('select').first().selectOption(parentB);
    await groupB.getByRole('button',{name:'まとめて解決',exact:true}).click();
    assert(await page.locator('#managedImportApply').isEnabled());assert.equal(await guardB(),groupBeforeB);
    await click('#managedImportApply');await copyChoiceB('none');
    assert.deepEqual((await snapshot()).current[0].children.map(n=>n.text),['架空業務甲','架空業務乙']);
    assert.equal((await snapshot()).current[0].name,'修正課');
    await click('#btnUndo');assert.deepEqual((await snapshot()),JSON.parse(groupBeforeB)[0]);
    focusB.group=true;
    pass('#88-B 複数行の一括解決・再確認・選択やり直し・単一Undo');

    // N05：全現行組織が廃止ならコピーのみを許容。確定後の空側をCSVにしない。
    await startFocusB();await prepareB('empty');assert(await page.locator('#managedImportApply').isEnabled());
    await click('#managedImportApply');
    const emptyBeforeB=await snapshot();
    assert.equal(await page.locator('#actionChoices [data-choice="csv"]').count(),0);
    assert.match(await page.locator('#actionNote').innerText(),/CSVは出力できません/);
    await snap('88b-focus-empty');
    await copyChoiceB('copy');await copyChoiceB('apply');
    assert.deepEqual((await snapshot()).revised,[]);
    await saveB('88b-focus-empty.json');
    await click('#btnUndo');assert.deepEqual(await snapshot(),emptyBeforeB);
    focusB.empty=true;
    pass('#88-B N05 全廃止時のCSV選択抑止・通常コピー・コピーのみUndo');

    // 確定成功と出力成功を区別。実UIの案内を経由し、故障は関数/保存APIだけに注入する。
    for(const failure of ['plan','commit','save','export']){
      await startFocusB();await prepareB();
      assert(await page.locator('#managedImportApply').isEnabled());
      if(failure==='plan')await page.evaluate(()=>{window.__oldPlanB=schema7PlanCopy;schema7PlanCopy=()=>{throw Error('コピー計画故障試験');};});
      await click('#managedImportApply');
      const afterImport=await snapshot(),afterFingerprint=await guardB();
      assert.equal(afterImport.current[0].children[0].text,'修正業務');
      let downloads=0;const onDownload=d=>{if(d.suggestedFilename().endsWith('.csv'))downloads++;};page.on('download',onDownload);
      if(failure==='plan'){
        assert.match(await page.locator('#actionTitle').innerText(),/コピーを案内できません/);
        await page.evaluate(()=>{schema7PlanCopy=window.__oldPlanB;delete window.__oldPlanB;});
        await copyChoiceB('close');
        assert.equal(await guardB(),afterFingerprint);
      }else{
        await copyChoiceB('csv');assert.match(await page.locator('#actionTitle').innerText(),/上書き/);
        if(failure==='commit')await page.evaluate(()=>{
          window.__oldRenderB=renderAll;let once=true;
          renderAll=()=>{if(once){once=false;renderDiagram();throw Error('コピー確定故障試験');}window.__oldRenderB();};
        });
        if(failure==='save')await page.evaluate(()=>{
          window.__oldSetB=Storage.prototype.setItem;
          Storage.prototype.setItem=function(k,v){if(k===STORE_KEY)throw Error('コピー保存故障試験');return window.__oldSetB.call(this,k,v);};
        });
        if(failure==='export')await page.evaluate(()=>{
          window.__oldDownloadB=download;
          download=(name,blob)=>{if(name.endsWith('.csv'))throw Error('CSV出力故障試験');return window.__oldDownloadB(name,blob);};
        });
        if(failure==='save'){
          const [d]=await Promise.all([page.waitForEvent('download'),copyChoiceB('apply')]);
          await d.saveAs(path.join(out,'88b-focus-copy-save-failed.csv'));
          assert.match(await page.locator('#storageWarning').textContent(),/コピーは確定しましたが自動保存できません/);
          assert.match(await page.locator('#toast').textContent(),/コピーは確定しましたが自動保存できません/);
          await page.evaluate(()=>{Storage.prototype.setItem=window.__oldSetB;delete window.__oldSetB;});
          assert.equal(await page.evaluate(()=>localStorage.getItem(STORE_KEY)),JSON.parse(afterFingerprint)[5]);
        }else{
          await copyChoiceB('apply');
          assert.match(await page.locator('#actionTitle').innerText(),failure==='commit'?/コピーを中止/:/一覧CSVを出力できません/);
          await snap('88b-focus-'+failure+'-failed');
          await page.evaluate(failure=>{
            if(failure==='commit'){renderAll=window.__oldRenderB;delete window.__oldRenderB;}
            else{download=window.__oldDownloadB;delete window.__oldDownloadB;}
          },failure);
          await copyChoiceB('close');
        }
        if(failure==='commit')assert.equal(await guardB(),afterFingerprint);
        else{
          const copied=await snapshot();
          assert.deepEqual(copied.current,afterImport.current);
          assert.equal(copied.revised[0].originId,copied.current[0].id);
          assert.equal(copied.revised[0].children[0].text,'修正業務');
          await saveB('88b-focus-copy-'+failure+'-failed.json');
          await click('#btnUndo');assert.deepEqual(await snapshot(),afterImport);
        }
      }
      page.off('download',onDownload);
      assert.equal(downloads,failure==='save'?1:0);
      assert.deepEqual(await snapshot(),afterImport);
      focusB[failure]=true;
    }
    pass('#88-B コピー計画・確定・保存・CSV出力故障の分離と取り込み結果保持');

    // プレビュー後の正本/設定/入力/保存領域の変化、及び確認開始前の保存競合。
    for(const conflict of ['state','setting','input','stored','preexisting']){
      await startFocusB();
      const old=await page.evaluate(()=>localStorage.getItem(STORE_KEY));
      if(conflict==='preexisting')await page.evaluate(()=>localStorage.setItem(STORE_KEY,'別画面の保存値'));
      await prepareB();
      if(conflict==='preexisting'){
        assert(await page.locator('#managedImportApply').isDisabled());
        assert.match(await page.locator('#managedImportError').innerText(),/保存内容が現在の図と一致しません/);
      }else{
        assert(await page.locator('#managedImportApply').isEnabled());
        await page.evaluate(conflict=>{
          if(conflict==='state')state.meta.title='確認中の別編集';
          if(conflict==='setting')ui.autosave=false;
          if(conflict==='input')$('#managedImportText').value+='変化';
          if(conflict==='stored')localStorage.setItem(STORE_KEY,'別画面の保存値');
        },conflict);
        const before=await guardB();
        await click('#managedImportApply');
        assert(await page.locator('#managedImportApply').isDisabled());
        assert.match(await page.locator('#managedImportError').innerText(),/変更|変わりました/);
        assert.equal(await guardB(),before);
      }
      if(['stored','preexisting'].includes(conflict))assert.equal(await page.evaluate(()=>localStorage.getItem(STORE_KEY)),'別画面の保存値');
      await click('#managedImportCancel');
      await page.evaluate(old=>{if(old===null)localStorage.removeItem(STORE_KEY);else localStorage.setItem(STORE_KEY,old);},old);
      focusB[conflict]=true;
    }
    pass('#88-B 確認前後の保存競合・正本・設定・入力変更による確定中止');

    // 代表規模で実ブラウザの確認・反映（描画・自動保存含む）を実測。上限20000は関数テスト。
    const timingsB=[];
    for(const size of [500,3000]){
      const raw=await page.evaluate(size=>{
        const used=new Set(),s=schema7Blank(used);
        for(let i=0;i<size/50;i++){
          const org=schema7Node(3,'架空課'+i,used);s.current.push(org);
          for(let j=0;j<49;j++)org.children.push(schema7Node(5,'架空業務'+j,used));
        }
        setState(s);ui.autosave=true;ui.mode='edit';state.meta.title='架空規模試験';commit();
        const rows=managedParseRows(managedCsvText(state,'current'));
        for(const row of rows)if(row[8]==='L5')row[5]='修正業務';
        return [MANAGED_HEADER,...rows].map(r=>r.map(managedCsvCell).join(',')).join('\r\n');
      },size);
      const p=path.join(out,'88b-focus-'+size+'.csv');await fs.writeFile(p,raw);
      await menu('mFile','#btnManagedImport');await page.locator('#managedImportFile').setInputFiles(p);
      await page.waitForFunction(()=>$('#managedFileStatus').textContent.includes('読み込みました'),{},{timeout:60000});
      const initial=await guardB();
      const t=Date.now();await page.locator('#managedImportReview').click({timeout:60000});
      assert(await page.locator('#managedImportApply').isEnabled({timeout:60000}));
      const reviewMs=Date.now()-t;
      assert.equal(await guardB(),initial);assert.match(await page.locator('#managedImportSummary').innerText(),new RegExp('読取 '+size+'件'));
      if(size===3000)await snap('88b-focus-large');
      const u=Date.now();await page.locator('#managedImportApply').click({timeout:60000});
      await page.locator('#actionChoices [data-choice="none"]').waitFor({timeout:60000});const applyMs=Date.now()-u;
      await copyChoiceB('none');
      const actual=await page.evaluate(()=>({count:schema7Index(state).size,changed:[...schema7Index(state).values()].filter(e=>e.layer===5&&e.node.text==='修正業務').length,saved:localStorage.getItem(STORE_KEY)===JSON.stringify(state)}));
      assert.deepEqual(actual,{count:size,changed:size-size/50,saved:true});
      timingsB.push({size,reviewMs,applyMs,changed:actual.changed});
      await saveB('88b-focus-'+size+'.json');
    }
    report.managedFocus={checks:focusB,timings:timingsB};
    console.log('#88-B 実ブラウザ規模 '+JSON.stringify(timingsB));
    pass('#88-B 500/3000行の実ブラウザ確認・一括反映・描画・保存');
    report.csp.push(...await page.evaluate(()=>window.__ciCsp||[]));


    // #105：既存の一連の回帰試験に加え、フローティング案内と実操作を確認。
    await page.setViewportSize({width:1440,height:1000});
    await page.evaluate(()=>{setUiSize('medium',false);setPanelOpen(true);setZoom(.65);});
    await menu('mFile','#btnTutorial');await apply();
    await page.locator('#tutorial').waitFor({state:'visible'});
    const tutIds=await page.evaluate(()=>({...TUTORIAL_SAMPLE_IDS}));
    const tutFingerprint=()=>page.evaluate(()=>JSON.stringify({state,undoStack,redoStack,lastSnap,dirty,stored:localStorage.getItem(STORE_KEY),autosave:ui.autosave}));
    const checkPopup=()=>page.evaluate(()=>{
      const el=$('#tutorial'),r=el.getBoundingClientRect(),toolbar=$('#toolbar').getBoundingClientRect();
      return {fixed:getComputedStyle(el).position==='fixed',inside:r.left>=0&&r.top>=0&&r.right<=innerWidth+1&&r.bottom<=innerHeight+1,below:r.top>=toolbar.bottom,
        noOverlap:tutorialTargets.every(t=>{const c=tutorialClip(t),b=tutorialIntersection(tutorialTargetBounds(t,c),c);return !b||!tutorialIntersection(b,r);}),
        panelClear:!$('#panel').getClientRects().length||!tutorialIntersection($('#panel').getBoundingClientRect(),r)};
    });
    const stableTut=await tutFingerprint();
    const markerControls118=()=>page.evaluate(()=>[...document.querySelectorAll('.tutorial-marker-label')].every(l=>[...document.querySelectorAll('#toolbar summary,#toolbar .menu-hint,#toolbar .mlabel')].every(c=>!tutorialIntersection(l.getBoundingClientRect(),c.getBoundingClientRect()))));
    const markerPopup118=()=>page.evaluate(()=>[...document.querySelectorAll('.tutorial-marker,.tutorial-marker-label')].every(m=>!tutorialIntersection(m.getBoundingClientRect(),$('#tutorial').getBoundingClientRect())));
    const baselineSvg118=await page.evaluate(()=>buildSvg('export').svg);
    const start105=await checkPopup();assert.deepEqual(start105,{fixed:true,inside:true,below:true,noOverlap:true,panelClear:true});
    assert(await page.evaluate(()=>schema7Validate(state).get(TUTORIAL_SAMPLE_IDS.task).layer===5&&schema7Validate(state).get(TUTORIAL_SAMPLE_IDS.team).layer===4));
    await page.waitForFunction(()=>!$('#toast').classList.contains('show'));
    await snap('105-start');
    await click('#tutorialNext');await snap('105-copy');
    // 案内の移動だけでは正本・履歴・自動保存を変えない。
    assert.equal(await tutFingerprint(),stableTut);
    await click('#tutorialBack');assert.match(await page.locator('#tutorialProgress').innerText(),/1 \/ 8/);
    await click('#tutorialNext');await click('#tutorialNext');
    assert.match(await page.locator('#tutorialProgress').innerText(),/3 \/ 8/);
    assert.equal(await tutFingerprint(),stableTut);
    // コピーを実行するとサンプル固定IDの移管先がなくなる。案内を継続でき、Undo後に対象が復活する。
    await click('#tutorialBack');
    await page.waitForFunction(()=>tutorialTargets[0]?.dataset.menu==='mFile');
    await click('[data-menu="mFile"]');
    if(await page.locator('#menuHandover').evaluate(el=>el.open))await click('#menuHandoverSummary');
    await page.waitForFunction(()=>tutorialTargets[0]?.id==='menuHandoverSummary');
    assert(await markerControls118());await snap('117-tutorial-file');
    await click('#menuHandoverSummary');
    await page.waitForFunction(()=>tutorialTargets[0]?.id==='btnCopy');
    await snap('117-tutorial-copy');
    await click('#btnCopy');await page.locator('#actionDlg[open]').waitFor();
    await page.keyboard.press('Escape');assert.equal(await tutFingerprint(),stableTut);
    await menu('mFile','#btnCopy');await apply();
    assert((await snapshot()).revised.length);
    await click('#tutorialNext');await click('#tutorialNext');await click('#tutorialNext');
    assert.match(await page.locator('#tutorialStatus').innerText(),/対象が見つからない/);
    await click('#btnUndo');assert.deepEqual(await snapshot(),JSON.parse(stableTut).state);
    await page.waitForFunction(()=>tutorialTargets.length===2);
    await click('#tutorialBack');await click('#tutorialBack');
    const outputDuring105=await page.evaluate(()=>{
      const marker=document.querySelector('.tutorial-marker'),forbidden=/tutorial-target|tutorial-marker|tutorialRetreat|チュートリアル/;
      const pages=makePrintPages(()=>{});
      return !!marker&&!forbidden.test(buildSvg('export').svg)&&!!pages&&pages.every(p=>!forbidden.test(p.svg))&&!forbidden.test(JSON.stringify({state,undoStack,redoStack,stored:localStorage.getItem(STORE_KEY),csv:transitionRows(),managed:managedCsvText(state,'current')}));
    });assert(outputDuring105);
    const task105=rect('task',tutIds.task);
    await task105.click();assert(await page.evaluate(id=>ui.selected?.id===id,tutIds.task));
    await snap('105-edit');
    await task105.dblclick();await page.locator('#inlineName').fill('架空の名称編集');await page.locator('#inlineName').press('Enter');
    if(await page.locator('#renameDlg[open]').isVisible())await click('#renameSource');
    assert.equal(await page.evaluate(id=>buildIndex().get(id).node.text,tutIds.task),'架空の名称編集');
    await click('#btnUndo');
    // #118: 編集パネルは直接編集と別ステップ。対象外の選択では追加ボタンを案内しない。
    await click('#tutorialNext');assert.match(await page.locator('#tutorialProgress').innerText(),/4 \/ 8/);
    await rect('task',tutIds.drag).click();assert(await page.evaluate(()=>tutorialTargets[0]?.dataset.id===tutorial.task));
    await task105.click();await page.evaluate(()=>{if(!ui.panelOpen)togglePanel();});
    const add118=page.locator('#panel [data-tutorial-detail-add="'+tutIds.task+'"]');
    await page.waitForFunction(()=>tutorialTargets[0]?.hasAttribute('data-tutorial-detail-add'));
    const before118=await snapshot();
    await page.locator('#panel').getByRole('button',{name:'削除',exact:true}).first().click();assert.match(await page.locator('#tutorialStatus').innerText(),/対象が見つからない/);
    await click('#btnUndo');assert.deepEqual(await snapshot(),before118);await task105.click();await page.waitForFunction(()=>tutorialTargets[0]?.hasAttribute('data-tutorial-detail-add'));
    await click('#tutorialJump');await snap('118-panel');await page.waitForFunction(()=>!$('#toast').classList.contains('show'));await snap('118-panel-clear');
    await add118.click();const detail118=await page.evaluate(id=>buildIndex().get(id).node.details.at(-1).id,tutIds.task);
    await page.locator('#panel [data-task-input="'+detail118+'"]').fill('架空の詳細業務');
    await page.locator('#panel [data-task-input="'+detail118+'"]').press('Tab');
    await snap('118-panel-added');
    assert.equal(await page.evaluate(id=>buildIndex().get(id)?.node.text,detail118),'架空の詳細業務');
    await click('#btnUndo');await click('#btnUndo');assert.deepEqual(await snapshot(),before118);
    await click('#btnRedo');await click('#btnRedo');assert.equal(await page.evaluate(id=>buildIndex().get(id)?.node.text,detail118),'架空の詳細業務');
    await click('#btnUndo');await click('#btnUndo');assert.deepEqual(await snapshot(),before118);
    await page.evaluate(()=>{setPanelOpen(false);setZoom(.65);});
    await click('#tutorialNext');
    await page.waitForFunction(()=>tutorialTargets.length===2);
    const drag105=await checkPopup();assert(drag105.noOverlap&&drag105.inside);
    const freePaper105=await page.evaluate(()=>!tutorialIntersection($('#tutorial').getBoundingClientRect(),$('#diagram').getBoundingClientRect()));
    assert(freePaper105,'図の外に空きがある代表画面では図を覆わない');
    await page.waitForFunction(()=>!$('#toast').classList.contains('show'));
    await snap('105-transfer');
    await drag(rect('task',tutIds.drag),async()=>{
      const box=await rect('taskbox',tutIds.team).boundingBox();assert(box);
      return {x:box.x+3,y:box.y+box.height/2};
    },async()=>{
      assert(await page.evaluate(()=>getComputedStyle($('#tutorial')).pointerEvents==='none'&&getComputedStyle($('#tutorial')).opacity==='0'));
      assert(await page.locator('#dropHint').isVisible());await snap('118-normal-drag');
    });
    if(await page.locator('#actionDlg[open]').isVisible())await click('#actionChoices [data-choice="delete"]');
    assert(await page.evaluate(({drag,team})=>state.links.some(l=>l.fromId===drag&&l.toId===team)||[...buildIndex().values()].some(x=>x.side==='revised'&&x.organization?.id===team&&(x.node.originId===drag||state.links.some(l=>l.fromId===drag&&l.toId===x.node.id))),tutIds));
    await click('#tutorialNext');await snap('118-normal-history');await click('#btnUndo');
    await click('#tutorialNext');await snap('118-normal-import');
    await click('#tutorialAi');assert(await page.locator('#importDlg').isVisible());assert(await page.locator('#tutorial').isHidden());
    await page.keyboard.press('Escape');assert(await page.locator('#tutorialAi').isVisible());
    await click('#tutorialNext');await snap('118-normal-output');await click('#segPreview');await assertDiagram();await click('#segEdit');
    await page.waitForFunction(()=>!$('#toast').classList.contains('show'));
    await click('[data-menu="mFile"]');await snap('105-menu');
    await page.keyboard.press('Escape');
    const cancellation105=await tutFingerprint();
    await menu('mFile','#btnTutorial');await page.locator('#actionDlg[open]').waitFor();await page.keyboard.press('Escape');
    assert.equal(await tutFingerprint(),cancellation105);
    await fs.writeFile(path.join(out,'105-before-cancel.json'),JSON.stringify(JSON.parse(cancellation105),null,2));
    await fs.writeFile(path.join(out,'105-after-cancel.json'),JSON.stringify(JSON.parse(await tutFingerprint()),null,2));
    await page.setViewportSize({width:720,height:680});await page.evaluate(()=>{setPanelOpen(true);setUiSize('large',false);});
    await page.emulateMedia({reducedMotion:'reduce'});
    // resize/font changes schedule popup positioning on an animation frame; wait for the actual bounds.
    await page.waitForFunction(()=>{const el=$('#tutorial'),r=el.getBoundingClientRect(),toolbar=$('#toolbar').getBoundingClientRect();return getComputedStyle(el).position==='fixed'&&r.left>=0&&r.top>=toolbar.bottom&&r.right<=innerWidth+1&&r.bottom<=innerHeight+1;});
    const narrow105=await checkPopup();assert(narrow105.inside&&narrow105.below);
    await snap('105-narrow-large');
    await click('#tutorialRetreat');assert.equal(await page.locator('#tutorialRetreat').getAttribute('aria-expanded'),'false');
    assert(await page.locator('#tutorialNext').isHidden());
    await snap('105-retreated');
    await page.locator('#tutorialRetreat').press('Enter');
    assert.equal(await page.locator('#tutorialRetreat').getAttribute('aria-expanded'),'true');
    assert(await page.evaluate(()=>[...document.querySelectorAll('.tutorial-marker')].every(el=>getComputedStyle(el).animationName==='none')));
    await page.setViewportSize({width:1440,height:1000});await page.evaluate(()=>{setUiSize('medium',false);setPanelOpen(false);setZoom(.65);});
    await page.emulateMedia({reducedMotion:'no-preference'});
    await click('#tutorialNext');assert.match(await page.locator('#tutorialTitle').innerText(),/完了/);
    assert.equal(await page.locator('#tutorialMarkers .tutorial-marker').count(),0);
    await snap('105-complete');
    const completion105=await tutFingerprint();
    const clean105=await page.evaluate(()=>{
      const forbidden=/tutorial-target|tutorial-marker|tutorialRetreat|チュートリアル完了/;
      const svg=buildSvg('export').svg,print=makePrintPages(()=>{});
      return !forbidden.test(svg)&&!!print&&print.every(p=>!forbidden.test(p.svg))&&!forbidden.test(JSON.stringify({state,undoStack,redoStack,stored:localStorage.getItem(STORE_KEY),csv:transitionRows(),managed:managedCsvText(state,'current')}));
    });
    assert(clean105);await click('#tutorialEnd');assert.equal(await tutFingerprint(),completion105);
    assert(await page.evaluate(()=>!tutorial&&$('#tutorial').hidden&&!document.querySelector('.tutorial-target,.tutorial-marker')&&!tutorialMarkerFrame));
    report.tutorial105={start105,drag105,narrow105,clean105,outputDuring105,freePaper105,copyUndo:true,missingTargetRecovery:true,preview:true,initialNavigationUnchanged:true,cancelUnchanged:true,completeUnchanged:true};
    pass('#105 ポップアップ、8ステップ、編集・実ドラッグ・退避・狭幅文字大・取消・完了・出力分離');
    report.csp.push(...await page.evaluate(()=>window.__ciCsp||[]));

    // #116：同一画面への2導線、実入力、警告・中止、非破壊、狭幅文字大。
    await page.setViewportSize({width:1440,height:1000});
    await page.evaluate(()=>{setUiSize('medium',false);ui.selected=null;ui.multi=[];setPanelOpen(true);renderPanel();});
    const fp116=()=>page.evaluate(()=>JSON.stringify({state,undoStack,redoStack,lastSnap,dirty,stored:localStorage.getItem(STORE_KEY),autosave:ui.autosave}));
    const before116=await fp116();
    await snap('116-entries');
    await click('#guideImportText');
    assert.equal(await page.locator('#impAi').evaluate(e=>e.open),false);
    assert(await page.locator('#impText').evaluate(e=>e===document.activeElement));
    await snap('116-standard');
    await page.keyboard.press('Escape');
    assert(await page.locator('#guideImportText').evaluate(e=>e===document.activeElement));
    await click('#guideAiPrompt');
    assert(await page.locator('#impAi').evaluate(e=>e.open));
    assert(await page.locator('#impCopyPrompt').evaluate(e=>e===document.activeElement));
    await snap('116-ai');
    // クリップボードAPI成否はブラウザ内で注入。OSへの貼付を保証する試験ではない。
    await page.evaluate(()=>{window.__ciCopyText=copyText;copyText=async text=>{window.__ciCopied=text;return true;};});
    await click('#impCopyPrompt');assert.match(await page.locator('#impCopyStatus').innerText(),/コピーしました/);
    assert(await page.evaluate(()=>window.__ciCopied===AI_PROMPT));
    await page.evaluate(()=>{copyText=async()=>false;});
    await click('#impCopyPrompt');assert(await page.locator('#impPromptDetails').evaluate(e=>e.open));
    assert.match(await page.locator('#impCopyStatus').innerText(),/手動でコピー/);
    await page.evaluate(()=>{copyText=window.__ciCopyText;delete window.__ciCopyText;delete window.__ciCopied;});
    await page.keyboard.press('Escape');assert.equal(await fp116(),before116);
    assert(await page.locator('#guideAiPrompt').evaluate(e=>e===document.activeElement));
    await click('#guideImportText');
    const select116=async(side,mode)=>{
      await page.locator('input[name=impSide][value='+side+']').check();
      await page.locator('input[name=impMode][value='+mode+']').check();
    };
    const csv116='L1,L2,L3,L4,L5,L6,状態\n架空局,,試験課,,確認業務,,\n架空局,,試験課,,確認業務,,\n架空局,,空組織,,,,';
    await select116('revised','append');
    assert.match(await page.locator('#impSelection').innerText(),/改正後.*追加/);
    assert(await page.locator('#impReplaceNote').isHidden());
    assert(await page.locator('#impRevNote').isVisible());
    await snap('116-selection');
    await page.locator('#impText').fill(csv116);
    assert.match(await page.locator('#impResult').innerText(),/入力 3行／有効 3行.*重複統合 1行.*対象外 0行.*統合後 2行／業務 1件/);
    assert.match(await page.locator('#impTree').innerText(),/空組織/);
    await page.locator('#impTree').scrollIntoViewIfNeeded();await snap('116-preview');
    await page.locator('#impTree').screenshot({path:path.join(out,'116-preview-tree.png'),animations:'disabled'});
    await page.locator('#impText').fill(csv116+'\n不正');
    assert.match(await page.locator('#impResult').innerText(),/入力 4行／有効 3行.*対象外 1行／警告 1件/);
    assert(await page.locator('#impRun').isEnabled());await page.locator('#impWarnings').scrollIntoViewIfNeeded();await snap('116-warning');
    await page.locator('#impText').fill(csv116+'\n架空局,,試験課,,確認業務,,新設\n架空局,,試験課,,確認業務,,廃止');
    assert(await page.locator('#impRun').isDisabled());assert.match(await page.locator('#impResult').innerText(),/取り込み中止/);
    await page.locator('#impResult').scrollIntoViewIfNeeded();await snap('116-error');
    await select116('current','replace');assert(await page.locator('#impReplaceNote').isVisible());assert(await page.locator('#impRevNote').isHidden());
    await page.locator('#impText').fill(csv116);
    await select116('current','append');assert.match(await page.locator('#impSelection').innerText(),/現行.*追加/);
    await select116('revised','replace');assert.match(await page.locator('#impSelection').innerText(),/改正後.*置き換え/);
    await page.locator('#impClose').focus();await page.keyboard.press('Shift+Tab');assert(await page.locator('#impRun').evaluate(e=>e===document.activeElement));
    await page.keyboard.press('Tab');assert(await page.locator('#impClose').evaluate(e=>e===document.activeElement));
    await click('#impCancel');assert.equal(await fp116(),before116);
    await fs.writeFile(path.join(out,'116-before-cancel.json'),before116);
    await fs.writeFile(path.join(out,'116-after-cancel.json'),await fp116());
    await page.setViewportSize({width:720,height:680});await page.evaluate(()=>setUiSize('large',false));
    await snap('116-narrow-entries');
    await click('#guideImportText');
    assert(await page.locator('#importDlg .dlg').evaluate(e=>{const r=e.getBoundingClientRect();return r.left>=0&&r.right<=innerWidth+1&&r.top>=0&&r.bottom<=innerHeight+1;}));
    await snap('116-narrow-large');
    await page.keyboard.press('Escape');assert.equal(await fp116(),before116);
    await page.setViewportSize({width:1440,height:1000});await page.evaluate(()=>setUiSize('medium',false));
    // 改正後追加の確定・UndoはUIで実行。既存テストの現行追加・両側置換と合わせる。
    await click('#guideImportText');await select116('revised','append');
    await page.locator('#impText').fill(csv116);
    const beforeAppend116=await snapshot();
    const expectedAppend116=await page.evaluate(raw=>{
      const p=importPlan(parseImport(raw),'revised','append');
      const semantic=nodes=>nodes.map(({id,children,details,...n})=>({...n,...(children?{children:semantic(children)}:{}),...(details?{details:semantic(details)}:{})}));
      return semantic(p.next.revised);
    },csv116);
    await click('#impRun');
    assert.equal(await page.locator('#importDlg').isVisible(),false);
    const actualAppend116=await page.evaluate(()=>{
      const semantic=nodes=>nodes.map(({id,children,details,...n})=>({...n,...(children?{children:semantic(children)}:{}),...(details?{details:semantic(details)}:{})}));
      return semantic(state.revised);
    });
    assert.deepEqual(actualAppend116,expectedAppend116);
    await click('#btnUndo');assert.deepEqual(await snapshot(),beforeAppend116);
    await fs.copyFile(path.join(root,'docs/plans/issue-116-ai-evaluation.md'),path.join(out,'116-ai-evaluation.md'));
    const exampleParsed116=await page.evaluate(()=>parseImport(IMPORT_EXAMPLE));
    assert(!exampleParsed116.error&&!exampleParsed116.warns.length);
    // #126: 内蔵の架空例を実際の取り込み計画で確認する。AI生成結果ではない。
    const example126=await page.evaluate(()=>{
      const empty=schema7Blank(),before=JSON.stringify(empty);
      const plan=schema7PlanImport(parseImport(IMPORT_EXAMPLE),'current','replace',empty);
      const entries=[...schema7Validate(plan.next).values()];
      const parents=entries.filter(e=>e.layer===5&&e.node.text==='文書の収受');
      return {parents:parents.length,details:parents[0]?.node.details.map(d=>d.text),
        status:parents[0]?.node.status,orgPath:parents[0]?.path.slice(0,-1).map(n=>n.name),
        direct:entries.some(e=>e.layer===5&&e.node.text==='公印の管理'&&e.parent.layer===3&&!e.node.details.length),
        count:plan.count,sourceUnchanged:JSON.stringify(empty)===before};
    });
    assert.deepEqual(example126,{parents:1,details:['受付','仕分け'],status:'abolished',orgPath:['行政局','総務部','総務課','総務係'],direct:true,count:3,sourceUnchanged:true});
    report.import126={authoredExample:true,sharedParent:true,orgPath:true,parentStatus:true,standaloneTask:true,sourceUnchanged:true,independentAiComparison:'not-run'};
    await fs.writeFile(path.join(out,'116-ai-example-parsed.json'),JSON.stringify({source:'authored-example-not-ai-output',parsed:exampleParsed116},null,2));
    report.import116={entryPoints:true,copySuccessAndFailureInjected:true,counts:true,warning:true,conflictBlocked:true,selection:true,keyboard:true,cancelUnchanged:true,narrowBounds:true,revisedAppendAndUndo:true,exampleParsed:true,independentAiComparison:'not-run'};
    pass('#116 標準取り込み・AI導線・件数・警告と中止・取消・フォーカス・狭幅文字大');

    // #117：実クリック・キーボードによるメニューの開閉と正本分離。
    await page.waitForFunction(()=>!$('#toast').classList.contains('show'));
    await page.setViewportSize({width:1440,height:1000});
    await page.evaluate(()=>{setUiSize('medium',false);closeMenus();setPanelOpen(false);});
    const fp117=()=>page.evaluate(()=>JSON.stringify({state,undoStack,redoStack,lastSnap,dirty,stored:localStorage.getItem(STORE_KEY),autosave:ui.autosave,svg:buildSvg('export').svg}));
    const before117=await fp117();
    const view117=page.locator('[data-menu="mView"]');
    await view117.click();
    assert.equal(await page.locator('#mView .menu-layer-grid > .mrow').count(),6);
    assert.equal(await page.locator('.menu-layer-grid').evaluate(e=>getComputedStyle(e).gridTemplateColumns.split(' ').length),2);
    assert.equal(await page.locator('#toolbar > .tb-left #btnCopy,#mMore #btnCopy,#moreCopy').count(),0);
    for(const id of ['menuDepts','menuFilter','menuLayout','menuDesign','menuScreen']){
      if(await page.locator('#'+id).evaluate(el=>el.open))await click('#'+id+'Summary');
    }
    await snap('117-view-closed');
    const deptExpected117=await page.evaluate(()=>{
      const changed=state.meta.settings.onlyChanged?changedDepts():new Set();
      return ['current','revised'].map(side=>sideName(side)+' '+visibleDepts(side,changed).length+'/'+scopeOrganizations(side).length+'部').join(' ／ ');
    });
    assert.equal(await page.locator('#deptSummaryCount').innerText(),deptExpected117);
    await page.locator('#menuDeptsSummary').focus();
    await page.keyboard.press('Enter');
    assert(await page.locator('#menuDepts').evaluate(el=>el.open));
    await page.waitForFunction(()=>localStorage.getItem('otm:menu-open:menuDepts')==='1');
    assert(await page.locator('#mView').isVisible());
    await snap('117-view-depts');
    await click('#menuDeptsSummary');
    await click('#menuFilterSummary');await click('#menuLayoutSummary');await click('#menuDesignSummary');await click('#menuScreenSummary');
    await snap('117-view-expanded');
    await page.keyboard.press('Escape');
    assert(await view117.evaluate(el=>el===document.activeElement));
    assert.equal(await view117.getAttribute('aria-expanded'),'false');
    assert.equal(await fp117(),before117);
    await view117.click();assert(await page.locator('#menuFilter').evaluate(el=>el.open));
    for(const id of ['menuFilter','menuLayout','menuDesign','menuScreen'])await click('#'+id+'Summary');
    await page.keyboard.press('Escape');
    await click('[data-menu="mFile"]');
    if(await page.locator('#menuHandover').evaluate(el=>el.open))await click('#menuHandoverSummary');
    await snap('117-file');
    await click('#menuHandoverSummary');assert(await page.locator('#btnCopy').isVisible());
    assert(await page.locator('#btnNextCurrent').isVisible());await snap('117-handover');
    await page.keyboard.press('Escape');
    await click('[data-menu="mExport"]');await snap('117-export');
    for(const id of ['menuImageOptions','menuPrintOptions','menuSharedOptions'])await openGroup(id);
    await snap('117-export-options');
    await page.keyboard.press('Escape');
    assert.equal(await fp117(),before117);
    await page.setViewportSize({width:720,height:680});await page.evaluate(()=>setUiSize('large',false));
    await view117.click();
    assert.equal(await page.locator('.menu-layer-grid').evaluate(e=>getComputedStyle(e).gridTemplateColumns.split(' ').length),1);
    assert(await page.locator('#mView').evaluate(e=>{const r=e.getBoundingClientRect();return r.left>=0&&r.right<=innerWidth+1&&r.bottom<=innerHeight+1&&e.scrollWidth<=e.clientWidth+1;}));
    await snap('117-narrow-view');
    await page.keyboard.press('Escape');
    await click('[data-menu="mFile"]');assert(await page.locator('#menuHandover').evaluate(el=>el.open));
    await page.locator('#btnCopy').scrollIntoViewIfNeeded();await snap('117-narrow-file');
    await page.keyboard.press('Escape');assert.equal(await fp117(),before117);
    await page.setViewportSize({width:1440,height:1000});await page.evaluate(()=>setUiSize('medium',false));
    await fs.writeFile(path.join(out,'117-before.json'),before117);
    await fs.writeFile(path.join(out,'117-after.json'),await fp117());
    // 選択による件数更新・フォーカス・Undo、外側クリック。
    await view117.click();await openGroup('menuDepts');
    const deptBefore117=await snapshot();
    const firstDept117=page.locator('#deptList input').first();
    await page.locator('#menuDeptsSummary').focus();await page.keyboard.press('Tab');
    assert(await firstDept117.evaluate(el=>el===document.activeElement));
    const firstId117=await firstDept117.getAttribute('data-scope-id');
    await firstDept117.click();
    assert((await snapshot()).meta.settings.hidden.includes(firstId117));
    assert(await page.locator('#deptList input').first().evaluate(el=>el===document.activeElement));
    const count117=()=>page.evaluate(()=>['current','revised'].map(side=>sideName(side)+' '+visibleDepts(side,state.meta.settings.onlyChanged?changedDepts():new Set()).length+'/'+scopeOrganizations(side).length+'部').join(' ／ '));
    assert.equal(await page.locator('#deptSummaryCount').innerText(),await count117());
    assert.notEqual(await count117(),deptExpected117);
    await page.locator('#titleInput').click();assert.equal(await view117.getAttribute('aria-expanded'),'false');
    await click('#btnUndo');assert.deepEqual(await snapshot(),deptBefore117);
    // 長名称の実データを描画し、メニュー内の折返し・狭幅を確認。
    await page.evaluate(()=>{const x=JSON.parse(JSON.stringify(state));setState(x);state.meta.headers=state.meta.headers.map((v,i)=>'架空の非常に長い階層名称'+(i+1)+'長名称確認'.repeat(4));scopeOrganizations('current')[0].name='架空の非常に長い部の名称'.repeat(5);renderAll();});
    for(const width of [1440,720]){
      await page.setViewportSize({width,height:width===1440?1000:680});
      await page.evaluate(w=>setUiSize(w===1440?'medium':'large',false),width);
      await view117.click();await openGroup('menuDepts');
      assert(await page.locator('#mView').evaluate(e=>e.scrollWidth<=e.clientWidth+1));
      assert(await page.locator('#deptList').evaluate(e=>e.scrollWidth<=e.clientWidth+1));
      await snap('117-long-'+width);await page.keyboard.press('Escape');
    }
    // 狭幅・文字大で第2ステップの実操作（入口→見出し→コピー→取消）。
    await page.evaluate(()=>{restartTutorial(true);setPanelOpen(false);setUiSize('large',false);});
    await page.waitForFunction(()=>!$('#toast').classList.contains('show'));
    const narrowTut117=await snapshot();
    await snap('118-narrow-start');
    for(const [size,expected] of [['small',14],['medium',16],['large',18]]){await page.evaluate(s=>setUiSize(s,false),size);assert.equal(await page.locator('#tutorialText').evaluate(e=>parseFloat(getComputedStyle(e).fontSize)),expected);}
    const navBefore118=await tutFingerprint(),navSvg118=await page.evaluate(()=>buildSvg('export').svg);
    await click('#tutorialNext');
    await page.waitForFunction(()=>tutorialTargets[0]?.dataset.menu==='mFile');
    await click('[data-menu="mFile"]');
    if(await page.locator('#menuHandover').evaluate(el=>el.open))await click('#menuHandoverSummary');
    await page.waitForFunction(()=>tutorialTargets[0]?.id==='menuHandoverSummary');
    await page.locator('#menuHandoverSummary').scrollIntoViewIfNeeded();assert(await markerControls118());
    assert(await page.evaluate(()=>!tutorialIntersection($('#mFile').getBoundingClientRect(),$('#tutorial').getBoundingClientRect())));await snap('117-narrow-tutorial-file');
    await click('#menuHandoverSummary');await page.waitForFunction(()=>tutorialTargets[0]?.id==='btnCopy');
    await page.locator('#btnCopy').scrollIntoViewIfNeeded();await snap('117-narrow-tutorial-copy');
    await click('#btnCopy');await page.locator('#actionDlg[open]').waitFor();await page.keyboard.press('Escape');
    assert.deepEqual(await snapshot(),narrowTut117);assert.equal(await tutFingerprint(),navBefore118);assert.equal(await page.evaluate(()=>buildSvg('export').svg),navSvg118);
    await fs.writeFile(path.join(out,'118-before-navigation.json'),navBefore118);await fs.writeFile(path.join(out,'118-after-navigation.json'),await tutFingerprint());
    await fs.writeFile(path.join(out,'118-before-navigation.svg'),navSvg118);await fs.writeFile(path.join(out,'118-after-navigation.svg'),await page.evaluate(()=>buildSvg('export').svg));
    // #118 狭幅・文字大のコピー確定、復元、パネル実操作、ドラッグ。
    await menu('mFile','#btnCopy');await apply();
    assert.notDeepEqual(await snapshot(),narrowTut117);await click('#btnUndo');assert.deepEqual(await snapshot(),narrowTut117);
    await click('#tutorialNext');
    // #121 P3-02: コピー確定→Undo→直接編集。通知の表示中を必須にする。
    assert(await page.locator('#toast').evaluate(el=>el.classList.contains('show')));
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    assert(await page.evaluate(()=>$('#toast').classList.contains('show')&&!tutorialIntersection($('#toast').getBoundingClientRect(),$('#tutorial').getBoundingClientRect())));
    await snap('118-narrow-direct');
    await page.waitForFunction(()=>!$('#toast').classList.contains('show')&&Number(getComputedStyle($('#toast')).opacity)===0);
    await snap('121-narrow-direct-clear');
    await click('#tutorialRetreat');await click('#tutorialRetreat');
    await click('#tutorialNext');assert.equal(await page.evaluate(()=>tutorialStepId()),'panel');
    await click('#tutorialJump');await task105.click();
    assert(await page.evaluate(()=>tutorialTargets[0]?.id==='btnPanel'));
    await click('#btnPanel');await page.waitForFunction(()=>tutorialTargets[0]?.hasAttribute('data-tutorial-detail-add'));
    await click('#tutorialJump');
    // 前段で実コピー通知の消失を待ったため、ここは配置確認用に同じ長さの通知を明示的に表示する。
    await page.evaluate(()=>toast('改正後側に複製しました。廃止指定の組織・業務は複製していません。'));
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    assert(await page.evaluate(()=>$('#toast').classList.contains('show')&&!tutorialIntersection($('#toast').getBoundingClientRect(),$('#panel').getBoundingClientRect())&&!tutorialIntersection($('#toast').getBoundingClientRect(),$('#tutorial').getBoundingClientRect())));
    assert(await page.evaluate(()=>!tutorialIntersection($('#toast').getBoundingClientRect(),$('#zoomCtl').getBoundingClientRect())),'#125 狭幅チュートリアル・パネル展開中のズーム非重複');
    await snap('118-narrow-panel');
    await page.waitForFunction(()=>!$('#toast').classList.contains('show'));await snap('118-narrow-panel-clear');
    const panelBefore118=await snapshot();await add118.click();
    const narrowDetail118=await page.evaluate(id=>buildIndex().get(id).node.details.at(-1).id,tutIds.task);
    await page.locator('#panel [data-task-input="'+narrowDetail118+'"]').fill('狭幅で追加した詳細');
    await page.locator('#panel [data-task-input="'+narrowDetail118+'"]').press('Tab');
    assert.equal(await page.evaluate(id=>buildIndex().get(id)?.node.text,narrowDetail118),'狭幅で追加した詳細');
    await snap('118-narrow-panel-added');await click('#btnUndo');await click('#btnUndo');assert.deepEqual(await snapshot(),panelBefore118);
    await click('#btnPanel');await click('#tutorialNext');assert.equal(await page.evaluate(()=>tutorialStepId()),'transfer');
    await click('#tutorialJump');assert(await markerPopup118());assert((await checkPopup()).noOverlap);await snap('118-narrow-transfer-destination');await click('#tutorialJump');assert(await markerPopup118());assert((await checkPopup()).noOverlap);await snap('118-narrow-transfer-source');
    await click('#btnZoomFit');await click('#tutorialRetreat');
    const transferBefore118=await snapshot();
    await drag(rect('task',tutIds.drag),async()=>{const box=await rect('taskbox',tutIds.team).boundingBox();assert(box);return {x:box.x+3,y:box.y+box.height/2};},async()=>{
      assert(await page.locator('#dropHint').isVisible());assert.equal(await page.locator('#dropHintHelp').innerText(),'ここにドロップすると係へ移管します');assert(await page.evaluate(()=>getComputedStyle($('#tutorial')).pointerEvents==='none'));await snap('118-narrow-drag');
    });
    if(await page.locator('#actionDlg[open]').isVisible())await click('#actionChoices [data-choice="delete"]');
    assert(await page.evaluate(({drag,team})=>state.links.some(l=>l.fromId===drag&&l.toId===team)||[...buildIndex().values()].some(x=>x.side==='revised'&&x.organization?.id===team&&(x.node.originId===drag||state.links.some(l=>l.fromId===drag&&l.toId===x.node.id))),tutIds));
    const transferAfter118=await snapshot();await click('#btnUndo');assert.deepEqual(await snapshot(),transferBefore118);await click('#btnRedo');assert.deepEqual(await snapshot(),transferAfter118);await click('#btnUndo');
    await click('#tutorialRetreat');await click('#tutorialNext');await snap('118-narrow-history');await click('#tutorialNext');await snap('118-narrow-import');
    await click('#tutorialAi');assert(await page.locator('#importDlg').isVisible());await page.keyboard.press('Escape');assert(await page.locator('#tutorialAi').isVisible());
    await click('#tutorialNext');await snap('118-narrow-output');await click('#tutorialNext');await snap('118-narrow-complete');
    assert.equal(await page.evaluate(()=>tutorialStepId()),'complete');await click('#tutorialEnd');
    report.tutorial118={narrowCopyUndo:true,narrowPanelAddUndo:true,narrowTransferUndoRedo:true,narrowComplete:true,wrongSelection:true,panelTargetRecovery:true,uiSizes:true,markerControls:true,markerPopup:true,transferTargetsClear:true,toastPanelClear:true,navigationUnchanged:true,dropHelp121:true,toastDirectClear121:true};pass('#118 狭幅文字大 コピー・詳細追加・実ドラッグ・Undo/Redo・完走');
    // #124: 実ラベルのクリックと狭幅折返し。16:9は一時状態、付箋は既存の保存設定。
    const outputBefore124=await snapshot();
    const slideBefore124=await page.evaluate(()=>!!ui.slideExport);
    for(const width of [1440,720,360]){
      await page.setViewportSize({width,height:width===1440?900:680});
      await page.evaluate(w=>{setPanelOpen(false);setUiSize(w===1440?'medium':'large',false);closeMenus();},width);
      await click('[data-menu="mExport"]');
      for(const [group,id] of [['menuImageOptions','chkSlideExport'],['menuSharedOptions','chkIncludeNotes']]){
        await openGroup(group);
        const input=page.locator('#'+id),label=page.locator('label:has(>#'+id+')'),copy=label.locator('span');
        await label.scrollIntoViewIfNeeded();
        assert(await label.evaluate(el=>{
          const r=el.getBoundingClientRect(),a=el.firstElementChild.getBoundingClientRect(),b=el.lastElementChild.getBoundingClientRect();
          return Math.abs(a.left-r.left-10)<=1&&Math.abs(b.left-a.right-8)<=1&&b.right<=r.right-9&&b.top>=r.top&&b.bottom<=r.bottom&&el.scrollWidth<=el.clientWidth+1;
        }),'#124 左寄せ・入力との間隔・行内折返し '+width+' '+id);
        const before=await input.isChecked();await copy.click();assert.equal(await input.isChecked(),!before);
        if(id==='chkSlideExport'){
          assert.equal(await page.evaluate(()=>!!ui.slideExport),!before);assert.deepEqual(await snapshot(),outputBefore124);
          await copy.click();assert.equal(await input.isChecked(),before);
        }else{
          assert.equal((await snapshot()).meta.settings.includeNotes,!before);
          await page.keyboard.press('Escape');await click('#btnUndo');assert.deepEqual(await snapshot(),outputBefore124);
          await click('[data-menu="mExport"]');
        }
        await label.scrollIntoViewIfNeeded();await snap('124-'+width+'-'+id);
      }
      await openGroup('menuPrintOptions');assert.equal(await page.locator('#printPaper input[type=radio]').count(),2);
      assert(await page.locator('#mExport').evaluate(el=>el.scrollWidth<=el.clientWidth+1));
      await page.keyboard.press('Escape');assert.equal(await page.evaluate(()=>!!ui.slideExport),slideBefore124);
    }
    // #125: 通知を実際に表示し、ズーム操作の帯から離れることと保存警告の永続表示を確認。
    await page.setViewportSize({width:720,height:680});
    await page.evaluate(()=>{setPanelOpen(true);setUiSize('large',false);closeMenus();});
    const fp125=()=>page.evaluate(()=>JSON.stringify([state,undoStack,redoStack,lastSnap,dirty,localStorage.getItem(STORE_KEY),ui.autosave]));
    const before125=await fp125(),warningBefore125=await page.evaluate(()=>storageWarning);
    const toastClear125=()=>page.evaluate(()=>{
      const t=$('#toast'),r=t.getBoundingClientRect(),z=$('#zoomCtl').getBoundingClientRect();
      return t.classList.contains('show')&&r.bottom<=z.top&&r.left>=0&&r.right<=innerWidth&&r.top>=0&&getComputedStyle(t).pointerEvents==='none';
    });
    await page.evaluate(()=>toast('改正後側に複製しました。廃止指定の組織・業務は複製していません。',5000));
    assert(await toastClear125());await snap('125-narrow-toast');
    const zoomBefore125=await page.evaluate(()=>ui.zoom);
    await click('#btnZoomOut');assert(await page.evaluate(z=>ui.zoom<z,zoomBefore125)||zoomBefore125===await page.evaluate(()=>clampZoom(0)));
    // 表示経路の試験用警告。実保存の異常系は既存#97等の試験を維持。
    await page.evaluate(()=>showStorageWarning('自動保存できませんでした。［保存］でJSONを保存してください。'));
    assert(await toastClear125());assert.match(await page.locator('#toast').textContent(),/自動保存できません/);
    await snap('125-narrow-storage-warning');
    await click('[data-menu="mFile"]');await page.locator('#storageWarning').scrollIntoViewIfNeeded();
    assert(await page.locator('#storageWarning').isVisible());assert.match(await page.locator('#storageWarning').innerText(),/自動保存できません/);
    await snap('125-persistent-warning');await page.keyboard.press('Escape');
    await page.evaluate(()=>toast('通知終了後の確認',300));
    await page.waitForFunction(()=>!$('#toast').classList.contains('show')&&Number(getComputedStyle($('#toast')).opacity)===0);
    await click('[data-menu="mFile"]');assert(await page.locator('#storageWarning').isVisible());await page.keyboard.press('Escape');
    await page.evaluate(msg=>{showStorageWarning(msg);$('#toast').classList.remove('show');},warningBefore125);
    assert.equal(await fp125(),before125);
    await page.setViewportSize({width:360,height:680});await page.evaluate(()=>{setPanelOpen(false);toast('狭幅の通知表示確認',5000);});
    assert(await toastClear125());await snap('125-extreme-narrow');await page.evaluate(()=>$('#toast').classList.remove('show'));
    assert.equal(await fp125(),before125);
    report.ui124125={labelClick:true,narrowWrap:true,slideTransient:true,notesUndo:true,otherSettings:true,tutorialZoomClear:true,normalZoomClear:true,persistentWarning:true,extremeNarrow:true,stateUnchanged:true};
    pass('#124・#125 出力ラベル操作・狭幅文字大・通知とズームの分離・保存警告の維持');
    // UI専用開閉設定が実リロードで復元される（図のデータと別）。
    await page.waitForFunction(()=>localStorage.getItem('otm:menu-open:menuHandover')==='1');
    await page.reload();
    assert(await page.locator('#menuHandover').evaluate(el=>el.open));
    assert(await page.locator('#menuDepts').evaluate(el=>el.open));
    report.menu117={groups:true,layerGrid:true,deptSummary:true,keyboardAndFocus:true,openState:true,unchanged:true,narrowBounds:true,tutorialRoute:true,selectionUndo:true,longNames:true,narrowTutorialCancel:true,reload:true};
    pass('#117 メニュー構成・開閉・件数・キーボード・正本分離・狭幅文字大');

    // #160 実画面上の遷移線クリック・スクロール・パン・切替と出力分離。
    {
      await page.setViewportSize({width:1100,height:720});
      if(await page.locator('#newProjectDlg[open]').count())await click('#projectCancel');
      await page.evaluate(()=>{setUiSize('medium',false);closeMenus();});
      const ids=await page.evaluate(()=>{
        const s=defaultState(),a=mkNode(2,'架空現行部'),b=mkNode(2,'架空改正後部'),
          c=mkNode(3,'架空現行課'),d=mkNode(3,'架空改正後課'),t=mkNode(4,'架空現行係'),u=mkNode(4,'架空改正後係');
        a.children=[c];b.children=[d];c.children=[t];d.children=[u];
        t.children=Array.from({length:48},(_,i)=>mkTask('架空現行业務'+i));
        u.children=Array.from({length:48},(_,i)=>mkTask('架空改正後業務'+i));
        s.current=[a];s.revised=[b];
        s.links=Array.from({length:16},(_,i)=>({id:newObjectId(),relation:'individual',fromId:t.children[i].id,toId:u.children[47-i].id,color:''}));
        s.meta.settings.alignLevel=4;s.meta.settings.arrowStyle='curve';
        schema7Validate(s);setState(s);setMode('edit');setPanelOpen(false);renderAll();setZoom(1.1);
        return s.links.map(l=>l.id);
      });
      const fingerprint=()=>page.evaluate(()=>JSON.stringify([state,undoStack,redoStack,lastSnap,localStorage.getItem(STORE_KEY),buildSvg('export').svg]));
      // 交差箇所だけでなく各パス全体を探索する。スクロール後は次の描画を待ち、
      // 実際の画面上で対象リンクに当たる座標だけを採用する（直接イベント発火は禁止）。
      const probePoint=async id=>page.evaluate(async id=>{
          const w=$('#canvasWrap'),paths=[...document.querySelectorAll('#diagram .linkhit')].filter(e=>e.dataset.id===id);
          const seen=new Map();
          for(const p of paths){
            const length=p.getTotalLength();
            for(const fraction of [.48,.25,.75,...Array.from({length:39},(_,i)=>(i+1)/40)]){
              const r=w.getBoundingClientRect(),pos=p.getPointAtLength(length*fraction),q=pos.matrixTransform(p.getScreenCTM());
              w.scrollLeft+=q.x-(r.left+w.clientLeft+w.clientWidth/2);
              w.scrollTop+=q.y-(r.top+w.clientTop+w.clientHeight/2);
              await new Promise(requestAnimationFrame);
              const f=pos.matrixTransform(p.getScreenCTM()),target=document.elementFromPoint(f.x,f.y),hit=target?.closest('[data-kind="link"]');
              const key=hit?.dataset.id===id?'対象':hit?'別の線':target?.id||target?.tagName||'画面外';
              seen.set(key,(seen.get(key)||0)+1);
              if(hit?.dataset.id===id&&f.x>r.left+w.clientLeft+10&&f.x<r.left+w.clientLeft+w.clientWidth-10&&f.y>r.top+w.clientTop+10&&f.y<r.top+w.clientTop+w.clientHeight-10)return {point:{x:f.x,y:f.y}};
            }
          }
          return {point:null,style:state.meta.settings.arrowStyle,paths:paths.length,visibleLinks:diagramInteraction?.links.length,targets:[...seen],scroll:[w.scrollLeft,w.scrollTop,w.scrollWidth,w.scrollHeight],viewport:[w.clientWidth,w.clientHeight],dialogs:[...document.querySelectorAll('dialog[open]')].map(e=>e.id)};
        },id);
      const point=async id=>{
        const result=await probePoint(id);
        assert(result.point,'#160 実クリック位置取得: '+JSON.stringify(result));
        return result.point;
      };
      const fixed=async id=>{
        const actual=await page.evaluate(id=>({
          ids:ui.fixedConnection?.ids||[],selected:ui.selected?.id||null,
          shown:(()=>{const arrows=[...document.querySelectorAll('#diagram [data-rel-kind="arrow"]')].filter(e=>JSON.parse(e.dataset.relLinks).includes(id));return arrows.length>0&&arrows.every(e=>!e.classList.contains('rel-dim'));})(),
          others:[...document.querySelectorAll('#diagram [data-rel-kind="arrow"]')].some(e=>!JSON.parse(e.dataset.relLinks).includes(id)&&e.classList.contains('rel-dim'))
        }),id);
        assert.deepEqual(actual.ids,[id]);assert(actual.shown&&actual.others);
        return actual.selected;
      };
      const before=await fingerprint();
      let p=await point(ids[0]);assert(p,'#160 実クリック位置1');await page.mouse.click(p.x,p.y);
      assert.equal(await fixed(ids[0]),ids[0]);
      const scroll=()=>page.evaluate(()=>({x:$('#canvasWrap').scrollLeft,y:$('#canvasWrap').scrollTop,maxX:$('#canvasWrap').scrollWidth-$('#canvasWrap').clientWidth,maxY:$('#canvasWrap').scrollHeight-$('#canvasWrap').clientHeight}));
      const initial=await scroll();assert(initial.maxY>200&&initial.maxX>0,'#160 縦横スクロール可能な図');
      await page.mouse.wheel(initial.x<initial.maxX/2?160:-160,initial.y<initial.maxY/2?280:-280);
      await page.waitForFunction(initial=>$('#canvasWrap').scrollTop!==initial.y&&$('#canvasWrap').scrollLeft!==initial.x,initial);
      await fixed(ids[0]);
      const panStart=await scroll(),box=await page.locator('#canvasWrap').boundingBox();
      const center={x:box.x+box.width/2,y:box.y+box.height/2};
      await page.mouse.move(center.x,center.y);await page.mouse.down({button:'middle'});
      await page.mouse.move(center.x+(panStart.x<panStart.maxX/2?-80:80),center.y+(panStart.y<panStart.maxY/2?-100:100),{steps:5});
      await page.mouse.up({button:'middle'});assert.notEqual((await scroll()).y,panStart.y);
      await fixed(ids[0]);await page.mouse.move(2,2);await fixed(ids[0]);
      // #160 P2-01: 通常の左ボタン余白パンは中ボタンとは別の経路。
      // DOMから実座標を選び、実マウス操作のみでパンと意図的なクリックを区別する。
      const blankPoint=()=>page.evaluate(()=>{
        const w=$('#canvasWrap'),r=w.getBoundingClientRect(),left=r.left+w.clientLeft,top=r.top+w.clientTop;
        for(let y=top+80;y<top+w.clientHeight-80;y+=13){
          for(let x=left+90;x<left+w.clientWidth-90;x+=13){
            const hit=document.elementFromPoint(x,y);
            if(w.contains(hit)&&canvasBackground(hit))return {x,y};
          }
        }
        return null;
      });
      let blank=await blankPoint();assert(blank,'#160 左パンの実余白座標');
      const leftStart=await scroll();
      await page.mouse.move(blank.x,blank.y);await page.mouse.down({button:'left'});
      await page.mouse.move(blank.x+(leftStart.x<leftStart.maxX/2?-60:60),blank.y+(leftStart.y<leftStart.maxY/2?-70:70),{steps:6});
      await page.mouse.up({button:'left'});
      assert.notEqual((await scroll()).y,leftStart.y,'#160 左パンによる縦移動');
      assert(await page.evaluate(()=>!panDrag&&suppressPanClick),'#160 左パン終了・クリック抑止');
      assert.equal(await fixed(ids[0]),ids[0]);
      await snap('160-left-pan');
      const oldZoom=await page.evaluate(()=>ui.zoom);
      blank=await blankPoint();assert(blank,'#160 ズーム用余白');
      await page.mouse.move(blank.x,blank.y);
      await page.keyboard.down('Control');
      try{await page.mouse.wheel(0,-100);await page.waitForFunction(z=>ui.zoom>z,oldZoom);}
      finally{await page.keyboard.up('Control');}
      await fixed(ids[0]);
      blank=await blankPoint();assert(blank,'#160 編集空白解除の実座標');
      await page.mouse.click(blank.x,blank.y);
      assert(await page.evaluate(()=>!ui.fixedConnection&&!ui.selected),'#160 編集空白クリック解除');
      assert.equal(await page.locator('#diagram .rel-dim').count(),0);
      p=await point(ids[0]);await page.mouse.click(p.x,p.y);await fixed(ids[0]);
      await page.keyboard.press('Control+f');
      assert(await page.evaluate(()=>!!ui.search&&!ui.fixedConnection),'#160 検索開始で固定解除');
      await page.keyboard.press('Escape');
      assert(await page.evaluate(()=>!ui.search&&!ui.fixedConnection));
      p=await point(ids[0]);await page.mouse.click(p.x,p.y);await fixed(ids[0]);
      assert.equal(await fingerprint(),before);
      p=await point(ids[1]);assert(p,'#160 実クリック位置2');await page.mouse.move(p.x,p.y);await fixed(ids[0]);
      await page.mouse.click(p.x,p.y);assert.equal(await fixed(ids[1]),ids[1]);await snap('160-fixed-edit');
      await page.keyboard.press('Escape');assert(await page.evaluate(()=>!ui.fixedConnection&&!ui.selected));
      await page.mouse.move(2,2);assert.equal(await page.locator('#diagram .rel-dim').count(),0);
      assert.equal(await fingerprint(),before);
      await click('#segPreview');
      p=await point(ids[0]);assert(p,'#160 プレビュー実クリック');await page.mouse.click(p.x,p.y);
      assert.equal(await fixed(ids[0]),null);await page.mouse.move(2,2);await fixed(ids[0]);await snap('160-fixed-preview');
      blank=await blankPoint();assert(blank,'#160 プレビュー空白解除の実座標');
      await page.mouse.click(blank.x,blank.y);
      assert(await page.evaluate(()=>!ui.fixedConnection&&!ui.selected),'#160 プレビュー空白クリック解除');
      assert.equal(await page.locator('#diagram .rel-dim').count(),0);
      p=await point(ids[0]);await page.mouse.click(p.x,p.y);await fixed(ids[0]);
      await click('#segEdit');assert(await page.evaluate(()=>!ui.fixedConnection));
      assert.equal(await fingerprint(),before);
      // 交差が極端に密な直線では16pxの既存当たり幅により、奥の線が覆われ得る。
      // #160は既存クリック判定を変更しない。元の密集図も残し、最初の線の到達性を診断として記録する。
      // 各線種で実際に選べる前面の線の固定と、独立に選べる2本での切替を別々に必須検証する。
      const dense160=await snapshot();
      report.highlight160Geometry=[];
      for(const style of ['elbow','straight']){
        await page.evaluate(({data,style})=>{setState(structuredClone(data));state.meta.settings.arrowStyle=style;renderAll();},{data:dense160,style});
        const denseBefore=await fingerprint();
        const first=await probePoint(ids[0]);
        const denseInfo={style,firstReachable:!!first.point,firstDiagnostic:first.point?null:first};
        report.highlight160Geometry.push(denseInfo);
        console.log('#160 密集図の到達性',JSON.stringify(denseInfo));
        if(first.point){
          await page.mouse.click(first.point.x,first.point.y);
          assert.equal(await fixed(ids[0]),ids[0]);
          await page.keyboard.press('Escape');
          assert(await page.evaluate(()=>!ui.fixedConnection&&!ui.selected));
        }
        // 描画順の最後の透明ヒットパスを使う。失敗時の任意の別線への差替えはしない。
        const front=await page.evaluate(()=>[...document.querySelectorAll('#diagram .linkhit')].at(-1)?.dataset.id);
        assert(ids.includes(front),'#160 密集図の最前面リンク');
        p=await point(front);await page.mouse.click(p.x,p.y);
        assert.equal(await fixed(front),front);await page.mouse.move(2,2);await fixed(front);
        await page.keyboard.press('Escape');assert(await page.evaluate(()=>!ui.fixedConnection&&!ui.selected));
        assert.equal(await fingerprint(),denseBefore);
        denseInfo.frontVerified=true;

        // 48行・16本・逆順交差・離れた端点は維持。端点間隔と既存設定の中央幅だけ広げる。
        await page.evaluate(({data,style})=>{
          const s=structuredClone(data),a=s.current[0].children[0].children[0].children,b=s.revised[0].children[0].children[0].children;
          s.links.forEach((l,i)=>{l.fromId=a[i*2].id;l.toId=b[47-i*2].id;});
          s.meta.settings.arrowStyle=style;s.meta.settings.centerGap=420;
          schema7Validate(s);setState(s);renderAll();
        },{data:dense160,style});
        const spacedBefore=await fingerprint();
        assert.equal(await page.evaluate(()=>diagramInteraction.links.length),16);
        p=await point(ids[0]);await page.mouse.click(p.x,p.y);
        assert.equal(await fixed(ids[0]),ids[0]);await page.mouse.move(2,2);await fixed(ids[0]);
        p=await point(ids[1]);await page.mouse.move(p.x,p.y);await fixed(ids[0]);
        await page.mouse.click(p.x,p.y);assert.equal(await fixed(ids[1]),ids[1]);
        await snap('160-fixed-'+style);
        await page.keyboard.press('Escape');assert(await page.evaluate(()=>!ui.fixedConnection&&!ui.selected));
        await page.mouse.move(2,2);assert.equal(await page.locator('#diagram .rel-dim').count(),0);
        assert.equal(await fingerprint(),spacedBefore);
        denseInfo.spacedSwitchVerified=true;
      }
      // 共通幹を持つ実図を独立した架空fixtureで確認（2本の分岐と無関係な1本）。
      const shared=await page.evaluate(data=>{
        const s=structuredClone(data),a=s.current[0].children[0].children[0].children,b=s.revised[0].children[0].children[0].children;
        s.links=s.links.slice(0,3);
        s.links[0].fromId=a[8].id;s.links[0].toId=b[12].id;
        s.links[1].fromId=a[8].id;s.links[1].toId=b[24].id;
        s.links[2].fromId=a[28].id;s.links[2].toId=b[30].id;
        s.meta.settings.arrowStyle='curve';s.meta.settings.centerGap=420;
        schema7Validate(s);setState(s);renderAll();
        return {ids:s.links.slice(0,2).map(l=>l.id).sort(),other:s.links[2].id,ends:[a[8].id,b[12].id,b[24].id],otherEnds:[a[28].id,b[30].id]};
      },dense160);
      const sharedBefore=await fingerprint();
      const trunkPoint=()=>page.evaluate(async ids=>{
        const w=$('#canvasWrap'),same=el=>el&&JSON.stringify(JSON.parse(el.dataset.relLinks).sort())===JSON.stringify(ids);
        const paths=[...document.querySelectorAll('#diagram .rel-shared .rel-trunk-hit')].filter(p=>same(p.closest('[data-rel-links]')));
        for(const path of paths){
          for(const f of [.5,.25,.75,.15,.85]){
            const pos=path.getPointAtLength(path.getTotalLength()*f),r=w.getBoundingClientRect(),q=pos.matrixTransform(path.getScreenCTM());
            w.scrollLeft+=q.x-(r.left+w.clientLeft+w.clientWidth/2);w.scrollTop+=q.y-(r.top+w.clientTop+w.clientHeight/2);
            await new Promise(requestAnimationFrame);
            const at=pos.matrixTransform(path.getScreenCTM()),hit=document.elementFromPoint(at.x,at.y);
            if(w.contains(hit)&&!hit.closest('[data-kind]')&&same(hit.closest('.rel-shared[data-rel-links]'))&&
              at.x>r.left+w.clientLeft+10&&at.x<r.left+w.clientLeft+w.clientWidth-10&&at.y>r.top+w.clientTop+10&&at.y<r.top+w.clientTop+w.clientHeight-10)return {x:at.x,y:at.y};
          }
        }
        return null;
      },shared.ids);
      const verifyShared=()=>page.evaluate(({ids,other,ends,otherEnds})=>{
        const groups=[...document.querySelectorAll('#diagram [data-rel-kind]')];
        const arrows=groups.filter(g=>g.dataset.relKind==='arrow'),rows=groups.filter(g=>g.dataset.relKind==='row');
        const matching=id=>arrows.filter(g=>JSON.parse(g.dataset.relLinks).includes(id));
        const rowIs=(id,dim)=>rows.some(g=>g.dataset.relId===id)&&rows.filter(g=>g.dataset.relId===id).every(g=>g.classList.contains('rel-dim')===dim);
        return !ui.selected&&!ui.multi.length&&JSON.stringify([...(ui.fixedConnection?.ids||[])].sort())===JSON.stringify(ids)&&
          ids.every(id=>matching(id).length&&matching(id).every(g=>!g.classList.contains('rel-dim')))&&
          matching(other).length>0&&matching(other).every(g=>g.classList.contains('rel-dim'))&&
          ends.every(id=>rowIs(id,false))&&otherEnds.every(id=>rowIs(id,true));
      },shared);
      p=await trunkPoint();assert(p,'#160 共通幹の実クリック座標');
      await page.mouse.click(p.x,p.y);assert(await verifyShared(),'#160 共通幹・全端点強調・無関係線淡色・選択なし');
      await page.mouse.move(2,2);assert(await verifyShared(),'#160 共通幹の図外移動');
      await page.evaluate(()=>renderDiagram());assert(await verifyShared(),'#160 共通幹の同一構成再描画');
      await snap('160-fixed-shared');
      await page.keyboard.press('Escape');
      assert(await page.evaluate(()=>!ui.fixedConnection&&!ui.selected));
      assert.equal(await page.locator('#diagram .rel-dim').count(),0);
      assert.equal(await fingerprint(),sharedBefore);
      // 対象消失時の再描画は実際の描画処理に架空fixture変更を与えて確認する。
      p=await trunkPoint();assert(p);await page.mouse.click(p.x,p.y);assert(await verifyShared());
      await page.evaluate(id=>{state.links=state.links.filter(l=>l.id!==id);schema7Validate(state);renderDiagram();},shared.ids[1]);
      assert(await page.evaluate(()=>!ui.fixedConnection&&!ui.selected),'#160 共通幹構成消失で解除');
      assert.equal(await page.locator('#diagram .rel-dim').count(),0);
      report.highlight160Supplement={leftPan:true,zoom:true,editBlank:true,previewBlank:true,search:true,sharedClick:true,sharedEnds:true,sharedNoSelection:true,sharedRedraw:true,sharedRemoval:true};
      pass('#160 P2-01 左余白パン・ズーム・空白解除・検索・共通幹と構成消失');
      report.highlight160={scroll:true,pan:true,hover:true,switch:true,escape:true,preview:true,styles:true,stateOutputUnchanged:true};
      pass('#160 遷移線の固定強調・縦横スクロール・パン・切替・Esc・プレビュー・3線種・保存出力分離');
    }

    // APP_VERSIONを変えた一時HTMLで4箇所の表示元を確認。配布HTMLは変更しない。
    const temp=await fs.mkdtemp(path.join(require('node:os').tmpdir(),'otm-version-'));
    try{
      const html=await fs.readFile(path.join(root,'org-transition-maker.html'),'utf8');
      const changed=html.replace("const APP_VERSION = '"+appVersion+"'","const APP_VERSION = '9.9.9'");assert.notEqual(changed,html);
      const testFile=path.join(temp,'version-test.html');await fs.writeFile(testFile,changed);
      await page.setViewportSize({width:1440,height:900});await page.goto(pathToFileURL(testFile).href);
      await page.evaluate(()=>{setUiSize('medium',false);if(!$('#newProjectDlg').open)openProjectDialog(false);});
      assert.equal(await page.locator('#projectVersion').innerText(),'Version 9.9.9');await click('#projectCancel');
      assert.equal(await page.locator('#toolbarVersion').innerText(),'v9.9.9');await click('[data-menu="mFile"]');assert.equal(await page.locator('#fileVersion').innerText(),'アプリのバージョン：9.9.9');await page.keyboard.press('Escape');
      await page.evaluate(()=>{ui.selected=null;ui.multi=[];setPanelOpen(true);renderPanel();});
      const info=page.locator('.app-about');await info.locator('..').evaluate(el=>{el.closest('details').open=true;});assert((await info.innerText()).includes('Version 9.9.9'));
      assert(!JSON.stringify(await snapshot()).includes('9.9.9'));assert(!(await page.evaluate(()=>buildSvg('export').svg)).includes('9.9.9'));
      assert(!(await page.evaluate(()=>JSON.stringify(transitionRows()))).includes('9.9.9'));
      pass('#77 APP_VERSIONだけ変更した一時HTMLで4表示更新・JSON/SVG/CSV非混入');
    }finally{await fs.rm(temp,{recursive:true,force:true});}
    report.csp.push(...await page.evaluate(()=>window.__ciCsp||[]));
    assert.deepEqual(report.errors, [], 'ブラウザエラー');
    assert.deepEqual(report.network, [], '外部通信の試行');
    assert.deepEqual(report.csp, [], 'CSP違反');
    pass('外部通信・CSP違反・例外なし');
  } catch (err) {
    report.failure = String(err.stack || err);
    if (page) await page.screenshot({ path: path.join(out, 'failure.png') }).catch(() => {});
    throw err;
  } finally {
    if (page) report.csp = [...new Set([...report.csp,...await page.evaluate(() => window.__ciCsp || []).catch(() => ['CSP記録取得失敗'])])];
    await browser.close();
    await fs.writeFile(path.join(out, 'browser-result.json'), JSON.stringify(report, null, 2));
    console.log(JSON.stringify(report));
  }
}
main().catch(err => { console.error(err); process.exitCode = 1; });
