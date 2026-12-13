// #6・#8 重点関数テスト（DOM・文字幅・イベントを模擬。実ブラウザ確認とは別）
const fs=require('node:fs');
const path=require('node:path');
const read=p=>fs.readFileSync(path.join(__dirname,'..',p),'utf8');
function scenarios(){
  function fixtureDepartment(side){const d=mkNode(2,"架空部",side==="revised"?"new":"normal"),c=mkNode(3,"架空課"),t=mkNode(4,"架空係");c.children=[t];d.children=[c];return d;}

  // 架空の2業務を必要とする既存テスト専用のフィクスチャ。白紙の仕様とは分離する。
  const populatedFixture=()=>{
    const s=defaultState(),d=mkNode(2,'A部'),sec=mkNode(3,'○○課'),tm=mkNode(4,'○○係');
    tm.children=[mkTask('業務1'),mkTask('業務2')];sec.children=[tm];d.children=[sec];s.current=[d];return s;
  };
  let renders=0;const originalPanel=renderPanel;
  renderDiagram=()=>{renders++;};renderToolbar=()=>{};renderPanel=()=>{};toast=()=>{};
  requestChoice=(spec,done)=>done(confirm(spec.title+'\n'+spec.summary)?spec.choices[0].id:spec.safe);
  const report=[],assert=(cond,msg)=>{if(!cond)throw Error(msg);report.push(msg);};
  const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
  const eqSet=(a,b)=>same([...a||[]].sort(),[...b].sort());
  const cleanSvg=s=>!/(data-rel-|data-add-|data-kind=|data-id=|linkhit|context-add|rel-shared|rel-dim|add-visible)/.test(s);
  const groups=s=>[...s.matchAll(/<g class="context-add([^"]*)" data-add-owner="([^"]+)" data-add-forced="([^"]+)" data-add-selected="([^"]+)">([\s\S]*?)<\/g>/g)].map(m=>({visible:m[1].includes('add-visible'),id:m[2],forced:m[3]==='1',selected:m[4]==='1',content:m[5]}));
  const rects=s=>[...s.matchAll(/<rect x="([^"]+)" y="([^"]+)" width="([^"]+)" height="([^"]+)"[^>]*data-kind="([^"]+)" data-id="([^"]+)"[^>]*>/g)].map(m=>({x:+m[1],y:+m[2],w:+m[3],h:+m[4],kind:m[5],id:m[6],tag:m[0]}));
  const paths=s=>[...s.replace(/<g class="diagram-legend">[\s\S]*?<\/g>/g,'').matchAll(/<path d="([^"]+)" fill="none" stroke="([^"]+)" stroke-width="([^"]+)"[^>]*\/>/g)].map(m=>m[0]);
  const compare=(e,p,o,label)=>{
    assert(same(e.anchors,p.anchors)&&same(e.anchors,o.anchors),'#8 箱・行・端点座標 '+label);
    assert(same(e.bandBounds,p.bandBounds)&&same(e.bandBounds,o.bandBounds),'#8 帯座標 '+label);
    assert(same(e.notePositions,p.notePositions)&&same(e.notePositions,o.notePositions),'#8 付箋座標 '+label);
    assert(e.W===p.W&&p.W===o.W&&e.centerGap===o.centerGap,'#8 横幅・折れ線幅 '+label);
    assert(same(paths(e.svg),paths(o.svg))&&same(paths(p.svg),paths(o.svg)),'#8 矢印の形・色・線種 '+label);
    assert(!groups(e.svg).some(b=>b.visible)&&groups(e.svg).length===Object.keys(e.anchors.box).length,'#8 初期状態の追加ボタン '+label);
    assert(!p.svg.includes('context-add')&&!p.svg.includes('addDept')&&p.svg.includes('data-rel-kind')&&cleanSvg(o.svg),'#6 #8 プレビューと出力の分離 '+label);
    const rr=rects(e.svg),I=buildIndex();
    for(const b of groups(e.svg)){
      const team=e.anchors.box[b.id],buttons=rects(b.content);
      const rows=rr.filter(v=>v.kind==='task'&&I.get(v.id)?.organization.id===b.id);
      assert(buttons.length>0&&buttons.every(v=>v.y>=Math.max(...rows.map(v=>v.y+v.h),team.top)&&v.y+v.h<=team.bottom+8&&v.x>=Math.min(team.edge,team.edge-team.dir*LY.colW[4])&&v.x+v.w<=Math.max(team.edge,team.edge-team.dir*LY.colW[4])),'#8 業務行・中央領域を覆わない '+b.id);
      const other=rr.filter(v=>v.kind==='taskbox'&&v.id!==b.id&&!v.tag.includes('hitpad'));
      assert(buttons.every(v=>other.every(a=>v.x+v.w<=a.x||a.x+a.w<=v.x||v.y+v.h<=a.y||a.y+a.h<=v.y)),'#8 隣の箱を覆わない '+b.id);
    }
  };
  for(const [name,data] of Object.entries(fixtures)){
    for(const style of ['curve','elbow','straight'])for(const level of [2,3,4])for(const show of [true,false]){
      setState(reloadFixture(data));Object.assign(state.meta.settings,{arrowStyle:style,alignLevel:level,includeNotes:true});state.meta.settings.visibleLayers[5]=show;
      const e=buildSvg('edit'),p=buildSvg('preview'),o=buildSvg('export');
      compare(e,p,o,name+' '+style+' '+level+' '+show);
      const index=buildConnectionIndex(buildIndex(),e.interactionLinks,e.anchors);
      assert(e.interactionLinks.every(l=>index.byLink.has(l.id)),'#6 表示端点の索引 '+name+' '+style+' '+level+' '+show);
    }
  }
  setState(reloadFixture(fixtures.detail));
  function focus(layout,id){const index=buildConnectionIndex(buildIndex(),layout.interactionLinks,layout.anchors);return connectionFocus(index,index.byTarget.get(id));}
  for(const style of ['curve','elbow','straight']){
    state.meta.settings.arrowStyle=style;
    state.links[0].color='#2E7D32';
    const e=buildSvg('edit'),p=buildSvg('preview');
    for(const layout of [e,p]){
      let f=focus(layout,'detail_store');
      assert(eqSet(f.links,['link_1'])&&eqSet(f.rows,['detail_store','detail_rstore','task_doc','task_rbdoc']),'#6 個別詳細・親行、連鎖なし '+style);
      assert(f.orgs.has('team_a')&&f.orgs.has('team_rb')&&f.orgs.has('dept_a')&&!f.rows.has('detail_send'),'#6 所属組織・他詳細 '+style);
      assert(eqSet(focus(layout,'detail_rstore').links,['link_1']),'#6 改正後詳細 '+style);
      assert(eqSet(focus(layout,'task_doc').links,['link_1','link_2']),'#6 親業務 '+style);
      assert(eqSet(focus(layout,'detail_rmerged').links,['link_5','link_6']),'#6 合流先 '+style);
      assert(eqSet(focus(layout,'detail_contact').links,['link_7','link_8']),'#6 分岐元 '+style);
      assert(eqSet(focus(layout,'team_a').links,state.links.map(v=>v.id)),'#6 係の業務・詳細 '+style);
      assert(!focus(layout,'task_plain').links.size&&!focus(layout,'detail_receive').links.size,'#6 継続・リンクなし '+style);
      assert(relationIsFocused(f,'arrow',null,['link_1'])&&!relationIsFocused(f,'arrow',null,['link_2'])&&relationIsFocused(f,'note','task_doc',[]),'#6 矢印・付箋の強調判定 '+style);
      const shared=[...layout.svg.matchAll(/<g class="rel-shared" data-rel-kind="arrow" data-rel-links="([^"]+)">/g)].map(m=>JSON.parse(m[1].replaceAll('&quot;','"')));
      assert(shared.some(a=>eqSet(a,['link_5','link_6']))&&shared.some(a=>eqSet(a,['link_7','link_8'])),'#6 共通幹・分岐点の関係 '+style);
      const i=buildConnectionIndex(buildIndex(),layout.interactionLinks,layout.anchors);
      f=connectionFocus(i,['link_5']);
      assert(relationIsFocused(f,'arrow',null,['link_5','link_6'])&&!relationIsFocused(f,'arrow',null,['link_6'])&&!f.rows.has('detail_catalog'),'#6 個別枝と共通幹 '+style);
      assert(eqSet(connectionFocus(i,['link_7','link_8']).rows,['detail_contact','task_split','detail_rcontact1','task_rsplit1','detail_rcontact2','task_rsplit2']),'#6 共通幹の両端 '+style);
      assert(layout.svg.includes('stroke="#2E7D32"'),'#6 手動色を維持 '+style);
    }
  }
  state.meta.settings.visibleLayers[5]=false;
  let layout=buildSvg('preview');
  assert(layout.interactionLinks.length===6&&layout.interactionLinks.find(l=>l.id==='link_1').members.length===1,'#6 集約した表示リンク');
  assert(eqSet(focus(layout,'task_doc').links,['link_1','link_2'])&&eqSet(focus(layout,'task_rbdoc').rows,['task_doc','task_rbdoc']),'#6 非表示時は親端点だけ');
  state.meta.settings.hidden=['dept_rb'];layout=buildSvg('preview');
  assert(!focus(layout,'task_doc').links.size&&!layout.interactionLinks.some(l=>l.toId==='task_rbdoc'),'#6 隠れた端点を復活させない');
  state.meta.settings.hidden=[];state.meta.settings.collapseUnchanged=true;state.meta.settings.omitUnchangedTasks=true;state.meta.settings.onlyChanged=true;
  layout=buildSvg('preview');
  assert(!layout.anchors.task.task_keep&&!focus(layout,'task_keep').links.size,'#6 折りたたみ・省略');
  setState(reloadFixture(fixtures.elbow));
  layout=buildSvg('edit');
  assert(eqSet(focus(layout,'elbow_cw').links,['elbow_team'])&&eqSet(focus(layout,'elbow_cwt').rows,['elbow_cwt','elbow_rwt']),'#6 包括リンクは両係の業務を維持');
  assert(eqSet(focus(layout,'elbow_r1').links,['elbow_link1']),'#6 密集した1対1の相手');
  const bracket=layout.svg.match(/<g class="rel-shared" data-rel-kind="arrow" data-rel-links="\[&quot;elbow_team&quot;\]">(<path[^>]+>)/);
  assert(!!bracket,'#6 係括弧の関係');
  // クラス・イベント委譲の模擬。ブラウザの当たり判定そのものは別途確認する。
  const node=(dataset={},ancestors={})=>{
    const classes=new Set();let changes=0;
    const o={dataset,classes,get changes(){return changes;},classList:{toggle(c,on){changes++;if(on)classes.add(c);else classes.delete(c);}},closest(sel){return ancestors[sel]||null;}};
    return o;
  };
  setState(reloadFixture(fixtures.sticky));ui.mode='edit';state.meta.settings.includeNotes=true;
  layout=buildSvg('edit');
  const row=node({relKind:'row',relId:'detail_store'}),other=node({relKind:'row',relId:'detail_send'}),arrow=node({relKind:'arrow',relLinks:'["link_1"]'}),note=node({relKind:'note',relId:'detail_receive'}),org=node({relKind:'org',relId:'team_rb'});
  const a=node({addOwner:'team_a',addForced:'0',addSelected:'0'}),b=node({addOwner:'team_rb',addForced:'0',addSelected:'1'});
  arrow.querySelectorAll=()=>[];
  const root={querySelectorAll(sel){return sel==='[data-rel-kind]'?[row,other,arrow,note,org]:[a,b];}};
  bindDiagramInteraction(root,layout);
  const hit=node({kind:'task',id:'detail_store'}),target=node({}, {'[data-kind]':hit});
  const over=t=>listeners['#diagramHost:pointerover']({target:t});
  const leave=()=>listeners['#diagramHost:pointerleave']({});
  const snapshot=JSON.stringify(state),history=JSON.stringify([undoStack,redoStack,lastSnap]),beforeRender=renders,output=buildSvg('export').svg;
  over(target);
  assert(!row.classes.has('rel-dim')&&other.classes.has('rel-dim')&&!arrow.classes.has('rel-dim')&&note.classes.has('rel-dim')&&!org.classes.has('rel-dim'),'#6 DOMクラスの付け外し');
  assert(a.classes.has('add-visible')&&b.classes.has('add-visible'),'#8 ホバーと別の選択箱の追加ボタン');
  const changes=other.changes;over(node({}, {'[data-kind]':hit}));
  assert(other.changes===changes,'#6 同じ行内の移動でクラス再更新なし');
  over(node({}, {'[data-kind]':node({kind:'addTask',id:'team_a'}),'[data-add-owner]':a}));
  assert(a.classes.has('add-visible')&&b.classes.has('add-visible'),'#8 ボタンへ移動しても表示維持');
  over(node({}, {'[data-rel-links]':arrow}));
  assert(!a.classes.has('add-visible')&&b.classes.has('add-visible')&&other.classes.has('rel-dim'),'#6 #8 矢印操作とボタンの独立');
  over(node());
  assert(!other.classes.has('rel-dim')&&!a.classes.has('add-visible')&&b.classes.has('add-visible'),'#6 #8 空白で解除・選択は維持');
  over(target);leave();
  assert(!other.classes.has('rel-dim')&&!a.classes.has('add-visible'),'#6 #8 図外で解除');
  over(target);ui.linkMode=true;over(target);
  assert(!other.classes.has('rel-dim')&&!a.classes.has('add-visible')&&!b.classes.has('add-visible'),'#6 #8 リンク作成を優先');
  ui.linkMode=false;over(target);
  assert(JSON.stringify(state)===snapshot&&JSON.stringify([undoStack,redoStack,lastSnap])===history&&renders===beforeRender&&buildSvg('export').svg===output,'#6 #8 保存・履歴・再描画・出力に影響なし');
  // #160 明示選択の固定状態はホバー・パンと独立し、表示グループの同一性を検証する。
  const fixedTarget=node({}, {'[data-rel-links]':arrow});
  ui.selected={kind:'link',id:'link_1'};
  assert(pinConnection(arrow),'#160 表示リンクの固定');
  over(node());leave();
  assert(other.classes.has('rel-dim')&&!row.classes.has('rel-dim'),'#160 空白・図外への移動で固定維持');
  panDrag={active:true};updateDiagramInteraction(null);panDrag=null;
  assert(other.classes.has('rel-dim'),'#160 パン中も固定維持');
  const beforePinRenders=renders;
  bindDiagramInteraction(root,layout);
  assert(other.classes.has('rel-dim')&&ui.fixedConnection&&renders===beforePinRenders,'#160 同じ表示グループの再描画で保持');
  assert(JSON.stringify(state)===snapshot&&JSON.stringify([undoStack,redoStack,lastSnap])===history&&buildSvg('export').svg===output,'#160 保存・履歴・出力非混入');
  clearFixedConnection();
  assert(!other.classes.has('rel-dim')&&!ui.fixedConnection,'#160 明示解除');
  over(fixedTarget);assert(other.classes.has('rel-dim'),'#160 解除後のホバー');
  assert(pinConnection(arrow),'#160 再固定');
  validateFixedConnection(layout.interactionLinks.map(l=>l.id==='link_1'?{...l,members:[...l.members,'changed']}:l));
  assert(!ui.fixedConnection,'#160 集約の元リンク構成変更で解除');
  assert(pinConnection(arrow),'#160 再固定2');ui.selected=null;validateFixedConnection(layout.interactionLinks);
  assert(!ui.fixedConnection,'#160 編集選択変更で解除');
  assert(pinConnection(arrow),'#160 再固定3');ui.mode='preview';validateFixedConnection(layout.interactionLinks);
  assert(!ui.fixedConnection,'#160 モード変更で解除');ui.mode='edit';
  const real=layout.interactionLinks.find(l=>l.id==='link_1');
  assert(fixedConnectionGroups([real],['link_1','missing'])===null&&fixedConnectionGroups([{...real,placement:true}],['link_1'])===null,'#160 消失・描画専用リンクを拒否');
  assert(pinConnection(arrow),'#160 再固定4');setState(reloadFixture(fixtures.sticky));assert(!ui.fixedConnection,'#160 データ切替で解除');
  bindDiagramInteraction({querySelectorAll(){return [];}},buildSvg('preview'));
  assert(diagramInteraction.key===null&&diagramInteraction.buttons.length===0,'#6 #8 再描画で索引初期化・プレビュー操作のみ');
  // PR #30レビュー回帰：透明な当たり判定が重なる線でも、表示線に近い関係を強調する。
  const shape=(d,id)=>arrowHoverShape('path',hoverPathPoints(d),[id]);
  const crossing=[shape('M0,0 L100,40','link_1'),shape('M0,40 L100,0','link_2')];
  assert(eqSet(nearestArrowLinks(crossing,42,16.8,['link_2']),['link_1']),'#6 交差手前・約6px離れた後描画の線より直下の線を優先');
  assert(eqSet(nearestArrowLinks(crossing,42,23.2,['link_2']),['link_2']),'#6 交差手前のもう一方の線');
  assert(eqSet(nearestArrowLinks(crossing,50,20,['link_1']),['link_2']),'#6 交点は描画順');
  assert(eqSet(nearestArrowLinks(crossing,42,18,['link_2']),['link_1']),'#6 線から外れても最近接を優先');
  const curves=[shape('M0,0 C50,0 50,40 100,40','link_1'),shape('M0,40 C50,40 50,0 100,0','link_2')];
  assert(eqSet(nearestArrowLinks(curves,45,16,['link_2']),['link_1']),'#6 曲線の交差付近');
  assert(eqSet(nearestArrowLinks(curves,55,16,['link_1']),['link_2']),'#6 曲線の交差後');
  assert(eqSet(nearestArrowLinks(curves,50,20,['link_1']),['link_2']),'#6 曲線の交点');
  const elbows=[shape('M0,0 L40,0 L40,80 L100,80','link_1'),shape('M0,4 L44,4 L44,84 L100,84','link_2')];
  assert(eqSet(nearestArrowLinks(elbows,40,42,['link_2']),['link_1'])&&eqSet(nearestArrowLinks(elbows,44,42,['link_1']),['link_2']),'#6 密集折れ線4pxの縦区間');
  assert(eqSet(nearestArrowLinks(elbows,42,42,['link_1']),['link_2']),'#6 等距離は描画順');
  const shared=arrowHoverShape('path',[[0,0],[12,0]],['link_1','link_2']);
  const dot=arrowHoverShape('circle',[[12,0]],['link_1','link_2'],3);
  const head=arrowHoverShape('polygon',[[100,20],[90,15],[90,25]],['link_1','link_2']);
  assert(eqSet(nearestArrowLinks([shared,dot,head],5,0,['link_2']),['link_1','link_2']),'#6 共通幹の集合');
  assert(eqSet(nearestArrowLinks([shared,dot,head],12,1,['link_2']),['link_1','link_2']),'#6 分岐点の集合');
  assert(eqSet(nearestArrowLinks([shared,dot,head],94,20,['link_2']),['link_1','link_2']),'#6 矢じりの集合');
  assert(eqSet(nearestArrowLinks(crossing,0,100,['link_2']),['link_2']),'#6 遠い図形は候補外');
  assert(same(hoverPathPoints('M1e-7,-2.5 L10.25,3e+2'),[[1e-7,-2.5],[10.25,300]]),'#6 座標の小数・指数表記');
  const primitive=(localName,attrs)=>({localName,getAttribute:k=>attrs[k]});
  const gapShapes=collectArrowHoverShapes([
    {kind:'arrow',links:['link_1'],el:{querySelectorAll:()=>[primitive('path',{d:'M0,20 L100,20'})]}},
    {kind:'arrow',links:['link_2'],el:{querySelectorAll:()=>[primitive('path',{d:'M50,0 L50,18.2 M50,21.8 L50,40'})]}}
  ]);
  assert(eqSet(nearestArrowLinks(gapShapes,50,20,['link_2']),['link_1'])&&
    eqSet(nearestArrowLinks(gapShapes,50,26,['link_1']),['link_2']),'#47 非接続交点では表示線を強調し、切れ目の前後は従来どおり');
  arrow.querySelectorAll=sel=>{assert(sel.includes(':not(.linkhit)')&&sel.includes(':not(.rel-trunk-hit)'),'#6 透明パスを距離判定から除外');return [primitive('path',{d:'M0,0 L100,40'})];};
  const arrow2=node({relKind:'arrow',relLinks:'["link_2"]'});
  arrow2.querySelectorAll=()=>[primitive('path',{d:'M0,40 L100,0'})];
  for(const mode of ['edit','preview'])for(const zoom of [.2,1,2]){
    const svgRoot={querySelectorAll:sel=>sel==='[data-rel-kind]'?[row,other,arrow,arrow2]:[],getScreenCTM:()=>({inverse:()=>({a:1/zoom,b:0,c:0,d:1/zoom,e:-30/zoom,f:-50/zoom})})};
    bindDiagramInteraction(svgRoot,buildSvg(mode));
    const sameHit=node({}, {'[data-rel-links]':arrow2});
    const move=(x,y)=>listeners['#diagramHost:pointermove']({target:sameHit,clientX:x*zoom+30,clientY:y*zoom+50});
    const before=renders;
    listeners['#diagramHost:pointerover']({target:sameHit,clientX:42*zoom+30,clientY:16.8*zoom+50});
    assert(!arrow.classes.has('rel-dim')&&arrow2.classes.has('rel-dim'),'#6 座標変換・交差の強調 '+mode+' '+zoom);
    move(42,23.2);
    assert(arrow.classes.has('rel-dim')&&!arrow2.classes.has('rel-dim'),'#6 同じ透明パス内の移動で強調更新 '+mode+' '+zoom);
    move(42,16.8);
    assert(!arrow.classes.has('rel-dim')&&arrow2.classes.has('rel-dim')&&renders===before,'#6 移動で再描画なし '+mode+' '+zoom);
    leave();
    assert(!arrow.classes.has('rel-dim')&&!arrow2.classes.has('rel-dim'),'#6 交差から図外で解除 '+mode+' '+zoom);
  }
  // レビュー手順と同じ並び・逆順リンクを実際に描画し、枝のパスを利用して再現する。
  setState(populatedFixture());state.revised.push(fixtureDepartment('revised'));
  const left=state.current[0].children[0].children[0],right=state.revised[0].children[0].children[0];
  left.children[0].text='受付';left.children[1].text='発送';right.children=[mkTask('受付'),mkTask('発送')];
  state.links=[{id:'cross_a',fromId:left.children[0].id,toId:right.children[1].id,relation:'individual',color:''},{id:'cross_b',fromId:left.children[1].id,toId:right.children[0].id,relation:'individual',color:''}];
  state.meta.settings.arrowStyle='straight';
  for(const mode of ['edit','preview']){
    const svg=buildSvg(mode).svg;
    const hits=[...svg.matchAll(/<path class="linkhit" d="([^"]+)" fill="none" stroke="transparent" stroke-width="([^"]+)" data-kind="link" data-id="([^"]+)"\/>/g)];
    assert(hits.length===2&&hits.every(m=>m[2]==='16'),'#6 レビュー再現：既存クリック幅16px '+mode);
    const [a,b]=hits.map(m=>shape(m[1],m[3]));
    const [p,q]=a.points,dx=q[0]-p[0],dy=q[1]-p[1];
    const [u,w]=b.points,ex=w[0]-u[0],ey=w[1]-u[1],den=dx*ey-dy*ex;
    const t=((u[0]-p[0])*ey-(u[1]-p[1])*ex)/den;
    const ix=p[0]+t*dx,iy=p[1]+t*dy;
    const len=Math.hypot(dx,dy),sin=Math.abs(den)/(len*Math.hypot(ex,ey));
    const x=ix-dx/len*6/sin,y=iy-dy/len*6/sin;
    assert(Math.abs(arrowShapeDistance2(x,y,b)-36)<1e-6&&arrowShapeDistance2(x,y,a)<1e-6,'#6 レビュー再現：他方の中心線から6px '+mode);
    assert(eqSet(nearestArrowLinks([a,b],x,y,b.links),a.links),'#6 レビュー再現：手前の表示線を強調 '+mode);
    assert(eqSet(nearestArrowLinks([a,b],ix,iy,a.links),b.links),'#6 レビュー再現：交点は描画順 '+mode);
    assert(cleanSvg(buildSvg('export').svg),'#6 レビュー再現：出力に当たり判定なし '+mode);
  }
  // 追加ボタンの既存クリック処理とリンク作成候補。
  setState(populatedFixture());state.revised.push(fixtureDepartment('revised'),fixtureDepartment('revised'));
  const ct=state.current[0].children[0].children[0],rt=state.revised[0].children[0].children[0],rt2=state.revised[1].children[0].children[0];
  ui.mode='edit';ui.selected={kind:'node',id:ct.id};layout=buildSvg('edit');
  assert(groups(layout.svg).filter(b=>b.visible).map(b=>b.id).join()===ct.id,'#8 選択箱だけ初期表示');
  assert(same(layout.anchors,buildSvg('export').anchors),'#8 空の係も同じ座標');
  const click=(kind,id,opts={})=>listeners['#canvasWrap:click']({target:node({}, {'[data-kind]':node({kind,id})}),...opts});
  const len=ct.children.length;click('addTask',ct.id);
  assert(ct.children.length===len+1&&ct.children.at(-1).status==='normal'&&ui.selected.id===ct.id,'#8 現行の追加');
  click('addNew',rt.id);
  assert(rt.children.length===1&&rt.children[0].status==='new','#8 改正後の新設');
  click('addFrom',rt.id);
  assert(ui.linkMode&&ui.pendingTarget.id===rt.id,'#8 現行から移すを開始');
  click('task',ct.children[0].id);
  assert(!ui.linkMode&&state.links.some(l=>l.fromId===ct.children[0].id),'#8 現行から移す操作を完了');
  startLink({type:'task',id:ct.children[1].id});layout=buildSvg('edit');
  assert(eqSet(groups(layout.svg).filter(b=>b.forced&&b.visible).map(b=>b.id),[rt.id,rt2.id])&&layout.svg.includes('↓ この係へ移す'),'#8 移管先すべて表示');
  assert(same(layout.anchors,buildSvg('export').anchors),'#8 リンク作成中も座標不変');
  click('moveHere',rt2.id);
  assert(state.links.some(l=>l.fromId===ct.children[1].id)&&buildIndex().get(rt2.id).node.children.length===1,'#8 移すボタンのクリック');
  exitLinkMode();click('task',ct.children[0].id);click('task',ct.children[1].id,{ctrlKey:true});
  assert(ui.multi.length===2,'#6 #8 Ctrl複数選択を維持');
  let menu;openCtx=(x,y,title,items)=>{menu=items;};
  listeners['#canvasWrap:contextmenu']({target:node({}, {'[data-kind]':node({kind:'link',id:state.links[0].id})}),preventDefault(){}});
  assert(menu?.some(v=>v?.label==='リンクを解除'),'#6 #8 枝の右クリックを維持');
  startLink({type:'task',id:ct.children[0].id});undo();
  assert(!ui.linkMode&&!ui.linkSource,'#6 #8 Undoで一時状態解除');
  redo();startAddFrom(rt.id);setState(blankState());
  assert(!ui.linkMode&&!ui.pendingTarget&&!ui.selected,'#6 #8 新規・JSON読み込みで一時状態解除');
  for(const paper of ['A4','A3']){
    setState(reloadFixture(fixtures.sticky));state.meta.settings.includeNotes=true;state.meta.settings.printPaper=paper;
    const pages=makePrintPages();assert(pages?.length&&pages.every(p=>cleanSvg(p.svg)),'#6 #8 印刷SVGに一時属性なし '+paper);
  }
  // #12・#32：出力・保存・履歴の分離、通常選択と明示編集の違いを重点確認する。
  {
  setState(reloadFixture(fixtures.detail));ui.mode='edit';setPanelOpen(false);
  const before=JSON.stringify(state),history=undoStack.length,exported=buildSvg('export').svg;
  assert(exported.includes('fill="#404040"')&&exported.includes('stroke="#B3B3B3" stroke-width="1.2"')&&exported.includes('stroke="#8C8C8C" stroke-width="1"')&&exported.includes('stroke="#E04400"')&&exported.includes('stroke="#005AFF"')&&exported.includes('stroke-dasharray="6 4"')&&!exported.includes('#ED7D31'),'#12 新しい構造色と移管の線種');
  for(const size of ['small','large','medium']){
    setUiSize(size);assert(uiSize===size&&localStorage.getItem(UI_SIZE_KEY)===size,'#32 文字サイズ保存 '+size);
  }
  setUiSize('invalid',false);assert(uiSize==='medium','#32 無効な文字サイズは中');
  setPanelWidth(999);assert(panelWidth===640&&localStorage.getItem(PANEL_WIDTH_KEY)==='640','#32 パネル最大幅と保存');
  setPanelWidth(null,false);assert(panelWidth===340&&localStorage.getItem(PANEL_WIDTH_KEY)==='640','#32 標準幅と保存値の分離');
  const narrow=panelWidthBounds(800);assert(narrow.min===280&&narrow.max===520&&panelWidthBounds(400).max===368,'#32 画面幅で調整範囲を制限');
  const savedSet=localStorage.setItem;localStorage.setItem=()=>{throw Error('保存不可');};
  setUiSize('large');setPanelWidth(400);setPanelOpen(false);localStorage.setItem=savedSet;
  assert(uiSize==='large'&&panelWidth===400&&!ui.panelOpen,'#32 保存不可でも操作できる');
  assert(JSON.stringify(state)===before&&undoStack.length===history&&buildSvg('export').svg===exported,'#32 操作設定はJSON・履歴・出力を変更しない');
  click('task','detail_store');originalPanel();
  assert(ui.selected.id==='detail_store'&&!ui.panelOpen,'#32 通常選択で閉じたパネルを開かない');
  ctxForTask(buildIndex().get('detail_store')).find(it=>it?.label==='編集パネルで開く').fn();
  assert(ui.panelOpen&&ui.selected.id==='detail_store'&&localStorage.getItem('otm:panel')==='1','#32 明示的な編集でパネルを開き設定を保存する');
  }
  // #9: ズームの範囲とポインターの相対座標（実際のスクロールはブラウザで確認）。
  assert(clampZoom(.01)===.2&&clampZoom(3)===2&&clampZoom(.456)===.46,'#9 倍率20〜200%');
  assert(same(zoomAnchor({left:-200,top:100,width:800,height:600},{x:200,y:250}),{x:.5,y:.25}),'#9 スクロール済み図の相対座標');
  // PR #36 回帰: スペースを先に離す順序でも、左ドラッグの停止と誤クリック抑止を確認。
  {
    setState(reloadFixture(fixtures.detail));ui.mode='edit';
    const w=$('#canvasWrap'),event=(button,x,y)=>({button,pointerId:7,clientX:x,clientY:y,preventDefault(){}});
    const send=(name,e)=>listeners['#canvasWrap:'+name](e);
    const releaseSpace=()=>listeners['document:keyup']({code:'Space'});
    const saved=JSON.stringify(state);
    w.scrollLeft=400;w.scrollTop=500;spacePan=true;
    send('pointerdown',event(0,100,100));send('pointermove',event(0,160,160));
    assert(w.scrollLeft===340&&w.scrollTop===440&&w.hasPointerCapture(7),'#9 スペース左ドラッグで移動・捕捉');
    releaseSpace();send('pointermove',event(0,100,100));
    assert(w.scrollLeft===340&&w.scrollTop===440&&!panDrag&&!spacePan&&!w.hasPointerCapture(7)&&!w.classList.contains('panning'),'#9 スペース先行解放で移動と捕捉を終了');
    send('pointerup',event(0,100,100));click('task','detail_store');
    assert(!ui.selected&&JSON.stringify(state)===saved&&undoStack.length===0,'#9 ドラッグ後のクリックは選択・履歴に影響しない');
    send('pointerdown',event(0,100,100));click('task','detail_store');
    assert(ui.selected?.id==='detail_store','#9 次の通常クリックは有効');
    spacePan=true;send('pointerdown',event(1,100,100));releaseSpace();send('pointermove',event(1,140,130));
    assert(w.scrollLeft===300&&w.scrollTop===410&&panDrag?.button===1&&w.hasPointerCapture(7),'#9 中ボタン起点はスペース解放後も移動');
    send('pointerup',event(1,140,130));send('pointermove',event(1,100,100));
    assert(w.scrollLeft===300&&w.scrollTop===410&&!panDrag&&!w.hasPointerCapture(7),'#9 中ボタン解放で移動終了');
    suppressPanClick=false;
  }
  // #4: 保存順・移管の既存処理と履歴、およびドラッグの判定・解除を代表確認する。
  {
    const d=populatedFixture(),dept=d.current[0],section=dept.children[0],team=section.children[0];
    const extra=mkTask('業務3');team.children.push(extra);
    const dept2=fixtureDepartment('current'),section2=fixtureDepartment('current').children[0],team2=mkNode(4,'別係');
    d.current.push(dept2);dept.children.push(section2);section.children.push(team2);
    d.revised.push(fixtureDepartment('revised'));
    const dest=d.revised[0].children[0].children[0],dst=mkTask('統合先');dest.children.push(dst);
    const [a,b,c]=team.children.map(k=>k.id);
    const reset=()=>{setState(JSON.parse(JSON.stringify(d)));ui.mode='edit';};
    reset();
    let I=buildIndex(),source=dragSource(I,'task',a,[a,b]);
    assert(same(source.ids,[a,b])&&same(dragSource(I,'task',c,[a,b]).ids,[c])&&
      !dropPlan(I,source,'node',dept2.id)&&!dropPlan(I,source,'taskbox',team2.id)&&
      !dropPlan(I,source,'link',dst.id),'#4 選択済みだけ一括、無効な移行先・別係への並べ替えを拒否');
    const saved=JSON.stringify(state);
    applyDrop(dropPlan(I,source,'node',dest.id));
    assert(state.links.length===2&&state.links.every(l=>l.relation==='individual'&&buildIndex().get(l.toId).layer===5)&&undoStack.length===1,'#4 複数行の移管はUndo1回');
    undo();assert(JSON.stringify(state)===saved,'#4 一括移管Undoで完全復元');
    redo();assert(state.links.length===2,'#4 一括移管Redo');undo();
    I=buildIndex();applyDrop(dropPlan(I,dragSource(I,'task',a,[]),'task',dst.id));
    assert(state.links.length===1&&state.links[0].toId===dst.id&&undoStack.length===1,'#4 行への統合と履歴');
    undo();I=buildIndex();
    const originalConfirm=confirm;let confirmed=0;
    confirm=msg=>{if(msg.includes('係ごとの移管'))confirmed++;return true;};
    applyDrop(dropPlan(I,dragSource(I,'task',a,[a,b,c]),'taskbox',dest.id));
    confirm=originalConfirm;
    assert(confirmed===1&&state.links.length===1&&state.links[0].relation==='coverage'&&undoStack.length===1,'#4 係全体の移管確認と履歴');
    undo();assert(JSON.stringify(state)===saved,'#4 係全体のUndo');
    I=buildIndex();applyDrop(dropPlan(I,dragSource(I,'task',a,[a,b]),'task',c,true));
    assert(same(buildIndex().get(a).list.map(k=>k.id),[c,a,b])&&undoStack.length===1,'#4 同じ一覧の複数行の保存順を維持して挿入');
    undo();I=buildIndex();applyDrop(dropPlan(I,dragSource(I,'task',a,[]),'task',b,false));
    assert(JSON.stringify(state)===saved&&!undoStack.length,'#4 変化のないドロップで履歴を作らない');
    for(const [src,target] of [[dept.id,dept2.id],[section.id,section2.id],[team.id,team2.id]]){
      I=buildIndex();applyDrop(dropPlan(I,dragSource(I,'node',src,[]),'node',target,true));
      assert(buildIndex().get(src).list.at(-1).id===src&&undoStack.length===1,'#4 同じ親の組織を並べ替え '+src);
      undo();assert(JSON.stringify(state)===saved,'#4 組織の並べ替えUndo '+src);
    }
    I=buildIndex();assert(!dropPlan(I,dragSource(I,'node',team.id,[]),'node',dept2.children[0].children[0].id),'#4 所属をまたぐ組織並べ替えを拒否');
    setState(reloadFixture(fixtures.sticky));I=buildIndex();
    const detailBefore=JSON.stringify(state),linksBefore=JSON.stringify(state.links),notesBefore=JSON.stringify(state.notes);
    applyDrop(dropPlan(I,dragSource(I,'task','detail_store',[]),'task','detail_receive',false));
    assert(undoStack.length===1&&JSON.stringify(state.links)===linksBefore&&JSON.stringify(state.notes)===notesBefore,'#4 詳細の並べ替えでリンク・付箋を維持');
    undo();assert(JSON.stringify(state)===detailBefore,'#4 詳細の並べ替えUndo');
    reset();
    const w=$('#canvasWrap'),send=(name,e)=>listeners['#canvasWrap:'+name](e);
    const originalQuery=document.querySelector,originalAll=w.querySelectorAll,originalOne=w.querySelector;
    const originalPoint=document.elementFromPoint,originalContains=w.contains;
    const hit=(kind,id)=>{const classes=new Set();return {
      dataset:{kind,id},classList:{add(...v){v.forEach(k=>classes.add(k));},remove(...v){v.forEach(k=>classes.delete(k));},
      contains:k=>classes.has(k),toggle(k,on){if(on)classes.add(k);else classes.delete(k);}},
      closest(sel){return sel.includes('[data-kind]')?this:null;},getBoundingClientRect(){return {top:100,height:40};}
    };};
    const row=hit('task',a),target=hit('node',dest.id),invalid=hit('node',dept2.id),note=hit('note','note_example'),background={closest(){return null;}};
    const hits=[row,target,invalid,note];let pointed=target;
    document.elementFromPoint=()=>pointed;
    w.contains=el=>hits.includes(el);
    w.querySelectorAll=sel=>sel.includes('rect[data-kind]')?hits:hits.filter(el=>el.classList.contains('drop-ready')||el.classList.contains('drop-target'));
    w.querySelector=()=>null;
    document.querySelector=sel=>sel==='#diagram'?{querySelector(){return null;}}:originalQuery(sel);
    const event=(x,y,el,extra={})=>({button:0,pointerId:8,clientX:x,clientY:y,target:el,preventDefault(){},...extra});
    const before=JSON.stringify(state),exported=buildSvg('export').svg;
    send('pointerdown',event(10,10,row));send('pointermove',event(13,13,row));send('pointerup',event(13,13,row));
    click('task',a);
    assert(ui.selected?.id===a&&!objectDrag&&!undoStack.length,'#4 閾値未満は通常クリック');
    ui.zoom=.5;
    send('pointerdown',event(10,10,row));send('pointermove',event(16,10,w));
    assert(objectDrag?.active&&w.hasPointerCapture(8)&&target.classList.contains('drop-target')&&!invalid.classList.contains('drop-ready')&&JSON.stringify(state)===before&&buildSvg('export').svg===exported,'#4 捕捉中の実座標ヒットと候補強調、保存・出力は不変');
    send('pointerup',event(16,10,w));click('task',b);
    assert(state.links.length===1&&state.links[0].fromId===a&&undoStack.length===1&&!objectDrag&&!w.hasPointerCapture(8)&&!target.classList.contains('drop-ready')&&ui.selected?.id!==b,'#4 捕捉中のドロップ、強調解除、誤クリック抑止');
    undo();assert(JSON.stringify(state)===before,'#4 ポインター移管のUndo');
    for(const cancel of ['Escape','pointercancel','lostpointercapture','blur','outside']){
      send('pointerdown',event(10,10,row));send('pointermove',event(16,10,w));
      if(cancel==='Escape')listeners['document:keydown']({key:'Escape',preventDefault(){}});
      else if(cancel==='blur')listeners['window:blur']();
      else if(cancel==='outside'){pointed=null;send('pointerup',event(20,20,w));pointed=target;}
      else send(cancel,event(16,10,w));
      assert(!objectDrag&&!w.hasPointerCapture(8)&&!target.classList.contains('drop-ready')&&JSON.stringify(state)===before&&!undoStack.length,'#4 中止・無効ドロップ '+cancel);
    }
    for(const mode of ['edit','preview']){
      ui.mode=mode;w.scrollLeft=100;w.scrollTop=100;
      send('pointerdown',event(10,10,background));send('pointermove',event(12,12,background));send('pointerup',event(12,12,background));
      assert(w.scrollLeft===100&&w.scrollTop===100&&!panDrag,'#4 余白クリックはパンしない '+mode);
      send('pointerdown',event(10,10,background));send('pointermove',event(30,40,w));send('pointerup',event(30,40,w));
      assert(w.scrollLeft===80&&w.scrollTop===70&&!panDrag&&!w.hasPointerCapture(8)&&JSON.stringify(state)===before&&!undoStack.length,'#4 余白パンと保存・履歴の分離 '+mode);
      send('pointerdown',event(10,10,note));assert(!panDrag&&!objectDrag,'#4 付箋を余白扱いしない '+mode);
    }
    send('pointerdown',event(10,10,row));assert(!objectDrag&&!panDrag,'#4 プレビューの業務行は移管しない');
    ui.mode='edit';
    for(const mode of ['link','search','modifier','inline']){
      ui.linkMode=mode==='link';ui.search=mode==='search'?{ids:[]}:null;inlineName=mode==='inline'?{id:a}:null;
      send('pointerdown',event(10,10,row,{ctrlKey:mode==='modifier'}));
      assert(!objectDrag&&!panDrag,'#4 既存操作を優先 '+mode);
      ui.linkMode=false;ui.search=null;inlineName=null;
    }
    ui.zoom=1;suppressPanClick=false;suppressDragDoubleClick=false;
    document.querySelector=originalQuery;document.elementFromPoint=originalPoint;w.contains=originalContains;
    w.querySelectorAll=originalAll;w.querySelector=originalOne;
  }
  // #5: 名前のみの変更と単一履歴。UI操作・IMEは実ブラウザで確認。
  setState(reloadFixture(fixtures.detail));ui.mode='edit';
  const nameBefore=JSON.stringify(state),linkBefore=JSON.stringify(state.links);
  assert(applyRename('detail_store','改名した詳細')&&undoStack.length===1,'#5 詳細名を1回の履歴で確定');
  assert(buildIndex().get('detail_store').node.text==='改名した詳細'&&JSON.stringify(state.links)===linkBefore,'#5 名称以外のリンクを維持');
  assert(!renameValue('detail_store','改名した詳細')&&undoStack.length===1,'#5 同じ名前は履歴を増やさない');
  undo();assert(JSON.stringify(state)===nameBefore,'#5 Undo1回で完全復元');
  redo();assert(buildIndex().get('detail_store').node.text==='改名した詳細'&&JSON.stringify(state.links)===linkBefore,'#5 Redoで復元');
  assert(renameValue('team_a','改名した係')&&buildIndex().get('team_a').node.name==='改名した係','#5 組織の名称も編集');
  // #72: 一意の明示対応のみ。名前だけ、異名、分割・統合は同期しない。
  setState(reloadFixture(fixtures.detail));
  assert(renamePartner('detail_store')?.node.id==='detail_rstore'&&renamePartner('detail_rstore')?.node.id==='detail_store','#72 明示詳細の双方向対応');
  const pairBefore=JSON.stringify(state);
  assert(applyRename('detail_store','両方変更','detail_rstore')&&undoStack.length===1&&buildIndex().get('detail_rstore').node.text==='両方変更','#72 双方変更は単一履歴');
  undo();assert(JSON.stringify(state)===pairBefore,'#72 双方Undo');redo();assert(buildIndex().get('detail_store').node.text==='両方変更','#72 双方Redo');
  undo();applyRename('detail_store','異名');
  assert(!renamePartner('detail_store')&&!renamePartner('detail_rstore'),'#72 異名は非同期');
  setState(reloadFixture(fixtures.detail));
  assert(!renamePartner('detail_contact')&&!renamePartner('detail_rmerged'),'#72 分割・統合は非同期');
  state.links=state.links.filter(l=>l.fromId!=='detail_store');
  for(const x of buildIndex().values())if(isRow(x)&&x.node.originId==='detail_store')delete x.node.originId;
  assert(!renamePartner('detail_store'),'#72 同名だけでは非同期');
  // #7: 検索の正規化・対象範囲と表示時だけの投影。
  setState(reloadFixture(fixtures.detail));
  const I7=buildIndex();
  assert(searchName('ＡＢＣ（１２３）')===searchName('abc123')&&normText('ＡＢＣ')!==normText('abc'),'#7 全半角正規化は検索専用');
  for(const kind of ['node','task','detail']){
    const [id,x]=[...I7].find(([,v])=>v.kind===kind);
    assert(findDiagramNames((x.kind==='node'?x.node.name:x.node.text).slice(0,2)).includes(id),'#7 '+kind+'の部分一致');
  }
  assert(findDiagramNames('　').length===0&&findDiagramNames('存在しない架空の検索語').length===0,'#7 空・該当なし');
  Object.assign(state.meta.settings,{visibleLayers:[true,true,true,true,true,false],hidden:['dept_a'],onlyChanged:true,collapseUnchanged:true,omitUnchangedTasks:true,includeNotes:true});
  const saved7=JSON.stringify(state),history7=undoStack.length,export7=buildSvg('export').svg;
  const search7={id:'detail_store',hits:new Set(['detail_store','detail_rstore'])};
  const found7=buildSvg('edit',{search:search7}),preview7=buildSvg('preview',{search:search7});
  assert(!buildSvg('edit').anchors.task.detail_store&&found7.anchors.task.detail_store&&preview7.anchors.task.detail_store,'#7 非表示部・詳細を一時表示');
  assert(!found7.anchors.task.detail_rstore&&found7.svg.includes('class="search-hit"'),'#7 目的以外の詳細非表示を維持し強調');
  assert(JSON.stringify(state)===saved7&&undoStack.length===history7&&buildSvg('export',{search:search7}).svg===export7,'#7 保存・履歴・出力から分離');
  assert(!buildSvg('edit').svg.includes('search-hit'),'#7 検索終了時に元の描画に戻る');
  const stable=[...I7].find(([,x])=>x.side==='current'&&x.kind==='task'&&x.scope.id!=='dept_a');
  if(stable){
    const [id]=stable;const layout7=buildSvg('preview',{search:{id,hits:new Set([id])}});
    assert(!!layout7.anchors.task[id],'#7 変更なしの折りたたみ・省略を一時解除');
  }
  // #14: 比率、部別範囲、ZIP構造の重点確認。
  {
    setState(reloadFixture(fixtures.sticky));state.meta.settings.includeNotes=true;
    const normal=buildSvg('export'),slide=padSlide(normal),frame=padSlide(buildSvg('edit'),true);
    const vb=x=>x.svg.match(/viewBox="([^"]+)"/)[1].split(' ').map(Number);
    const [x,y,w,h]=vb(normal),[sx,sy,sw,sh]=vb(slide);
    assert(sw*9===sh*16&&sx<=x&&sy<=y&&sx+sw>=x+w&&sy+sh>=y+h,'#14 付箋込み全体を切らず16:9へ');
    assert(slide.svg.includes(normal.svg.slice(normal.svg.indexOf('>')+1,-6))&&!slide.svg.includes('slide-frame')&&frame.svg.includes('slide-frame'),'#14 元座標維持、枠は画面のみ');
    for(const [W,H] of [[1900,400],[400,1900],[1920,1080]]){
      const p=padSlide({W,H,svg:'<svg width="'+W+'" height="'+H+'" viewBox="0 0 '+W+' '+H+'"></svg>'}),d=pngDimensions(p);
      assert(p.W*9===p.H*16&&d.width*9===d.height*16&&p.W>=W&&p.H>=H,'#14 縦長・横長のSVG/PNG比率 '+W+'×'+H);
    }
    const saved=JSON.stringify(state),hist=undoStack.length,csv=transitionRows(),print=makePrintPages()?.map(p=>p.svg);
    ui.slideFrame=true;ui.slideExport=true;
    assert(imageLayout().slide&&buildSvg('export').svg===normal.svg&&same(transitionRows(),csv)&&same(makePrintPages()?.map(p=>p.svg),print),'#14 16:9は画像のみ、印刷・CSV不変');
    assert(JSON.stringify(state)===saved&&undoStack.length===hist,'#14 一時設定は保存・履歴に入らない');
    ui.slideFrame=false;ui.slideExport=false;
    setState(reloadFixture(fixtures.detail));
    const old=mkNode(2,'廃止部','abolished'),added=mkNode(2,'新設部','new');
    state.current.push(old);state.revised.push(added);
    const I=buildIndex(),section=I.get('dept_rb').node.children[0];
    section.originId=I.get('dept_d').node.children[0].id;section.status='normal';
    Object.assign(state.meta.settings,{hidden:['dept_a','dept_rb'],onlyChanged:false,includeNotes:false,showCounts:true});state.meta.settings.visibleLayers[5]=false;
    const all=departmentExportPlan('current','all'),visible=departmentExportPlan('current','visible'),a=all.find(p=>p.focusId==='dept_a');
    assert(eqSet(a.current,['dept_a'])&&eqSet(a.revised,['dept_ra','dept_rb']),'#14 非表示相手部を含め連鎖先を除外');
    assert(!visible.some(p=>p.focusId==='dept_a'||p.supplement)&&visible.find(p=>p.focusId==='dept_d').revised.includes('dept_rb'),'#14 表示中基準部・非表示相手部');
    assert(all.some(p=>p.focusId===added.id&&p.supplement)&&all.some(p=>p.focusId===old.id&&!p.revised.length)&&departmentExportPlan('revised','all').some(p=>p.focusId===old.id&&p.supplement),'#14 両基準側で対応なしの部も全出力');
    const snapshot=JSON.stringify(state),history=undoStack.length,globalRows=transitionRows(),globalSvg=buildSvg('export').svg;
    ui.search={query:'保存',ids:['detail_store'],index:0};
    const scoped=imageLayout({deptScope:a},true);
    assert(scoped.anchors.task.task_doc&&!scoped.anchors.task.detail_store&&!scoped.svg.includes('search-hit')&&scoped.svg.includes('基準組織・確定済み'),'#14 部別出力は詳細非表示維持、基準部件数');
    assert(transitionRows(a.focusId).length<globalRows.length&&same(transitionRows(),globalRows)&&buildSvg('export').svg===globalSvg&&JSON.stringify(state)===snapshot&&undoStack.length===history,'#14 部別出力は保存・全体CSV・通常出力不変');
    ui.search=null;
    const names=departmentFileNames([{side:'current',name:'総務/部'},{side:'current',name:'総務:部'},{side:'revised',name:'総務/部'}],'20261203');
    assert(new Set(names).size===3&&names.every(n=>n.includes('総務_部')&&n.endsWith('_20261203.png')),'#14 日本語名・日付・重複回避');
    const bytes=Uint8Array.from([49,50,51,52,53,54,55,56,57]),crc=crc32(bytes);
    assert(crc===0xcbf43926,'#14 CRC32既知ベクトル');
    const parts=makeStoredZip([{name:'部.png',bytes},{name:'二.png',bytes}],new Date(2026,11,3));
    const l=new DataView(parts[0].buffer),d=new DataView(parts[6].buffer),e=new DataView(parts.at(-1).buffer);
    const offset2=parts[0].length+parts[1].length+parts[2].length,centralOffset=parts.slice(0,6).reduce((n,p)=>n+p.length,0);
    assert(l.getUint32(0,true)===0x04034b50&&l.getUint16(6,true)===0x800&&l.getUint16(8,true)===0&&l.getUint32(14,true)===crc&&l.getUint32(18,true)===bytes.length&&same([...parts[1]],[233,131,168,46,112,110,103]),'#14 STOREローカルヘッダ・UTF-8・CRC');
    assert(d.getUint32(0,true)===0x02014b50&&d.getUint16(8,true)===0x800&&d.getUint32(16,true)===crc&&new DataView(parts[8].buffer).getUint32(42,true)===offset2&&e.getUint32(0,true)===0x06054b50&&e.getUint16(10,true)===2&&e.getUint32(16,true)===centralOffset&&e.getUint32(12,true)===parts.slice(6,-1).reduce((n,p)=>n+p.length,0),'#14 中央ディレクトリ・EOCD・オフセット');
    let rejected=0;for(const fn of [()=>pngDimensions({W:1e7,H:1e7}),()=>makeStoredZip(Array(201).fill({name:'部.png',bytes}))])try{fn();}catch{rejected++;}
    assert(rejected===2,'#14 過大な出力を拒否');
  }
  // #41：部をまたぐ連結成分の中に、対応なしの新設課・係を挿入する。
  {
    const layoutRows=lv=>makeBands(lv,buildIndex(),{current:state.current,revised:state.revised}).flatMap(b=>bandRows(b));
    const ids=(lv,side)=>layoutRows(lv).flatMap(r=>r[side]?[r[side].n.id]:[]);
    const pairs=lv=>layoutRows(lv).filter(r=>r.current&&r.revised).map(r=>[r.current.n.id,r.revised.n.id]);
    const adjacent=(lv,side,prev,next)=>{const order=ids(lv,side);return order.indexOf(prev)>=0&&order[order.indexOf(prev)+1]===next;};
    const data=sampleState(),soumu=data.revised[0],contract=soumu.children[1],plan=data.revised[1].children[0],team=soumu.children[0].children[0];
    const item=team.children.find(k=>k.text==='物品の調達');
    team.children.splice(team.children.indexOf(item),1);plan.children[0].children.push(item);
    setState(data);
    const before=pairs(3),links=JSON.stringify(state.links);
    addSibling(buildIndex().get(contract.id));
    const added=buildIndex().get(ui.selected.id).node;
    assert(adjacent(3,'revised',contract.id,added.id)&&adjacent(3,'revised',added.id,plan.id)&&same(pairs(3),before),'#41 部をまたぐ移管でも新設課は契約課の直後、既存対応行は不変');
    assert(!added.children.length,'#41 新設課は空組織から開始');addChild(added,4,'revised');
    assert(adjacent(4,'revised',contract.children[0].id,added.children[0].id),'#41 係揃えでも新設課の係は同じ部の直後');
    const snap=JSON.stringify(state),hist=undoStack.length;
    for(const mode of ['edit','preview','export']){
      const p=buildSvg(mode),y=id=>p.anchors.box[id].y;
      assert(y(contract.children[0].id)<y(added.children[0].id)&&y(added.children[0].id)<y(plan.children[0].id),'#41 配置を描画へ反映 '+mode);
    }
    const scope=departmentExportPlan('revised','all').find(v=>v.focusId===soumu.id);
    const scoped=buildSvg('export',{deptScope:scope});
    assert(scoped.anchors.box[added.children[0].id]&&scoped.anchors.box[contract.children[0].id].y<scoped.anchors.box[added.children[0].id].y,'#41 部別出力でも追加位置を保持');
    const pages=makePrintPages();
    assert(pages&&pages.some(p=>p.anchors.box[added.children[0].id])&&JSON.stringify(state)===snap&&undoStack.length===hist&&JSON.stringify(state.links)===links,'#41 印刷・描画で保存とリンク・履歴を変更しない');
    undo();undo();assert(!buildIndex().has(added.id),'#41 追加Undo');
    redo();redo();assert(adjacent(3,'revised',contract.id,added.id),'#41 追加Redo');
    for(const side of ['current','revised']){
      setState(sampleState());
      const sec=state[side][0].children[0],first=sec.children[0],last=sec.children.at(-1),before=pairs(4);
      addSibling(buildIndex().get(first.id));const newTeam=ui.selected.id;
      assert(adjacent(4,side,first.id,newTeam)&&same(pairs(4),before),'#41 係を下に追加 '+side);
      addChild(sec,4,side);const child=ui.selected.id;
      assert(adjacent(4,side,last.id,child)&&same(pairs(4),before),'#41 課から係を追加 '+side);
    }
    setState(sampleState());
    const currentContract=state.current[0].children[1].children[0];
    const currentPlanning=state.current[1].children[0].children[0];
    const priorPairs=pairs(4);
    addSibling(buildIndex().get(currentContract.id));
    const currentAdded=ui.selected.id;
    assert(adjacent(4,'current',currentContract.id,currentAdded)&&ids(4,'current').indexOf(currentAdded)<ids(4,'current').indexOf(currentPlanning.id)&&same(pairs(4),priorPairs),'#41 現行の契約係の下に追加しても企画部を越えない');
  }
  // #40：実際の再現SVGと、左右・密集の構造線の幾何を確認する。
  {
    setState(sampleState());state.meta.settings.alignLevel=4;
    const snapshot=JSON.stringify(state),p=buildSvg('export');
    const structure=svg=>[...svg.matchAll(/<path d="([^"]+)" fill="none" stroke="#B3B3B3" stroke-width="1.2"\/>/g)].map(m=>m[1]);
    const segments=paths=>paths.flatMap(d=>[...d.matchAll(/M(-?[\d.]+),(-?[\d.]+) V(-?[\d.]+)/g)].map(m=>m.slice(1).map(Number)));
    const separated=paths=>{const v=segments(paths);return v.every(([x,a,b],i)=>v.slice(i+1).every(([xx,c,d])=>x!==xx||b<c||d<a));};
    assert(structure(p.svg).some(d=>d.includes(' Q'))&&separated(structure(p.svg)),'#40 内蔵サンプルの構造線ジャンプ・縦幹分離');
    assert(same(structure(p.svg),structure(buildSvg('edit').svg))&&same(structure(p.svg),structure(buildSvg('preview').svg)),'#40 編集・プレビュー・出力の経路共通');
    for(const [pi,co] of [[0,24],[24,0]]){
      const groups=[{anchor:10,children:[10,90]},{anchor:40,children:[46]}];
      const plan=structurePaths(groups,pi,co,24,0),v=segments(plan.paths),jump=plan.paths.find(d=>d.includes(' Q'));
      const x=Number(jump.match(/Q([\d.]+),/)[1]),under=v.filter(t=>t[0]===x);
      assert(under.length===2&&under[0][1]===10&&under[1][2]===90&&under[0][2]<37&&under[1][1]>40&&separated(plan.paths),'#40 左右の橋は別幹の切れ目を越え、接続点と誤読しない '+pi);
    }
    const dense=Array.from({length:5},(_,i)=>({anchor:10+i*20,children:[190+i*20]}));
    const required=structurePaths(dense,0,24,24,0).required;
    const expanded=structurePaths(dense,0,24+required,24,required),xs=[...new Set(segments(expanded.paths).map(v=>v[0]))].sort((a,b)=>a-b);
    assert(required>0&&xs.length===5&&xs.every((x,i)=>x>0&&x<24+required&&(!i||x-xs[i-1]>=8))&&separated(expanded.paths),'#40 密集時は必要な列間幅を確保');
    const pages=makePrintPages();
    assert(pages&&pages.every(v=>v.W===pages[0].W&&separated(structure(v.svg)))&&pages.some(v=>structure(v.svg).some(d=>d.includes(' Q')))&&JSON.stringify(state)===snapshot,'#40 印刷の構造線・全ページ共通幅・保存不変');
  }
  // #16: 表示端点の逆転数と、確認前の不変性・同一親内の安全な適用を重点確認。
  {
    const edges=[{from:0,to:3},{from:0,to:2},{from:1,to:2},{from:2,to:1}];
    assert(countOrderCrossings(edges)===4&&countOrderCrossings([])===0&&countOrderCrossings([{from:1,to:2},{from:1,to:1},{from:2,to:2}])===0,'#16 逆転数・同じ高さ・共有端点を除外');
    const checkBrute=edges=>edges.reduce((n,a,i)=>n+edges.slice(i+1).filter(b=>(a.from-b.from)*(a.to-b.to)<0).length,0);
    const many=Array.from({length:60},(_,i)=>({from:i*7%13,to:i*11%17}));
    assert(countOrderCrossings(many)===checkBrute(many),'#16 逆転集計を直接計算と照合');
    const d=defaultState();
    const left=fixtureDepartment('current'),right=fixtureDepartment('revised');
    const lc=left.children[0],rc=right.children[0],lt=lc.children[0],rt=rc.children[0];
    right.status='normal';right.originId=left.id;rc.originId=lc.id;rt.originId=lt.id;
    const l2=mkNode(4,'架空の第二係'),r2=mkNode(4,'架空の第二係');r2.originId=l2.id;
    const a=mkTask('受付'),b=mkTask('発送'),c=mkTask('集計'),e=mkTask('保管');
    const ar=cloneTask(a,true),br=cloneTask(b,true),cr=cloneTask(c,true),er=cloneTask(e,true);
    const idle=mkTask('リンクなし','new');
    a.details=[mkDetail('受付1'),mkDetail('受付2')];ar.details=a.details.map(v=>Object.assign(mkDetail(v.text),{originId:v.id}));
    lt.children=[a,b];l2.children=[c,e];rt.children=[br,idle,ar];r2.children=[er,cr];
    lc.children.push(l2);rc.children=[r2,rt];
    d.current=[left];d.revised=[right];
    const link=(from,to)=>({id:newObjectId(),fromId:from.id,toId:to.id,relation:from.layer<=4?'coverage':'individual',color:''});
    d.links=[link(a.details[0],ar.details[0],'detail','detail'),link(a.details[1],ar.details[1],'detail','detail'),link(b,br),link(c,cr),link(e,er)];
    d.notes=[{id:'note_order',targetId:ar.id,text:'架空メモ',color:'yellow'}];
    d.meta.settings.alignLevel=3;
    setState(d);ui.mode='edit';ui.search=null;
    const live=state,before=JSON.stringify(state),history=JSON.stringify([undoStack,redoStack,lastSnap]),saved=localStorage.getItem(STORE_KEY),svg=buildSvg('export').svg;
    const initialLayout=buildSvg('edit'),beforeCount=countOrderCrossings(orderEdges(initialLayout));
    const plan=planOrderOptimization();
    assert(beforeCount>0&&plan.before===beforeCount&&plan.after===0&&plan.visible===5&&plan.orders.length===3,'#16 実配置で業務・係の逆順を改善');
    assert(state===live&&JSON.stringify(state)===before&&JSON.stringify([undoStack,redoStack,lastSnap])===history&&localStorage.getItem(STORE_KEY)===saved&&buildSvg('export').svg===svg,'#16 計画時に保存・履歴・出力・状態を変更しない');
    const oldConfirm=confirm;let message='';
    confirm=msg=>{message=msg;return false;};optimizeOrder();confirm=oldConfirm;
    assert(message.includes(plan.before+' → '+plan.after)&&state===live&&JSON.stringify(state)===before&&!undoStack.length,'#16 事前に交差数を表示・キャンセルは無変更');
    const current=JSON.stringify(state.current),links=JSON.stringify(state.links),notes=JSON.stringify(state.notes);
    const detailIds=ar.details.map(v=>v.id),beforeParent=Object.fromEntries([...buildIndex()].map(([id,x])=>[id,x.parent?.id||null]).sort(([a],[b])=>a.localeCompare(b)));
    assert(applyOrderOptimization(plan)&&undoStack.length===1&&countOrderCrossings(orderEdges(buildSvg('edit')))===plan.after,'#16 適用結果と予告数の一致・Undo1回');
    assert(JSON.stringify(state.current)===current&&JSON.stringify(state.links)===links&&JSON.stringify(state.notes)===notes&&same(ar.details.map(v=>v.id),detailIds)&&rt.children[1]===idle&&same(Object.fromEntries([...buildIndex()].map(([id,x])=>[id,x.parent?.id||null]).sort(([a],[b])=>a.localeCompare(b))),beforeParent),'#16 現行・所属・詳細順・リンクなしの位置・付箋を維持');
    const after=JSON.stringify(state);
    const second=planOrderOptimization();
    assert(second.before===0&&second.after===0&&!second.orders.length&&!applyOrderOptimization(second)&&undoStack.length===1,'#16 改善なしでは変更しない');
    assert(!applyOrderOptimization(plan)&&JSON.stringify(state)===after,'#16 古い計画は再適用しない');
    undo();assert(JSON.stringify(state)===before,'#16 Undo完全復元');
    redo();assert(JSON.stringify(state)===after,'#16 Redo完全復元');
    undo();
    state.meta.settings.alignLevel=4;state.meta.settings.visibleLayers[5]=false;commit();
    const projected=orderEdges(buildSvg('edit'));
    const p2=planOrderOptimization();
    assert(projected.length===4&&p2.visible===4&&p2.after<=p2.before&&p2.orders.every(o=>buildIndex().get(o.key).node.children.some(v=>v.layer===5)),'#16 詳細集約・係揃えの実配置を評価、無効な係順変更を避ける');
    state.meta.settings.hidden=[right.id];commit();
    const hiddenPlan=planOrderOptimization();
    assert(hiddenPlan.visible===0&&hiddenPlan.before===0&&!hiddenPlan.orders.length,'#16 非表示側リンクは評価しない');
  }
  // #10: 対応行を保持した片側の部の折りたたみ、出力分離と一時展開。
  {
    setState(reloadFixture(fixtures.sticky));ui.mode='edit';ui.search=null;ui.linkMode=false;
    const I=buildIndex(),dept=I.get('dept_a').node,other=state.revised[0],target='detail_store';
    const children=[...I].filter(([id,x])=>x.scope.id===dept.id&&id!==dept.id).map(([id])=>id);
    const foldedLinks=state.links.filter(l=>I.get(l.fromId)?.scope.id===dept.id||I.get(l.toId)?.scope.id===dept.id);
    const counts=deptFoldCounts(dept,I);
    assert(counts.sections===dept.children.filter(c=>c.layer===3).length&&counts.links===foldedLinks.length&&counts.tasks===dept.children.flatMap(c=>c.children).reduce((n,t)=>n+t.children.length,0)&&counts.notes>0,'#10 要約は保存中の課・係・業務・リンク・付箋数');
    for(const level of [2,3,4]){
      Object.assign(state.meta.settings,{alignLevel:level,includeNotes:true});commit();
      const snapshot=JSON.stringify(state),hist=JSON.stringify([undoStack,redoStack,lastSnap]),saved=localStorage.getItem(STORE_KEY);
      const e=buildSvg('edit'),p=buildSvg('preview'),o=buildSvg('export'),print=makePrintPages();
      const originalRows=e.bands.flatMap(b=>bandRows(b));
      assert(toggleDeptFold(dept.id)&&ui.foldedDepts.has(dept.id),'#10 部の折りたたみ '+level);
      const f=buildSvg('edit'),rr=rects(f.svg),rows=f.bands.flatMap(b=>bandRows(b));
      assert(rr.filter(r=>r.kind==='deptFold'&&r.id===dept.id).length===1&&rr.filter(r=>r.kind==='node'&&r.id===dept.id&&!r.tag.includes('hitpad')).length===1&&rr.every(r=>!children.includes(r.id)),'#10 部の箱と要約を一度だけ表示、配下を省略 '+level);
      assert(children.every(id=>!f.anchors.task[id]&&!f.anchors.box[id])&&f.interactionLinks.every(l=>!children.includes(l.fromId)&&!children.includes(l.toId))&&f.svg.includes('遷移リンク '+counts.links+'本（省略）'),'#10 省略したリンクを件数表示し架空の矢印を描かない '+level);
      assert(same(rows.flatMap(row=>row.revised?[row.revised.n.id]:[]),originalRows.flatMap(row=>row.revised?[row.revised.n.id]:[]))&&Object.keys(e.anchors.task).filter(id=>I.get(id).side==='revised').every(id=>f.anchors.task[id]),'#10 反対側の行順と業務を維持 '+level);
      assert(JSON.stringify(state)===snapshot&&JSON.stringify([undoStack,redoStack,lastSnap])===hist&&localStorage.getItem(STORE_KEY)===saved&&buildSvg('export').svg===o.svg&&buildSvg('preview').svg===p.svg&&same(makePrintPages(),print),'#10 保存・履歴・プレビュー・出力・印刷不変 '+level);
      const reveal=buildSvg('edit',{search:{id:target,hits:new Set([target])}});
      assert(reveal.anchors.task[target]&&ui.foldedDepts.has(dept.id)&&!reveal.svg.includes('data-kind="deptFold"'),'#10 検索では対象部だけ一時展開 '+level);
      ui.linkMode=true;const link=buildSvg('edit');ui.linkMode=false;
      assert(same(link.anchors,e.anchors)&&ui.foldedDepts.has(dept.id),'#10 リンク作成中だけ展開 '+level);
      assert(toggleDeptFold(dept.id)&&!ui.foldedDepts.has(dept.id)&&same(buildSvg('edit').anchors,e.anchors),'#10 展開で端点を復元 '+level);
    }
    toggleDeptFold(dept.id);toggleDeptFold(other.id);
    const both=buildSvg('edit');
    assert(rects(both.svg).filter(r=>r.kind==='deptFold').length===2&&both.bands.flatMap(b=>bandRows(b)).every(r=>r.current||r.revised),'#10 左右独立・両側折りたたみで空行を残さない');
    const q=buildSvg('edit',{search:{id:target,hits:new Set([target])}});
    assert(q.anchors.task[target]&&rects(q.svg).filter(r=>r.kind==='deptFold').map(r=>r.id).join()===other.id,'#10 検索は別の折りたたみ部を維持');
    ui.mode='preview';assert(!toggleDeptFold(dept.id)&&!buildSvg('preview').svg.includes('data-kind="deptFold"'),'#10 プレビューでは操作不可');
    ui.mode='edit';const plan=planOrderOptimization();
    assert(plan.visible===buildSvg('edit').interactionLinks.length&&ui.foldedDepts.size===2,'#10 自動整列は実際の表示リンクを評価し折りたたみ状態を維持');
    setState(reloadFixture(fixtures.city));assert(ui.foldedDepts.size===0,'#10 読み込み時に一時状態を初期化');
  }
  // #48: 業務の紐づけは組織そのものの対応とは限らない。
  {
    const rows=lv=>makeBands(lv,buildIndex(),{current:state.current,revised:state.revised}).flatMap(b=>bandRows(b));
    const order=(lv,side)=>rows(lv).flatMap(r=>r[side]?[r[side].n.id]:[]);
    const pairs=lv=>rows(lv).filter(r=>r.current&&r.revised).map(r=>[r.current.n.id,r.revised.n.id]);
    const setup=()=>{
      setState(sampleState());ui.mode='edit';state.meta.settings.alignLevel=3;
      const dept=state.revised[0],contract=dept.children[1],planning=state.revised[1].children[0],source=state.current[1].children[0].children[1];
      addSibling(buildIndex().get(contract.id));
      const added=buildIndex().get(ui.selected.id).node;addChild(added,4,'revised');
      return {dept,contract,planning,source,added,team:added.children[0]};
    };
    const checkPosition=(c,lv)=>{
      const ids=order(lv,'revised'),id=n=>lv===3?n.id:n.children[0].id;
      return ids.indexOf(id(c.contract))>=0&&ids.indexOf(id(c.added))===ids.indexOf(id(c.contract))+1&&ids.indexOf(id(c.planning))>ids.indexOf(id(c.added));
    };
    const c=setup(),before=JSON.stringify(state),beforePairs=pairs(3),beforeLeft=order(3,'current'),beforeLinks=state.links.map(l=>l.id);
    assert(checkPosition(c,3)&&checkPosition(c,4),'#48 追加直後の課・係の正常位置');
    const I=buildIndex(),src=c.source.children[0],plan=dropPlan(I,dragSource(I,'task',src.id,[src.id]),'node',c.team.id);
    assert(plan?.type==='transfer','#48 実際のドラッグ移管計画');
    applyDrop(plan);
    const link=state.links.find(l=>l.fromId===src.id&&buildIndex().get(l.toId)?.organization?.id===c.team.id);
    assert(link&&beforeLinks.every(id=>state.links.some(l=>l.id===id))&&buildIndex().get(c.team.id).node.children[0]?.text===src.text,'#48 既存係移管と新規個別リンクを保持');
    assert(checkPosition(c,3)&&checkPosition(c,4)&&same(pairs(3),beforePairs)&&same(order(3,'current'),beforeLeft),'#48 紐づけ後も所属内の順と既存対応行を維持');
    assert(buildIndex().get(c.added.id).scope.id===c.dept.id&&c.dept.children.at(-1).id===c.added.id,'#48 保存上の所属と順序を維持');
    const after=JSON.stringify(state),history=JSON.stringify([undoStack,redoStack,lastSnap]),saved=localStorage.getItem(STORE_KEY);
    const e=buildSvg('edit'),p=buildSvg('preview'),o=buildSvg('export');
    assert([e,p,o].every(v=>v.anchors.box[c.contract.children[0].id].y<v.anchors.box[c.team.id].y&&v.anchors.box[c.team.id].y<v.anchors.box[c.planning.children[0].id].y)&&e.interactionLinks.some(l=>l.members.includes(link.id)),'#48 編集・プレビュー・出力の配置と矢印');
    const scoped=buildSvg('export',{deptScope:departmentExportPlan('revised','all').find(v=>v.focusId===c.dept.id)}),pages=makePrintPages();
    assert(scoped.anchors.box[c.team.id]&&pages?.some(v=>v.anchors.box[c.team.id])&&JSON.stringify(state)===after&&JSON.stringify([undoStack,redoStack,lastSnap])===history&&localStorage.getItem(STORE_KEY)===saved,'#48 部別・印刷・描画でデータ・履歴不変');
    undo();assert(JSON.stringify(state)===before&&checkPosition(c,3),'#48 紐づけUndo');
    redo();assert(JSON.stringify(state)===after&&checkPosition(c,3),'#48 紐づけRedo');
    removeLink(link.id);assert(checkPosition(c,3)&&!state.links.some(l=>l.id===link.id),'#48 リンク解除でも位置を維持');
    // 係揃えでは既存課直下の新設係も、他課からの個別移管・詳細・係移管に引き寄せられない。
    setState(sampleState());ui.mode='edit';const sec=state.revised[0].children[0],last=sec.children.at(-1),source=state.current[1].children[0].children[1];
    addSibling(buildIndex().get(last.id));const newTeam=buildIndex().get(ui.selected.id).node,teamOrder=order(4,'revised');
    const parent=mkTask('架空詳細');parent.details=[mkDetail('架空項目')];source.children.push(parent);commit();
    performLink({type:'detail',id:parent.details[0].id},'team',newTeam.id);
    const revOrder=()=>order(4,'revised');
    assert(same(revOrder(),teamOrder)&&revOrder().indexOf(newTeam.id)===revOrder().indexOf(last.id)+1,'#48 既存課の新設係に詳細を紐づけても同じ課内');
    performLink({type:'team',id:source.id},'team',newTeam.id);
    assert(same(revOrder(),teamOrder)&&revOrder().indexOf(newTeam.id)===revOrder().indexOf(last.id)+1&&state.links.some(l=>l.fromId===parent.details[0].id&&buildIndex().get(l.toId).organization.id===newTeam.id)&&state.links.some(l=>l.fromId===source.id&&l.relation==='coverage'),'#48 既存移管を保護し、新設係の位置を維持');
    // 同じ部内でも別課からのリンクだけで、直接対応がない新設係の位置を変えない。
    const otherSource=state.current[0].children[1].children[0].children[0];
    performLink({type:'task',id:otherSource.id},'team',newTeam.id);
    assert(same(revOrder(),teamOrder)&&state.links.some(l=>l.fromId===otherSource.id&&buildIndex().get(l.toId)?.organization?.id===newTeam.id),'#48 同一部の別課からの移管でも新設係の位置を維持');
    // 取り込みで自動生成された移管リンクも同じ配置規則。組織のコピー元がない同名親を扱う。
    const d=setup();delete d.dept.originId;
    const fresh=mkTask('CSV移管候補');state.current[1].children[0].children[0].children.push(fresh);
    d.team.children.push(mkTask(fresh.text));const m=schema7PlanAutoMatch(state);state=m.next;commit();
    assert(m.moved>=1&&state.links.some(l=>l.fromId===fresh.id&&buildIndex().get(l.toId)?.organization?.id===d.team.id)&&checkPosition(d,3),'#48 自動対応づけによる移管でも所属内');
    delete buildIndex().get(d.dept.id).node.originId;commit();
    assert(checkPosition(d,3),'#48 親のコピー元がなくても一意の同名部で所属を優先');
    // 都市サンプルの明示組織移管・既存部内分割統合・新設部への分割は従来の対応を維持する。
    setState(reloadFixture(fixtures.city));
    const I2=buildIndex(),find=(side,name)=>[...I2.values()].find(x=>x.kind==='node'&&x.side===side&&x.node.name===name).node.id;
    const shared=(a,b)=>makeBands(3,I2,{current:state.current,revised:state.revised}).some(v=>v.current.some(u=>u.n.id===a)&&v.revised.some(u=>u.n.id===b));
    assert(shared(find('current','法制契約課'),find('revised','法制課'))&&shared(find('current','法制契約課'),find('revised','契約課'))&&shared(find('current','市民税課'),find('revised','課税課'))&&shared(find('current','資産税課'),find('revised','課税課')),'#48 既存部内の分割・統合を維持');
    assert(shared(find('current','子育て支援課'),find('revised','こども政策課'))&&shared(find('current','子育て支援課'),find('revised','こども相談課'))&&pairs(3).some(([a,b])=>a===find('current','市民生活安全課')&&b===find('revised','市民生活安全課')),'#48 新設部への分割と明示組織移管を維持');
  }
  // #55: 新設部は継続する複数部の個別業務リンクだけで分断されない。
  {
    const data=sampleState(),d=mkNode(2,'架空新設部','new');
    for(let i=0;i<2;i++){
      const c=mkNode(3,'架空課'+i,'new');
      for(let j=0;j<3;j++)c.children.push(mkNode(4,'架空係'+i+j,'new'));
      d.children.push(c);
    }
    data.revised.push(d);setState(data);ui.mode='edit';
    const ids=d.children.flatMap(c=>c.children.map(t=>t.id));
    const srcs=[state.current[1].children[0].children[0].children[1].id,state.current[0].children[0].children[0].children[1].id];
    const rows=lv=>makeBands(lv,buildIndex(),state).flatMap(b=>bandRows(b));
    const direct=lv=>rows(lv).filter(r=>r.current&&r.revised&&(r.revised.parents[0]||r.revised.n).id!==d.id).map(r=>[r.current.n.id,r.revised.n.id]);
    const initial=[2,3,4].map(direct);
    const contiguous=()=>{
      for(const lv of [2,3,4])for(const side of ['current','revised']){
        const order=rows(lv).flatMap(r=>r[side]?[(r[side].parents[0]||r[side].n).id]:[]);
        const runs=order.filter((id,i)=>!i||id!==order[i-1]);
        if(new Set(runs).size!==runs.length)return false;
      }
      return true;
    };
    const position=()=>contiguous()&&[2,3,4].every(lv=>same(direct(lv),initial[lv-2]))&&
      same(rows(4).filter(r=>r.revised?.parents[0]?.id===d.id).map(r=>r.revised.n.id),ids);
    assert(position(),'#55 新設直後の部・課・係のまとまり');
    performLink({type:'task',id:srcs[0]},'team',ids[0]);
    assert(position(),'#55 一部からの個別業務移管で部を分断しない');
    const before=JSON.stringify(state);
    performLink({type:'task',id:srcs[1]},'team',ids[3]);
    const link=state.links.find(l=>l.fromId===srcs[1]&&buildIndex().get(l.toId)?.scope.id===d.id);
    assert(link&&position()&&state.links.some(l=>l.relation==='coverage'),'#55 複数部からの業務移管・既存係移管を保持');
    const after=JSON.stringify(state),hist=JSON.stringify([undoStack,redoStack,lastSnap]),saved=localStorage.getItem(STORE_KEY);
    const e=buildSvg('edit'),p=buildSvg('preview'),o=buildSvg('export');
    assert(same(e.anchors,p.anchors)&&same(e.anchors,o.anchors)&&e.interactionLinks.some(l=>l.members.includes(link.id)),'#55 編集・プレビュー・出力・移管端点');
    const scoped=buildSvg('export',{deptScope:departmentExportPlan('revised','all').find(v=>v.focusId===d.id)}),pages=makePrintPages();
    assert(ids.every(id=>scoped.anchors.box[id]&&pages?.some(v=>v.anchors.box[id]))&&JSON.stringify(state)===after&&JSON.stringify([undoStack,redoStack,lastSnap])===hist&&localStorage.getItem(STORE_KEY)===saved,'#55 部別・印刷で欠落せず保存・履歴を変更しない');
    undo();assert(JSON.stringify(state)===before&&position(),'#55 紐づけUndo');
    redo();assert(JSON.stringify(state)===after&&position(),'#55 紐づけRedo');
    removeLink(link.id);assert(position()&&!state.links.some(l=>l.id===link.id),'#55 リンク解除');
    // 既存部からの個別業務リンクだけでも、既存部の中に割り込まない。
    performLink({type:'task',id:srcs[1]},'team',ids[3]);
    const first=state.links.find(l=>l.fromId===srcs[0]&&buildIndex().get(l.toId)?.scope.id===d.id);
    removeLink(first.id);
    assert(position(),'#55 一部からの移管だけに戻しても分断しない');
    // 同じ移管関係ならリンクの登録順によらず同じ配置となる。
    performLink({type:'task',id:srcs[0]},'team',ids[0]);
    const allRows=()=>[2,3,4].map(lv=>rows(lv).map(r=>[r.current?.n.id,r.revised?.n.id]));
    const layoutBefore=allRows();
    state.links.reverse();
    assert(same(allRows(),layoutBefore),'#55 リンク登録順に依存しない');
    // 真の複数部統合：現行2部に対応組織がなく、全業務が新設部へ移る。
    const merged=defaultState(),a=fixtureDepartment('current'),b=fixtureDepartment('current'),dest=fixtureDepartment('revised');
    a.name='架空A部';b.name='架空B部';dest.name='架空統合部';
    const team=n=>n.children[0].children[0],ka=mkTask('架空業務A'),kb=mkTask('架空業務B');
    team(a).children.push(ka);team(b).children.push(kb);
    merged.current=[a,b];merged.revised=[dest];setState(merged);
    performLink({type:'task',id:ka.id},'team',team(dest).id);
    performLink({type:'task',id:kb.id},'team',team(dest).id);
    assert([2,3,4].every(lv=>makeBands(lv,buildIndex(),state).some(b=>b.current.length===2&&b.revised.length===1&&b.edges.length===2)),'#55 複数部の全業務移管による統合を維持');

    // 新設部に全業務移管と別部からの一部移管が混在する。
    const continuing=fixtureDepartment('current'),counterpart=fixtureDepartment('revised');
    const partial=fixtureDepartment('current'),newDept=fixtureDepartment('revised');
    continuing.name=counterpart.name='架空継続部';counterpart.status='normal';counterpart.originId=continuing.id;
    partial.name='架空一部移管元部';newDept.name='架空移管先部';newDept.children[0].status='new';newDept.children[0].children[0].status='new';
    const section=name=>{
      const c=mkNode(3,name);
      c.children.push(mkNode(4,name+'の係'));
      return c;
    };
    const fullSection=section('架空全業務移管課');
    continuing.children=[section('架空継続一課'),fullSection,section('架空継続二課')];
    counterpart.children=[section('架空継続一課'),section('架空継続二課')];
    counterpart.children.forEach((n,i)=>{n.originId=continuing.children[i*2].id;n.children[0].originId=continuing.children[i*2].children[0].id;});
    const fullWork=mkTask('全移管する業務'),partialWork=mkTask('一部の移管業務');
    fullSection.children[0].children=[fullWork];
    team(partial).children=[partialWork,mkTask('移管しない業務')];
    setState({...defaultState(),current:[continuing,partial],revised:[counterpart,newDept]});
    performLink({type:'task',id:fullWork.id},'team',team(newDept).id);
    const hasBandEdge=from=>makeBands(3,buildIndex(),state).some(b=>b.edges.some(e=>e.a===from&&e.b===newDept.children[0].id));
    assert(hasBandEdge(fullSection.id),'#55 全業務移管のみで組織の帯対応を作る');
    performLink({type:'task',id:partialWork.id},'team',team(newDept).id);
    assert(hasBandEdge(fullSection.id)&&!hasBandEdge(partial.children[0].id)&&state.links.length===2,'#55 一部移管の混在時も全業務移管の帯対応と両方の移管リンクを維持');
  }
  // #11: 見出し必須、予測・確定・取消、範囲の限定、表示の安全性。
  {
    const head='L1,L2,L3,L4,L5,L6,状態\n';
    const cur=parseImport(head+',A部,,係,受付,,\n,A部,,係,移管,,\n,A部,,係,文書,保存,\n,A部,,係,文書,送付,');
    const currentPlan=importPlan(cur,'current','replace',defaultState());setState(currentPlan.next);ui.mode='edit';
    const input=head+',A部,,係,受付,,\n,A部,,係,文書,保存,\n,A部,,係,文書,送付,\n,B部,課,,移管,,\n,B部,課,,未登録,,\n,B部,課,,新規,,新設\n,C部,課,,,孤立,\n"未閉鎖\n,B部,課,係,余剰,,,余分\n,,,,,,廃止';
    const parsed=parseImport(input),raw=JSON.stringify(parsed.rows),snap=JSON.stringify(state),hist=JSON.stringify([undoStack,redoStack,lastSnap,dirty,ui.selected]),saved=localStorage.getItem(STORE_KEY),svg=buildSvg('export').svg;
    assert(parsed.warns.length===4&&parsed.warns.every((w,i)=>w.startsWith((i+8)+'行目')),'#11 読めない行をすべて行番号付きで報告');
    const flatten=tree=>tree.flatMap(n=>[n,...flatten(n.children)]);
    const plan=importPlan(parsed,'revised','replace'),tree=importTree(plan),flat=flatten(tree),status=(name,kind='task')=>flat.find(n=>n.name===name&&n.kind===kind)?.status;
    assert(tree[0].children[0].layer===4&&tree[1].children[0].layer===3&&flat.filter(n=>n.kind==='detail').length===2,'#11 中間省略と詳細の実在階層を表示');
    assert(status('受付')==='継続'&&status('移管')==='他部移管'&&status('未登録')==='出所不明'&&status('新規')==='新設'&&status('文書')==='継続'&&status('保存','detail')==='継続'&&status('送付','detail')==='継続','#11 業務と詳細の対応予測');
    assert(JSON.stringify(parsed.rows)===raw&&JSON.stringify(state)===snap&&JSON.stringify([undoStack,redoStack,lastSnap,dirty,ui.selected])===hist&&localStorage.getItem(STORE_KEY)===saved&&buildSvg('export').svg===svg,'#11 計画は状態・履歴・自動保存・出力を変更しない');
    const semantic=p=>flatten(importTree(p)).map(({id,children,...n})=>n);
    const samePlan=importPlan(parsed,'revised','replace');
    assert(same(semantic(plan),semantic(samePlan))&&plan.cont===samePlan.cont&&plan.moved===samePlan.moved,'#11 プレビューと再計画が一致');
    state=samePlan.next;commit();assert(undoStack.length===1&&runChecks().orphans.length===1&&state.links.length===1,'#11 予測と確定・チェック結果の一致');
    undo();assert(JSON.stringify(state)===snap,'#11 Undo');redo();
    const current=JSON.stringify(state.current),oldLink=state.links[0].id,oldTarget=state.links[0].toId;
    const append=importPlan(parseImport(head+',A部,,係,文書,追加,新設'),'revised','append');
    assert(flatten(importTree(append)).filter(n=>n.kind==='detail').length===1&&append.next.links.some(l=>l.id===oldLink),'#11 追加対象と既存リンクの保持');
    const replaced=importPlan(parseImport(head+',B部,課,,移管,,'),'revised','replace');
    assert(!replaced.next.links.some(l=>l.id===oldLink)&&!buildIndex(replaced.next).has(oldTarget)&&JSON.stringify(replaced.next.current)===current,'#11 置換は現行側を維持');
    const leftReplace=importPlan(parseImport(head+',C部,課,係,別業務,,'),'current','replace');
    assert(!leftReplace.next.links.length&&[...buildIndex(leftReplace.next).values()].filter(x=>x.side==='revised').every(x=>!x.node.originId)&&state.links.some(l=>l.id===oldLink),'#11 現行置換の対応解除も確定前は非破壊');
    const many=Array.from({length:500},(_,i)=>',架空部'+Math.floor(i/100)+',架空課'+Math.floor(i/20)+',係'+Math.floor(i/10)+',業務'+i+',詳細'+i+',').join('\n');
    const rows=parseImport(head+many),large=importPlan(rows,'current','replace',defaultState()).next;
    const big=importPlan(rows,'revised','replace',large),bf=flatten(importTree(big));
    assert(rows.rows.length===500&&bf.filter(n=>n.kind==='detail'&&n.status==='継続').length===500&&big.cont===500&&!large.revised.length,'#11 500行の予測');
    const select=document.querySelector,originalConfirm=confirm;
    const controls=new Map(['#impText','#impResult','#impTree','#impWarnings','#impRun','#importDlg','input[name=impSide]:checked','input[name=impMode]:checked'].map(k=>[k,{value:'',textContent:'',disabled:false,children:[],append(...v){this.children.push(...v);},classList:{remove(){}}}]));
    document.querySelector=k=>controls.get(k)||select(k);
    try{
      const val=(k,v)=>controls.get(k).value=v;
      val('#impText',input);val('input[name=impSide]:checked','revised');val('input[name=impMode]:checked','replace');
      const old=JSON.stringify(state),oldHist=JSON.stringify([undoStack,redoStack,lastSnap]),oldSave=localStorage.getItem(STORE_KEY);
      updateImportPreview();
      assert(!controls.get('#impRun').disabled&&controls.get('#impResult').textContent.includes('警告 4件')&&controls.get('#impTree').children.length&&controls.get('#impWarnings').children.length,'#11 予測ツリーと全警告');
      val('input[name=impSide]:checked','current');val('input[name=impMode]:checked','append');updateImportPreview();
      val('input[name=impSide]:checked','revised');val('input[name=impMode]:checked','replace');updateImportPreview();
      confirm=()=>false;runImport();
      assert(JSON.stringify(state)===old&&JSON.stringify([undoStack,redoStack,lastSnap])===oldHist&&localStorage.getItem(STORE_KEY)===oldSave&&controls.get('#impText').value===input,'#11 取り込み先・方式の変更と取消は無変更');
      const expected=importPlan(parsed,'revised','replace');confirm=()=>true;runImport();
      const actual={next:state,side:'revised',orgPending:[],touched:new Set([...buildIndex().values()].filter(x=>x.side==='revised').map(x=>x.node.id))};
      assert(same(semantic(expected),semantic(actual))&&state.links.length===expected.next.links.length&&undoStack.length===JSON.parse(oldHist)[0].length+1&&!controls.get('#impText').value,'#11 UIの確定と予測は一致し履歴1件');
      undo();assert(JSON.stringify(state)===old,'#11 UI確定のUndo');
      val('#impText','');updateImportPreview();assert(controls.get('#impRun').disabled,'#11 空入力では確定不可');
    }finally{document.querySelector=select;confirm=originalConfirm;}
    // #116：解析結果の表示カウンターだけを追加し、従来の戻り値を維持する。
    const countInput='L1,L2,L3,L4,L5,L6,状態\n架空局,,課,,受付,,\n\n架空局,,課,,受付,,通常\n不正\n架空局,,課,,,,';
    const stats116={};
    const counted116=parseImport(countInput,stats116);
    assert(same(counted116,parseImport(countInput))&&same(stats116,{input:4,excluded:1,duplicates:1,conflicts:0})&&counted116.rows.length===2,'#116 有効・対象外・重複の表示集計と解析非変更');
    const conflictStats116={};
    const conflict116=parseImport(countInput+'\n架空局,,課,,受付,,廃止',conflictStats116);
    assert(conflict116.error&&conflict116.rows.length===0&&same(conflictStats116,{input:5,excluded:1,duplicates:1,conflicts:1}),'#116 矛盾は重複統合に数えず全体中止');
    const example116=parseImport(IMPORT_EXAMPLE);
    assert(!example116.error&&!example116.warns.length&&example116.rows.length===6&&example116.rows[5].fields[4]==='会議,記録 "原本"','#116 プロンプト例の7列・引用符');
    const invalidContinuation=parseImport(head+',有効部,課,係,最初,,\n,無効部,課,係,,孤立詳細,\n,,,,所属不明,,\n,明示部,課,係,次の業務,,\n,,,,次の続き,,');
    assert(invalidContinuation.warns.length===3&&invalidContinuation.warns[0].startsWith('3行目')&&same(invalidContinuation.rows.map(r=>[r.fields[1],r.fields[4]]),[['有効部','最初'],['明示部','次の業務']]),'#11 所属空欄を前行で補完しない');
    const htmlInput=importPlan(parseImport(head+',<img src=x>,課,係,<script>alert(1)</script>,,'),'current','append');
    assert(flatten(importTree(htmlInput)).some(n=>n.name==='<script>alert(1)</script>'),'#11 HTML風の入力を文字列として保持');
  }
  // #15: 図の設定と操作画面の設定を分離し、出力と保存を共通化する。
  {
    setState(reloadFixture(fixtures.sticky));ui.mode='edit';state.meta.settings.includeNotes=true;commit();
    const baseline=buildSvg('export'),base=JSON.stringify(state),baseHist=undoStack.length;
    const defaultMetrics=diagramMetrics(),defaultPrint=diagramMetrics(state,true);
    assert(same(defaultMetrics.colW,LY.colW)&&same(defaultPrint.colW,[92,92,104,104,204])&&defaultMetrics.tfs===12.5,'#15 標準値と既存印刷寸法を維持');
    const oldLinks=JSON.stringify(state.links),oldNotes=JSON.stringify(state.notes),oldRows=JSON.stringify([state.current,state.revised]),oldCsv=JSON.stringify(transitionRows()),oldUi=uiSize;
    const draft={diagramSize:'large',diagramWidths:[112,180,200,210,400],autoTaskWidth:false};
    assert(applyDiagramDimensions(draft)&&undoStack.length===baseHist+1&&uiSize===oldUi,'#15 まとめて適用し履歴1件、操作文字サイズとは独立');
    const e=buildSvg('edit'),p=buildSvg('preview'),o=buildSvg('export'),metrics=diagramMetrics(),I=buildIndex();
    assert(e.W>baseline.W&&same(metrics.colW,draft.diagramWidths)&&metrics.tfs===14.5&&o.svg.includes('font-size="14.5"'),'#15 大の文字サイズと個別列幅が描画へ反映');
    assert(rects(e.svg).filter(v=>v.kind==='node'&&!v.tag.includes('hitpad')&&I.get(v.id)?.layer!==undefined).every(v=>v.w===metrics.colW[I.get(v.id).layer-1])&&rects(e.svg).filter(v=>v.kind==='taskbox'&&!v.tag.includes('hitpad')).every(v=>v.w===400),'#15 左右各階層の箱幅を個別に反映');
    assert(same(e.anchors,p.anchors)&&same(e.anchors,o.anchors)&&same(e.notePositions,o.notePositions)&&e.W===p.W&&e.W===o.W&&cleanSvg(o.svg),'#15 編集・プレビュー・出力の寸法と端点が一致');
    assert(JSON.stringify(state.links)===oldLinks&&JSON.stringify(state.notes)===oldNotes&&JSON.stringify([state.current,state.revised])===oldRows&&JSON.stringify(transitionRows())===oldCsv,'#15 設定だけを変更しリンク・所属・付箋・CSVは不変');
    const after=JSON.stringify(state);
    assert(!applyDiagramDimensions(draft)&&undoStack.length===baseHist+1&&JSON.stringify(reloadFixture(JSON.parse(after)).meta.settings)===JSON.stringify(state.meta.settings),'#15 同じ設定では履歴追加なし・JSON再読込');
    undo();assert(JSON.stringify(state)===base&&buildSvg('export').svg===baseline.svg,'#15 Undoで標準寸法と保存内容を復元');
    redo();assert(JSON.stringify(state)===after&&buildSvg('export').svg===o.svg,'#15 Redoで寸法を復元');
    const printed=makePrintPages(),pm=diagramMetrics(state,true);
    assert(printed?.length&&printed.every(v=>v.W===printed[0].W&&v.H===printed[0].H&&v.svg.includes('font-size="14.5"')&&cleanSvg(v.svg))&&pm.colW[4]>204,'#15 印刷の文字サイズ・列幅・全ページ共通倍率');
    const scope=departmentExportPlan('revised','all')[0],scoped=buildSvg('export',{deptScope:scope});
    assert(scoped.svg.includes('font-size="14.5"')&&scoped.svg.includes('部別出力')&&cleanSvg(scoped.svg)&&JSON.stringify(state)===after,'#15 部別出力と描画の非破壊性');
    // 長い名前を持つ詳細を含む左右全体から幅を決定する。表示対象で寸法を変えない。
    setState(sampleState());const team=state.current[0].children[0].children[0],k=mkTask('架空の長い業務名'.repeat(3));team.children.push(k);commit();
    const fixed=buildSvg('edit'),manual=diagramWidths([112,112,130,130,236]);
    applyDiagramDimensions({diagramSize:'medium',diagramWidths:manual,autoTaskWidth:true});
    const aw=diagramMetrics().colW[4],wide=buildSvg('edit');
    const rowH=v=>rects(v.svg).find(r=>r.kind==='task'&&r.id===k.id)?.h;
    assert(aw>236&&aw<480&&rowH(wide)<rowH(fixed)&&state.meta.settings.diagramWidths[4]===236,'#15 自動幅で業務名の折り返しを減らし手動値は保持');
    k.details=[mkDetail('非常に長い詳細の名称'.repeat(60))];state.meta.settings.visibleLayers[5]=false;state.meta.settings.hidden=[state.current[0].id];commit();
    assert(diagramMetrics().colW[4]===480,'#15 非表示部・詳細も対象、上限480px');
    applyDiagramDimensions({diagramSize:'small',diagramWidths:manual,autoTaskWidth:false});state.meta.settings.hidden=[];state.meta.settings.visibleLayers[5]=true;commit();
    const small=buildSvg('edit');assert(diagramMetrics().colW[4]===236&&small.svg.includes('font-size="11"')&&small.anchors.task[k.details[0].id]&&small.anchors.task[k.id],'#15 手動幅の復元・小文字と長い詳細の描画');
    const widths=[112,112,130,130,275];
    Object.assign(state.meta.settings,{diagramWidths:widths,autoTaskWidth:false});
    // DOMスタブは各欄の値を共用するため、空欄で隠れた手動値の代替を確認する。
    $('#diagramWidth4').value='';$('#diagramAuto').checked=true;
    assert(diagramSizeDraft().diagramWidths[4]===275,'#15 自動幅の適用で空欄が手動幅を上書きしない');
    const lines=wrap('漢漢漢漢）',14.5,58,true,true);
    assert(same(lines,['漢漢漢','漢）']),'#15 バッジ横の禁則処理が幅を超えない');
    const bad=JSON.parse(JSON.stringify(state));Object.assign(bad.meta.settings,{diagramSize:'unknown',diagramWidths:[-10,9999,null,'300'],autoTaskWidth:'yes'});
    let invalid=false;try{reloadFixture(bad);}catch(e){invalid=true;}assert(invalid,'#15 不正な寸法設定の保存データを拒否');
  }
  // #42 背景は行揃えと独立して所属部の連続区間だけを示す。
  {
    setState(sampleState());ui.mode='edit';state.meta.settings.alignLevel=4;commit();
    const snap=JSON.stringify(state),hist=JSON.stringify([undoStack,redoStack,lastSnap]),save=localStorage.getItem(STORE_KEY);
    const verify=p=>{
      const I=buildIndex();
      for(const side of ['current','revised']){
        const runs=p.deptRuns[side];
        if(!runs.every((r,i)=>r.bottom>r.top&&I.get(r.id)?.side===side&&(!i||runs[i-1].bottom<=r.top)&&(!i||runs[i-1].bottom!==r.top||runs[i-1].id!==r.id)))return false;
        const rows=p.bands.flatMap(b=>bandRows(b)).filter(r=>r[side]).map(r=>r[side]);
        const unique=rows.map(u=>I.get(u.n.id).scope.id).filter((id,i,a)=>!i||id!==a[i-1]);
        const actual=runs.map(v=>v.id).filter((id,i,a)=>!i||id!==a[i-1]);
        if(!same(unique,actual))return false;
        for(const u of rows){
          const a=p.anchors.box[u.n.id];
          if(a&&!runs.some(r=>r.id===I.get(u.n.id).scope.id&&a.y>=r.top&&a.y<=r.bottom)){
            // 省略階層には個別の箱がなく、上位箱は複数帯の中央に配置され得る。
            if(u.lv===4)return false;
          }
        }
      }
      const backgrounds=[...p.svg.matchAll(/<rect x="([^"]+)" y="([^"]+)" width="([^"]+)" height="([^"]+)" fill="([^"]+)" stroke="none" stroke-width="1" class="dept-background"\/>/g)].map(m=>({x:+m[1],y:+m[2],w:+m[3],h:+m[4],fill:m[5]}));
      const leftCount=p.deptRuns.current.length,rightCount=p.deptRuns.revised.length;
      if(backgrounds.length!==leftCount+rightCount)return false;
      const left=backgrounds.slice(0,leftCount),right=backgrounds.slice(leftCount);
      if(left.length&&right.length&&right[0].x-(left[0].x+left[0].w)<p.centerGap-1e-7)return false;
      const lines=[...p.svg.matchAll(/<line class="dept-boundary" x1="([^"]+)" y1="([^"]+)" x2="([^"]+)" y2="([^"]+)" stroke="#C8C8C8" stroke-width="1"\/>/g)];
      return lines.every(m=>+m[2]===+m[4]&&backgrounds.some(r=>r.x===+m[1]&&r.x+r.w===+m[3]&&(r.y===+m[2]||r.y+r.h===+m[2])));
    };
    const e=buildSvg('edit'),p=buildSvg('preview'),o=buildSvg('export');
    assert([e,p,o].every(verify)&&same(e.deptRuns,p.deptRuns)&&same(e.deptRuns,o.deptRuns),'#42 実SVGの左右独立背景・区切りと中央白地');
    const a=state.current[1],b=state.revised[2],ct=a.children[0].children[1],rt=b.children[0].children[0];
    const y=e.anchors.box[ct.id].y,yy=e.anchors.box[rt.id].y;
    assert(e.deptRuns.current.some(r=>r.id===a.id&&y>=r.top&&y<=r.bottom)&&e.deptRuns.revised.some(r=>r.id===b.id&&yy>=r.top&&yy<=r.bottom),'#42 係揃えで企画部とDX推進部を別の所属として表示');
    assert(JSON.stringify(state)===snap&&JSON.stringify([undoStack,redoStack,lastSnap])===hist&&localStorage.getItem(STORE_KEY)===save,'#42 背景の描画は保存・履歴・自動保存に影響しない');
    const d=state.current[0],other=state.current[1];
    const runs=deptBackgroundRuns([{top:0,bottom:10,dept:d},{top:10,bottom:20,dept:d},{top:20,bottom:30,dept:other},{top:30,bottom:40,dept:d},{top:40,bottom:50,dept:null},{top:50,bottom:60,dept:d}],'current');
    assert(same(runs.map(r=>[r.id,r.top,r.bottom]),[[d.id,0,20],[other.id,20,30],[d.id,30,40],[d.id,50,60]])&&runs[0].fill===runs[2].fill&&runs[0].fill!==runs[1].fill,'#42 分断された部と空欄を越えて塗らず同じ部の色を維持');
    for(const lv of [2,3,4]){
      state.meta.settings.alignLevel=lv;const full=buildSvg('export');
      assert(verify(full),'#42 部・課・係揃え '+lv);
    }
    state.meta.settings.hidden=[a.id];const hidden=buildSvg('edit'),search=buildSvg('edit',{search:{id:ct.id,hits:new Set([ct.id])}});
    assert(verify(hidden)&&verify(search)&&!hidden.deptRuns.current.some(r=>r.id===a.id)&&search.deptRuns.current.some(r=>r.id===a.id),'#42 絞り込みと検索の一時表示に追従');
    state.meta.settings.hidden=[];ui.foldedDepts.add(a.id);
    const folded=buildSvg('edit'),unfolded=buildSvg('export');
    assert(verify(folded)&&verify(unfolded)&&folded.deptRuns.current.filter(r=>r.id===a.id).length===1&&!folded.anchors.box[ct.id]&&folded.bands.flatMap(b=>bandRows(b)).some(r=>r.current?.n.id===a.id&&r.current.folded)&&unfolded.anchors.box[ct.id],'#42 部の折りたたみは表示した要約行のみ');
    ui.foldedDepts.clear();
    const scoped=buildSvg('export',{deptScope:departmentExportPlan('revised','all').find(v=>v.focusId===b.id)}),pages=makePrintPages();
    assert(verify(scoped)&&pages?.length&&pages.every(verify),'#42 部別出力・印刷ページの部境界');
  }
  // #38 見出しのSpaceはネイティブの開閉に渡し、図上のSpaceは画面移動に使う。
  {
    const keydown=listeners['document:keydown'];
    let prevented=false;
    const pressSpace=closest=>keydown({key:' ',code:'Space',target:{closest},preventDefault(){prevented=true;}});
    pressSpace(selector=>selector.split(',').includes('summary')?{}:null);
    assert(!prevented&&!spacePan,'#38 見出しでSpaceを押しても画面移動を開始しない');
    pressSpace(()=>null);
    assert(prevented&&spacePan,'#38 図上のSpaceでは従来どおり画面移動を準備');
    listeners['document:keyup']({code:'Space'});
  }
  // #38 ガイドの8分類・開閉状態・操作導線のみ。図やデータ処理は既存テストを共用。
  {
    setState(sampleState());ui.mode='edit';
    const snap=JSON.stringify(state),hist=JSON.stringify([undoStack,redoStack,lastSnap]),saved=localStorage.getItem(STORE_KEY),svg=buildSvg('export').svg;
    const oldH=h,oldGuide=guideOpen,oldSaved=localStorage.getItem(GUIDE_KEY),oldImport=openImport,oldReveal=selectAndReveal;
    try{
      const migrated=normalizeGuideOpen({flow:false,details:true,link:true,ui:true,slides:true});
      assert(migrated.version===2&&!migrated.flow&&migrated.edit&&migrated.transfer&&migrated.display&&migrated.output&&!migrated.notes&&normalizeGuideOpen('bad').flow,'#38 旧分類から移行し不正な設定は安全に初期化');
      guideOpen=migrated;
      h=(tag,props,...kids)=>({tag,props:props||{},kids:kids.flat(Infinity).filter(v=>v!==null&&v!==false&&v!==undefined)});
      const nodes=tree=>tree.flatMap(v=>typeof v==='object'?[v,...nodes(v.kids||[])]:[]);
      const all=panelHome().filter(Boolean),groups=all.filter(v=>v.props?.['data-guide-key']);
      const titles=groups.map(v=>v.kids[0].kids[0].kids[0]);
      assert(same(titles,['基本の流れ','取り込み','組織・業務の編集','業務の移管・チェック','画面操作・表示','付箋（メモ）','保存・出力','このアプリについて'])&&groups.at(-1)===all.at(-1),'#38 8分類・利用順・末尾のアプリ情報');
      const textOf=v=>typeof v==='object'?(v.kids||[]).map(textOf).join(' '):String(v);
      const text=groups.map(textOf).join(' ');
      assert(['F2','Ctrl+F','Ctrl+Y','取り込む','並び順を整える…','部を折りたたむ','図の文字サイズ・列幅…','画像を16:9で出力（余白追加）','部ごとにPNGで保存（ZIP）','印刷 / PDF','リンクを解除','残存コピー確認のEsc','対応済み／新設／未対応'].every(v=>text.includes(v))&&nodes(groups).some(v=>v.tag==='kbd')&&nodes(groups).some(v=>v.props.class==='guide-note'),'#38 主要な操作・キー・注意を構造化');
      assert(nodes(groups).filter(v=>v.props.class==='guide-move').length===3&&groups.slice(0,7).map(textOf).join('').replace(/\s/g,'').length<1800,'#80 操作ガイドを簡潔に保ち、3種類の移管模式図を表示');
      let calls=[];openImport=(ai)=>calls.push(ai);const quick=all.find(v=>v.props.class==='quick import-entries');assert(quick.kids.map(v=>v.props.id).join(',')==='guideImportText,guideAiPrompt','#116 2入口のID');quick.kids.forEach(v=>v.props.onclick());assert(same(calls,[false,true]),'#38 取り込み・AIプロンプトの既存導線');
      const summary=groups[1],el={open:true};summary.props.ontoggle({target:el,currentTarget:el});
      const nested=nodes(groups).find(v=>v.props.class==='guide-more'),sub={open:true};nested.props.ontoggle({target:sub,currentTarget:sub});summary.props.ontoggle({target:sub,currentTarget:el});
      assert(guideOpen.import&&guideOpen['transfer-detail']&&same(normalizeGuideOpen(JSON.parse(localStorage.getItem(GUIDE_KEY))),guideOpen),'#38 開閉の保存と入れ子の独立性');
      assert(JSON.stringify(state)===snap&&JSON.stringify([undoStack,redoStack,lastSnap])===hist&&localStorage.getItem(STORE_KEY)===saved&&buildSvg('export').svg===svg,'#38 ガイド表示と開閉で図・保存・履歴不変');
    }finally{h=oldH;guideOpen=oldGuide;openImport=oldImport;selectAndReveal=oldReveal;if(oldSaved===null)localStorage.removeItem(GUIDE_KEY);else localStorage.setItem(GUIDE_KEY,oldSaved);}
  }
  // #57/#56: データ保護・初回判定・手動進行を重点確認。実DOMとフォーカスは実ブラウザで確認する。
  {
    assert(same(panelButtonInfo(false,true),{label:'編集パネル',open:true,description:'編集パネルを閉じる'})&&same(panelButtonInfo(true,false),{label:'付箋一覧',open:false,description:'付箋一覧を開く'}),'#57 パネルの役割と開閉状態');
    const oldWelcome=localStorage.getItem(WELCOME_KEY),oldConfirm=confirm;
    const oldRender=renderAll,oldClose=closeProjectDialog;
    try{
      localStorage.removeItem(WELCOME_KEY);
      assert(shouldShowWelcome(null)&&!shouldShowWelcome(sampleState()),'#56 初回のみ、復元済み図は対象外');
      saveUiPref(WELCOME_KEY,'invalid');assert(shouldShowWelcome(null),'#56 既読の不正値は未読扱い');
      openProjectDialog(true);
      assert($('#newProjectDlg').open&&welcomeDialog&&shouldShowWelcome(null),'#56 初回ダイアログ表示中は未読');
      closeProjectDialog();
      assert(!$('#newProjectDlg').open&&!welcomeDialog&&!shouldShowWelcome(null),'#56 閉じると既読のみ保存');
      openProjectDialog(false);assert($('#newProjectDlg').open&&!welcomeDialog,'#56 通常新規作成は初回扱いにしない');
      closeProjectDialog();
      saveUiPref(WELCOME_KEY,'1');assert(!shouldShowWelcome(null),'#56 既読は自動保存から独立');
      const blank=blankState(),sample=sampleState(),template=sampleState(true);
      const expected={standard:['局','部','課','係'],three:['局','部','課','係'],division:['部','課','係','班'],office:['部','課','室','係'],headquarters:['本部','部','課','係'],budget:['会計','款','項','目'],plan:['基本目標','政策','施策','事業'],system:['領域','システム','機能群','機能'],custom:['局','部','課','係']};
      const titles={budget:'令和○年度 予算体系の遷移図',plan:'総合計画・事務事業の遷移図',system:'システム移行に伴う機能遷移図'};
      for(const [id,headers] of Object.entries(expected)){
        const p=schema7PresetBlank(id),q=schema7PresetBlank(id);
        assert(same(p.meta.headers,[...headers,'業務','詳細'])&&p.meta.title===(titles[id]||blank.meta.title)&&same(p.meta.settings.visibleLayers,[id!=='three',true,true,true,true,true])&&p.meta.settings.alignLevel===3,'#133 初期値 '+id);
        p.meta.headers[0]='変更';p.meta.settings.visibleLayers[1]=false;
        assert(q.meta.headers[0]===headers[0]&&q.meta.settings.visibleLayers[1]&&same(blankState().meta,blank.meta),'#133 配列独立・既定値不変 '+id);
      }
      let rejected=false;try{schema7PresetBlank('toString');}catch(e){rejected=true;}assert(rejected,'#133 未知ID拒否');
      {const s=schema7PresetBlank('three'),plan=schema7PlanImport(parseImport('L1,L2,L3,L4,L5,L6,状態\n,架空部,架空課,架空係,業務,,\n架空局,別部,別課,別係,別業務,,'),'current','append',s);
       assert(!plan.next.meta.settings.visibleLayers[0]&&plan.next.current.some(n=>n.layer===1)&&same(plan.next.meta.headers,s.meta.headers),'#133 L1実在取り込みでもmask不変');}
      {const s=schema7PresetBlank('budget');assert(scopeRoleNote(s).includes('L2（款）')&&scopeRoleNote(s).includes('L4（目）')&&scopeRoleNote(blank)==='','#133 役割表示のみ');}
      assert(blank.meta.title===template.meta.title&&sample.meta.title===template.meta.title+'（サンプル）'&&[blank.current,blank.revised,blank.links,blank.notes].every(a=>a.length===0)&&template.current.length&&template.links.length,'#56 見本と作業用ひな形のタイトル・完全白紙');
      assert(buildSvg('edit').svg&&reloadFixture({...sample,meta:{...sample.meta,title:'利用者の図'}}).meta.title==='利用者の図','#56 利用者のタイトルを変更しない');
      setState(sample);ui.mode='edit';commit();
      const snap=JSON.stringify(state),hist=JSON.stringify([undoStack,redoStack,lastSnap]),save=localStorage.getItem(STORE_KEY),svg=buildSvg('export').svg;
      confirm=()=>false;assert(!createNewProject('blank')&&JSON.stringify(state)===snap&&JSON.stringify([undoStack,redoStack,lastSnap])===hist&&localStorage.getItem(STORE_KEY)===save,'#56 上書き取消でデータ・保存・履歴不変');
      startTutorial();
      assert(tutorial.step===0&&tutorialStepId()==='connections'&&JSON.stringify(TUTORIAL_STEPS.map(x=>x[0]))===JSON.stringify(['connections','copy','direct','panel','transfer','history','import','output']),'#56/#118 8ステップの順序と意味を確認');
      {const targets=[tutorial.task,tutorial.drag,tutorial.team,tutorial.arrow];state.current.reverse();state.revised.reverse();state.links.reverse();startTutorial();assert(same([tutorial.task,tutorial.drag,tutorial.team,tutorial.arrow],targets),'#94-A チュートリアル対象は配列順に依存しない');state.current.reverse();state.revised.reverse();state.links.reverse();}
      tutorialMove(1);tutorialMove(-1);assert(tutorial.step===0,'#56 手動で次へ・戻る');
      toggleTutorialRetreat();assert(tutorial.retreated===true&&$('#tutorial').dataset.retreated==='true'&&JSON.stringify(state)===snap&&JSON.stringify([undoStack,redoStack,lastSnap])===hist&&localStorage.getItem(STORE_KEY)===save,'#105 一時退避は図・履歴・自動保存に影響しない');
      toggleTutorialRetreat();assert(tutorial.retreated===false&&$('#tutorial').dataset.retreated==='false','#105 案内を再表示');
      for(let i=0;i<8;i++)tutorialMove(1);
      assert(tutorial.step===8&&tutorialStepId()==='complete'&&JSON.stringify(state)===snap&&JSON.stringify([undoStack,redoStack,lastSnap])===hist&&localStorage.getItem(STORE_KEY)===save&&buildSvg('export').svg===svg,'#56 完了・強調・進行は図と保存・履歴に混入しない');
      endTutorial();assert(tutorial===null&&!tutorialTargets.length,'#56 終了で強調を解除');
      startTutorial();setState(reloadFixture(sample));assert(tutorial===null,'#56 JSON復元時に終了');
      closeProjectDialog=()=>{};renderAll=()=>{};let calls=0;confirm=()=>{calls++;return true;};
      assert(createNewProject('sample',true)&&calls===0&&state.current.length&&state.meta.title===template.meta.title&&!undoStack.length&&!redoStack.length,'#56 初回ひな形は直接作成・履歴初期化');
      assert(createNewProject('blank')&&calls===1&&!state.current.length&&!state.revised.length&&!state.links.length&&!state.notes.length&&JSON.parse(localStorage.getItem(STORE_KEY)).current.length===0,'#56 通常白紙は確認と保存・履歴初期化');
      const empty=buildSvg('edit');assert((empty.svg.match(/data-kind="addDept"/g)||[]).length===8,'#56 完全白紙でも両側の部追加導線');
      const beforeReplay=JSON.stringify(state),beforeReplayHistory=JSON.stringify([undoStack,redoStack,lastSnap]),beforeReplaySave=localStorage.getItem(STORE_KEY);
      confirm=()=>false;assert(!restartTutorial()&&JSON.stringify(state)===beforeReplay&&JSON.stringify([undoStack,redoStack,lastSnap])===beforeReplayHistory&&localStorage.getItem(STORE_KEY)===beforeReplaySave,'#62 再実行取消で図・履歴・自動保存不変');
      confirm=()=>true;assert(restartTutorial()&&tutorial.step===0&&state.meta.title.endsWith('（サンプル）')&&state.current.length&&state.links.length&&!undoStack.length&&!redoStack.length&&JSON.parse(localStorage.getItem(STORE_KEY)).meta.title===state.meta.title,'#62 確認後に見本と履歴を初期化して開始');
      tutorialMove(TUTORIAL_STEPS.findIndex(x=>x[0]==='transfer'));const replaySnap=JSON.stringify(state),replayHist=JSON.stringify([undoStack,redoStack,lastSnap]),replaySave=localStorage.getItem(STORE_KEY);
      confirm=()=>false;assert(!restartTutorial()&&tutorialStepId()==='transfer'&&JSON.stringify(state)===replaySnap&&JSON.stringify([undoStack,redoStack,lastSnap])===replayHist&&localStorage.getItem(STORE_KEY)===replaySave,'#62 実施中の再開始取消も進行・図・履歴を保持');
      assert(tutorialLabel({dataset:{id:tutorial.drag}})==='① 移管元'&&tutorialLabel({dataset:{id:tutorial.team}})==='② 移管先','#62 移管元と先の識別は対象IDによる');
      assert(same(tutorialIntersection({left:-2,top:4,right:12,bottom:16},{left:0,top:0,right:10,bottom:10}),{left:0,top:4,right:10,bottom:10})&&!tutorialIntersection({left:20,top:0,right:30,bottom:10},{left:0,top:0,right:10,bottom:10}),'#62 画面外の目印をクリップ');
      assert(tutorialScrollDelta(10,20,0,100)===0&&tutorialScrollDelta(150,170,0,100)===110&&tutorialScrollDelta(-30,-10,0,100)===-70&&tutorialScrollDelta(1,10,20,10)===0,'#62 表示内ではスクロールしない・表示外のみ移動');
      endTutorial();setState(blankState());
      const plan=importPlan(parseImport('L1,L2,L3,L4,L5,L6,状態\n,架空部,架空課,架空係,架空業務,,'),'current','append');
      assert(plan.next.current.length===1&&state.current.length===0,'#56 白紙からの取り込み計画は確定前に非破壊');
    }finally{endTutorial();renderAll=oldRender;closeProjectDialog=oldClose;confirm=oldConfirm;if(oldWelcome===null)localStorage.removeItem(WELCOME_KEY);else localStorage.setItem(WELCOME_KEY,oldWelcome);}
  }
  // #90 課→部：計画は非破壊、既存対応のIDと内容を保護し、名前だけで統合しない。
  {
    const d=defaultState(),a=mkNode(2,'架空A部'),b=mkNode(2,'架空B部'),c=mkNode(2,'架空C部');
    const src=mkNode(3,'共通課'),other=mkNode(3,'共通課'),x=mkNode(4,'甲係'),y=mkNode(4,'乙係'),z=mkNode(4,'廃止係','abolished');
    const k=mkTask('文書'),dead=mkDetail('廃止詳細','abolished');k.details=[mkDetail('受付'),dead,mkDetail('保存')];
    x.children=[k,mkTask('集計'),mkTask('廃止業務','abolished')];y.children=[mkTask('集計')];z.children=[mkTask('除外')];src.children=[x,y,z];
    const otherTeam=mkNode(4,'独立係');otherTeam.children=[mkTask('独立業務')];other.children=[otherTeam];
    a.children=[src,other];d.current=[a];d.revised=[b,c];
    const unrelated=Object.assign(mkNode(3,'共通課'),{originId:other.id});b.children=[unrelated];
    setState(d);const before=JSON.stringify(state),I=buildIndex(),ds=dragSource(I,'node',src.id,[]);
    const drop=dropPlan(I,ds,'node',b.id);
    assert(drop?.type==='sectionDepartmentTransfer'&&dropPlan(I,ds,'node',unrelated.id)?.type==='sectionTransfer'&&dropPlan(I,dragSource(I,'node',x.id,[]),'node',b.id)?.type==='organizationTransfer'&&!dropPlan(I,dragSource(I,'node',a.id,[]),'node',b.id),'#90/#94-B 課→部、課→課、新規の係→部、対象外の部→部を区別');
    const p=planSectionDepartmentTransfer(state,src.id,b.id),created=p.next.revised[0].children[1];
    assert(JSON.stringify(state)===before&&same(p.next.current,d.current)&&created.originId===src.id&&created.name===src.name&&same(created.children.map(n=>n.originId),[x.id,y.id])&&same(created.children[0].children.map(k=>k.text),['文書','集計'])&&same(created.children[0].children[0].details.map(v=>v.text),['受付','保存'])&&p.next.links.length===2,'#90 新規課の階層・順序・廃止除外、同名別課、計画の非破壊');
    const oldConfirm=confirm;
    confirm=()=>false;applyDrop(drop);assert(JSON.stringify(state)===before&&!undoStack.length,'#90 確認取消で状態・履歴不変');
    confirm=()=>true;applyDrop(drop);confirm=oldConfirm;
    const saved=JSON.stringify(state),moved=state.revised[0].children[1];
    assert(undoStack.length===1&&!runChecks().leaks.some(id=>[k.details[0].id,k.details[2].id,x.children[1].id,y.children[0].id].includes(id))&&same(parseSavedJson(saved).links,state.links)&&parseSavedJson(saved).schemaVersion===7,'#90 一括確定・引き継ぎチェック・スキーマ7往復');
    undo();assert(JSON.stringify(state)===before,'#90 Undo');redo();assert(JSON.stringify(state)===saved,'#90 Redo');
    // Redo後の実体を取り直して編集する。
    const copy=buildIndex().get(moved.id).node;copy.name='編集済み課';copy.status='renamed';copy.prevName=src.name;
    copy.children[0].children[0].text='編集済み業務';copy.children.reverse();
    commit();
    const edited=JSON.stringify(copy),links=JSON.stringify(state.links),p2=planSectionDepartmentTransfer(state,src.id,c.id);
    assert(p2&&JSON.stringify(p2.next.revised[1].children[0])===edited&&JSON.stringify(p2.next.links)===links&&p2.next.revised[0].children.length===1,'#90 既存課のID・改名・順序・既存リンクを保って所属変更');
    assert(JSON.stringify(planSectionDepartmentTransfer(p2.next,src.id,c.id).next)===JSON.stringify(p2.next),'#90 同じ部への再移管で重複しない');
    const ambiguous=JSON.parse(before);ambiguous.revised[1].children.push(mkNode(3,src.name));
    assert(!planSectionDepartmentTransfer(ambiguous,src.id,b.id),'#90 出所不明の同名課は自動統合しない');
    const duplicate=JSON.parse(JSON.stringify(p2.next)),duplicateCopy=Object.assign(mkNode(3,src.name),{originId:src.id});duplicate.revised[0].children.push(duplicateCopy);
    assert(!planSectionDepartmentTransfer(duplicate,src.id,b.id),'#90 対応課が複数なら中止');
    const abolished=JSON.parse(before);abolished.revised[0].status='abolished';
    assert(!planSectionDepartmentTransfer(abolished,src.id,b.id),'#90 廃止部は移管先にしない');
    // 通常の「改正後へコピー」直後から別部へ移す。付箋・既存個別リンク・編集を保持する。
    const copiedData=JSON.parse(before),destCurrent=mkNode(2,'架空B部');
    const destSec=mkNode(3,'受入課'),destTeam=mkNode(4,'受入係'),destTask=mkTask('既存業務');
    destTeam.children=[destTask];destSec.children=[destTeam];destCurrent.children=[destSec];copiedData.current.push(destCurrent);
    setState(schema7PlanDelete(copiedData,[other.id]).next);copyToRevised(true);
    const copied=state.revised[0].children[0],receive=state.revised[1],copiedTask=copied.children[0].children[0];
    copiedTask.text='既存編集名';
    state.notes.push({id:'note_issue90',targetId:copiedTask.id,text:'既存メモ',color:'yellow'});
    const retained={id:'link_issue90',relation:'individual',fromId:x.children[1].id,toId:receive.children[0].children[0].children[0].id,color:''};
    state.links.push(retained);
    const leftover=cloneTask(x.children[1],true);receive.children[0].children[0].children.push(leftover);
    setState(JSON.parse(JSON.stringify(state)));const copiedBefore=JSON.stringify(state);
    const cp=planSectionDepartmentTransfer(state,src.id,receive.id);
    assert(cp&&JSON.stringify(cp.next.revised[1].children.at(-1))===JSON.stringify(copied)&&same(cp.next.notes,state.notes)&&same(cp.next.links[0],retained),'#90 改正後へコピー済みの課を別部へ移し、改名・付箋・個別リンクを維持');
    const conflict=JSON.parse(copiedBefore),conflictRow=buildIndex(conflict).get(copiedTask.id).node.details[0];
    conflictRow.status='new';delete conflictRow.originId;conflictRow.text='指定変更済み';
    assert(!planSectionDepartmentTransfer(conflict,src.id,receive.id),'#90 変更状態の指定がある詳細を重複作成しない');
    const oldChoice=requestChoice;let choiceStage=0;
    requestChoice=(spec,done)=>{
      choiceStage++;assert(JSON.stringify(state)===copiedBefore&&!undoStack.length,'#90 残存コピーの選択前は状態・履歴不変');
      return done(spec.safe==='keep'?'keep':'apply');
    };
    try{performSectionDepartmentTransfer(src.id,receive.id);}finally{requestChoice=oldChoice;}
    assert(choiceStage===2&&buildIndex().has(leftover.id)&&buildIndex().get(copied.id).scope.id===receive.id&&undoStack.length===1,'#90 残存コピーを保持した所属変更・履歴1回');
    const movedSvg=buildSvg('export').svg;
    assert(movedSvg.includes('既存編集名')&&movedSvg.includes('架空B部')&&cleanSvg(movedSvg),'#90 所属変更後の出力に編集用表示がない');
    undo();assert(JSON.stringify(state)===copiedBefore,'#90 既存課移管と残存コピー整理をまとめてUndo');
    // #106: 対応課に独自の直轄業務があっても、不足する係を追加できる。
    {
      const mixed=defaultState();
      const currentDept=mkNode(2,'架空現行部'),oldDept=mkNode(2,'架空旧所属部'),newDept=mkNode(2,'架空移管先部');
      const source=mkNode(3,'架空移管課'),existing=mkNode(3,'改称済みの移管課','renamed');
      const sourceTeam=mkNode(4,'既存係'),missingTeam=mkNode(4,'追加する係'),existingTeam=mkNode(4,'改称済みの既存係');
      const original=mkTask('係の引き継ぎ業務'),missing=mkTask('不足する係の業務');
      const existingWork=cloneTask(original,true);existingWork.text='既存係の編集済み業務';
      const directSource=mkTask('部の直轄業務'),direct=mkTask('課の独自の直轄業務');
      sourceTeam.children=[original];missingTeam.children=[missing];source.children=[sourceTeam,missingTeam];
      existingTeam.originId=sourceTeam.id;existingTeam.children=[existingWork];
      existing.originId=source.id;existing.prevName=source.name;existing.children=[existingTeam,direct];
      currentDept.children=[source,directSource];oldDept.children=[existing];
      mixed.current=[currentDept];mixed.revised=[oldDept,newDept];
      mixed.notes=[{id:newObjectId(),targetId:direct.id,text:'独自業務の付箋',color:'yellow'}];
      mixed.links=[
        {id:newObjectId(),relation:'individual',fromId:directSource.id,toId:direct.id,color:'#335577'},
        {id:newObjectId(),relation:'coverage',fromId:sourceTeam.id,toId:existingTeam.id,color:''}
      ];
      setState(mixed);
      const inactive=reloadFixture(mixed),closedBureau=mkNode(1,'廃止局','abolished');
      closedBureau.children=[inactive.revised[1]];inactive.revised[1]=closedBureau;
      const inactiveIndex=buildIndex(inactive),origin=dragSource(inactiveIndex,'node',source.id,[]);
      assert(!dropPlan(inactiveIndex,origin,'node',newDept.id)&&!planSectionDepartmentTransfer(inactive,source.id,newDept.id),
        '#106 廃止された上位組織の配下は所属変更先にしない');
      const before=JSON.stringify(state),plan=planSectionDepartmentTransfer(state,source.id,newDept.id);
      assert(plan&&JSON.stringify(state)===before&&!undoStack.length,'#106 混在する対応課の移管計画は非破壊');
      const planned=buildIndex(plan.next),movedSection=planned.get(existing.id);
      const newTeam=movedSection.node.children.find(n=>n.layer===4&&n.originId===missingTeam.id);
      assert(movedSection.parentId===newDept.id&&movedSection.node.name===existing.name&&newTeam&&
        same(movedSection.node.children.map(n=>n.id),[existingTeam.id,direct.id,newTeam.id])&&
        same(planned.get(existingTeam.id).node,existingTeam)&&same(planned.get(direct.id).node,direct)&&
        newTeam.children.length===1&&newTeam.children[0].originId===missing.id,'#106 課・既存係・直轄業務のIDと内容・順序を保ち、不足する係を追加');
      assert(same(plan.next.notes,mixed.notes)&&mixed.links.every(l=>plan.next.links.some(p=>same(l,p)))&&
        plan.next.links.some(l=>l.relation==='coverage'&&l.fromId===missingTeam.id&&l.toId===newTeam.id),'#106 付箋と既存リンクを保持し、追加係の包括リンクを作る');
      performSectionDepartmentTransfer(source.id,newDept.id);
      const after=JSON.stringify(state);
      assert(buildIndex().get(existing.id).parentId===newDept.id&&undoStack.length===1&&
        same(state.notes,mixed.notes)&&mixed.links.every(l=>state.links.some(p=>same(l,p))),'#106 確定後も付箋・既存リンクを保持し、履歴は1回');
      undo();assert(JSON.stringify(state)===before,'#106 Undoで混在する課と参照を完全復元');
      redo();assert(JSON.stringify(state)===after,'#106 Redoで確定結果を完全復元');
    }
    // 管理者の内蔵見本での再現。コピー元IDなしでも#81の一意な所属対応を使う。
    for(const destination of [1,2]){
      setState(reloadFixture(sampleState()));
      const source=state.current[1].children[0],existing=state.revised[1].children[0],target=state.revised[destination],beforeSample=JSON.stringify(state);
      const originalLinks=JSON.parse(JSON.stringify(state.links)),dx=state.revised[2].children[0].children[0],originalDx=JSON.stringify(dx);
      const p=planSectionDepartmentTransfer(state,source.id,target.id);
      assert(p&&JSON.stringify(state)===beforeSample&&buildIndex(p.next).get(existing.id).scope.id===target.id&&buildIndex(p.next).get(existing.id).node.children.length===1&&JSON.stringify(buildIndex(p.next).get(dx.id).node)===originalDx&&originalLinks.every(l=>p.next.links.some(x=>same(l,x)))&&p.summary.includes('既存移管を3行維持'),'#90 内蔵見本：企画政策課→'+target.name+'、既存課・情報政策係の移管維持');
      const again=planSectionDepartmentTransfer(p.next,source.id,target.id);
      assert(again&&same(again.next,p.next),'#90 内蔵見本：再移管で重複しない');
    }
    // 係の一部の業務が別課へ移管済みでも、残りだけを移管する。
    setState(reloadFixture(sampleState()));
    const soumu=state.current[0].children[0],soumuCopy=state.revised[0].children[0],hr=soumu.children[1],training=hr.children[2],outside=state.links.find(l=>l.fromId===training.id);
    const pp=planSectionDepartmentTransfer(state,soumu.id,state.revised[2].id),idx=buildIndex(pp.next),hrCopy=idx.get(soumuCopy.id).node.children[1];
    assert(hrCopy.children.length===2&&!hrCopy.children.some(k=>k.text===training.text)&&pp.next.links.some(l=>same(l,outside))&&!pp.next.links.some(l=>l.fromId===hr.id&&l.toId===hrCopy.id)&&hr.children.slice(0,2).every(k=>pp.next.links.some(l=>l.fromId===k.id&&idx.get(l.toId)?.organization.id===hrCopy.id)),'#90 内蔵見本：一部業務の既存移管先保持と個別リンク');
    // 詳細の一部移管と分割先保護。移管先が複数ある場合も既存リンクの端点・包括先を残す。
    setState(reloadFixture(fixtures.sticky));
    const d90=defaultState(),a90=mkNode(2,'架空元部'),b90=mkNode(2,'架空先部'),c90=mkNode(2,'架空既存部');
    const sc90=mkNode(3,'架空課'),tm90=mkNode(4,'架空係'),k90=mkTask('分割業務');
    k90.details=[mkDetail('残る詳細'),mkDetail('既存移管詳細')];tm90.children=[k90];sc90.children=[tm90];a90.children=[sc90];
    const dstSc90=Object.assign(mkNode(3,'架空課'),{originId:sc90.id}),dstTm90=Object.assign(mkNode(4,'架空係'),{originId:tm90.id}),dstK90=cloneTask(k90,true);
    dstK90.details=dstK90.details.slice(0,1);dstTm90.children=[dstK90];dstSc90.children=[dstTm90];b90.children=[dstSc90];
    const outSc90=mkNode(3,'既存課'),outTm90=mkNode(4,'既存係'),outK90=cloneTask(k90,true);
    outTm90.children=[outK90];outSc90.children=[outTm90];c90.children=[outSc90];d90.current=[a90];d90.revised=[b90,c90];
    const existingLink90={id:newObjectId(),relation:'coverage',fromId:tm90.id,toId:outTm90.id,color:''};
    d90.links=[existingLink90];setState(d90);
    const dp90=planSectionDepartmentTransfer(state,sc90.id,b90.id);
    assert(dp90&&same(dp90.next.links[0],existingLink90)&&dp90.next.links.some(l=>l.fromId===k90.details[0].id&&l.toId===dstK90.details[0].id&&l.relation==='individual')&&dp90.next.revised[0].children[0].children[0].children[0].details.length===1&&outK90.details.every(v=>dp90.keep.includes(v.id)),'#90 分割済み詳細は既存移管先を保護し、残る詳細だけ個別リンク');
    const all90=JSON.parse(JSON.stringify(d90));all90.revised[0].children=[];
    assert(!planSectionDepartmentTransfer(all90,sc90.id,b90.id),'#90 全行が別課へ移管済みなら空の新規課を作らない');
    setState(reloadFixture(fixtures.sticky));
  }
  // #94-B 部分木の計画、保護、取消を同じ混在fixtureで確認する。
  {
    const d=defaultState(),c=mkNode(1,'旧局'),t=mkNode(1,'移管先局'),other=mkNode(1,'別局');
    const dept=mkNode(2,'移管部'),section=mkNode(3,'直轄課'),short=mkNode(4,'部直属係'),empty=mkNode(4,'空の係');
    const task=mkTask('=直轄業務'),details=mkTask('文書'),detail=mkDetail('受付'),former=mkTask('廃止業務','abolished');
    details.details=[detail];section.children=[details,empty];short.children=[former];dept.children=[task,section,short];c.children=[dept];
    const outsider=mkNode(3,'局直轄課'),copy=cloneTask(task,true),edited=cloneTask(task,true);
    edited.text='独自編集';outsider.children=[copy,edited];other.children=[outsider];
    const note={id:'note_94b_copy',targetId:copy.id,text:'整理対象の付箋',color:'yellow'};
    d.current=[c];d.revised=[other,t];d.notes=[note];setState(d);
    const initial=JSON.stringify(state),snap=()=>JSON.stringify([state,undoStack,redoStack,lastSnap,localStorage.getItem(STORE_KEY)]);
    const saved=snap(),I=buildIndex(),from=dragSource(I,'node',dept.id,[]),plan=planOrganizationTransfer(state,dept.id,t.id);
    const P=buildIndex(plan.next),target=plan.next.revised[1].children[0],targetSection=target.children[1];
    assert(dropPlan(I,from,'node',t.id)?.type==='organizationTransfer'&&
      !dropPlan(I,dragSource(I,'node',c.id,[]),'node',t.id)&&!dropPlan(I,dragSource(I,'node',t.id,[]),'node',c.id),
      '#94-B 部→局を許可し、局全体と逆方向は拒否');
    assert(plan&&JSON.stringify(state)===initial&&target.originId===dept.id&&
      same(target.children.map(n=>n.originId),[task.id,section.id])&&targetSection.children[0].details[0].originId===detail.id&&
      targetSection.children[1].originId===empty.id&&P.get(copy.id).parentId===outsider.id,
      '#94-B 混在部分木、直轄業務・詳細・空組織、保存順と廃止除外');
    const fault=reloadFixture(d),bad=mkNode(2,'移管部','new');fault.revised[1].children.push(bad);
    assert(!planOrganizationTransfer(fault,dept.id,t.id),'#94-B 競合する新設指定を複製で迂回しない');
    const interrupted=reloadFixture(d),existing=Object.assign(mkNode(2,'部の既存コピー'),{originId:dept.id});
    existing.children=['甲','乙'].map(label=>Object.assign(mkNode(4,label),{originId:empty.id}));
    interrupted.revised[1].children=[existing];const untouched=JSON.stringify(interrupted);
    assert(!planOrganizationTransfer(interrupted,dept.id,t.id)&&JSON.stringify(interrupted)===untouched,
      '#94-B 直轄業務の計画後に下位組織の対応が競合しても元の図に反映しない');
    const first=planOrganizationTransfer(d,section.id,t.id),second=planOrganizationTransfer(d,empty.id,dept.id);
    assert(first?.next.revised[1].children[0].originId===section.id&&!second,'#94-B 課→局を許可し、現行側を移管先にしない');
    const third=planOrganizationTransfer(plan.next,empty.id,target.id),emptyCopy=targetSection.children[1];
    assert(third&&buildIndex(third.next).get(emptyCopy.id).parentId===target.id&&buildIndex(third.next).get(emptyCopy.id).layer===4,
      '#94-B 係→部で既存の係を実ID・レイヤーを保って移動');
    const local=planOrganizationMove(d,section.id,c.id,3);
    assert(local&&buildIndex(local.next).get(section.id).parentId===c.id&&buildIndex(local.next).get(detail.id).parentId===details.id,
      '#94-B 同じ側で組織の実IDと配下を保って所属変更');
    assert(!planOrganizationMove(d,section.id,empty.id,4)&&!planOrganizationMove(d,dept.id,c.id,3)&&
      organizationLayers(I.get(c.id),dept).join()==='2','#94-B 子孫循環と直接子との同レイヤーを拒否');
    const oldChoice=requestChoice;
    try{
      let step=0;
      requestChoice=(spec,done)=>{
        step++;assert(snap()===saved,'#94-B 確認中は図・履歴・自動保存が不変');
        if(step===1)return done('apply');
        assert(spec.safe==='cancel'&&spec.items.some(v=>v.includes(note.text))&&spec.items.every(v=>!v.includes(edited.text)),
          '#94-B 整理対象の付箋を明示し、編集済みコピーを除外');
        return done(spec.safe);
      };
      performOrganizationPlacement(dept.id,t.id);
      assert(step===2&&snap()===saved,'#94-B 二段目の取消は無変更');
      requestChoice=(spec,done)=>{const different=reloadFixture(d);different.meta.title='先行変更';setState(different);const newer=snap();
        done('apply');assert(snap()===newer,'#94-B 古い計画の確定を拒否');};
      performOrganizationPlacement(dept.id,t.id);
      setState(reloadFixture(d));
      requestChoice=(spec,done)=>done(spec.safe==='cancel'&&spec.choices.some(c=>c.id==='delete')?'delete':'apply');
      performOrganizationPlacement(dept.id,t.id);
      assert(undoStack.length===1&&!buildIndex().has(copy.id)&&buildIndex().has(edited.id)&&!state.notes.length,
        '#94-B 整理と所属移管を一度で確定');
      const done=JSON.stringify(state);undo();assert(JSON.stringify(state)===initial,'#94-B 一括処理をUndo');
      redo();assert(JSON.stringify(state)===done&&same(parseSavedJson(done),state),'#94-B 一括処理をRedoしschema7保存を再開');
    }finally{requestChoice=oldChoice;}
    const shifted=reloadFixture(d),newParent=mkNode(1,'受入局'),b=mkNode(1,'改名済み対応部','renamed');
    b.originId=dept.id;b.prevName=dept.name;shifted.revised.push(newParent,b);
    const required=planOrganizationTransfer(shifted,dept.id,newParent.id);
    assert(same(required.layers,[2])&&required.preferred===1&&!planOrganizationTransfer(shifted,dept.id,newParent.id,3),
      '#94-B 別レイヤーの既存コピーは有効な変更候補の選択が必要');
    const movedPlan=planOrganizationTransfer(shifted,dept.id,newParent.id,2),next=buildIndex(movedPlan.next);
    assert(next.get(b.id).parentId===newParent.id&&next.get(b.id).node.name===b.name&&next.get(b.id).layer===2,
      '#94-B 明示選択後も改名済みの既存コピーIDを維持');
  }

  // #94-B 独立レビューP1。先に空組織をつなぎ、後から両側に業務を登録する。
  {
    const d=defaultState(),c=mkNode(1,'現行局'),old=mkNode(1,'旧所属局'),to=mkNode(1,'受入局');
    const dept=mkNode(2,'現行部'),copy=mkNode(2,'対応部'),a=mkNode(3,'現行課A'),b=mkNode(3,'独自名の課B','renamed');
    copy.originId=dept.id;b.prevName='改正後の旧名称';b.note='改正後の注釈';
    dept.children=[a];copy.children=[b];c.children=[dept];old.children=[copy];d.current=[c];d.revised=[old,to];
    assert(addTransition(d,a.id,b.id,'organization'),'#94-B P1 空の課を明示対応');
    const aw=mkTask('同名の業務'),bw=mkTask('同名の業務');a.children=[aw];b.children=[bw];
    const note={id:newObjectId(d),targetId:b.id,text:'既存の付箋',color:'yellow'};d.notes=[note];
    setState(d);
    const initial=JSON.stringify(state),snap=()=>JSON.stringify([state,undoStack,redoStack,lastSnap,localStorage.getItem(STORE_KEY)]);
    const before=snap(),whole=planOrganizationTransfer(state,dept.id,to.id),direct=planOrganizationTransfer(state,a.id,to.id);
    const wholeCopy=whole?.next.revised[1].children.find(n=>n.id===copy.id),directChildren=direct?.next.revised[1].children;
    assert(wholeCopy?.children.length===1&&same(wholeCopy.children[0],b)&&directChildren?.length===1&&same(directChildren[0],b)&&
      !buildIndex(direct.next).get(copy.id).node.children.length,
      '#94-B P1 部→局と課→局で課Bを再利用（部配下: '+wholeCopy?.children.map(n=>n.name).join('、')+' / 課単独: '+directChildren?.map(n=>n.name).join('、')+'）');
    for(const {next,moved} of [whole,direct]){
      const analysis=schema7Analyze(next),rows=schema7SummaryRows(next,analysis);
      const organization=analysis.rows.filter(r=>r.unit==='organization'&&r.fromId===a.id&&r.toId===b.id);
      assert(!moved.length&&same(next.links,d.links)&&same(next.notes,d.notes)&&analysis.leaks.includes(aw.id)&&analysis.orphans.includes(bw.id)&&
        organization.length===1&&rows.every(r=>r.length===14)&&rows.filter(r=>r[2]===a.name&&r[9]===b.name&&r[13]==='組織').length===1,
        '#94-B P1 改名・付箋・関係を保持し、同名業務の警告と組織1行を維持');
    }
    const oldChoice=requestChoice;
    try{
      requestChoice=(spec,done)=>{assert(spec.safe==='cancel'&&snap()===before,'#94-B P1 確認中は図・履歴・保存が不変');return done('cancel');};
      performOrganizationPlacement(dept.id,to.id);
      assert(snap()===before&&JSON.stringify(state)===initial,'#94-B P1 取消は無変更');
    }finally{requestChoice=oldChoice;}
    for(const conflict of ['split','merge','origin']){
      const variant=reloadFixture(d),I=buildIndex(variant),extra=mkNode(3,'別の課');
      if(conflict==='merge')I.get(dept.id).node.children.push(extra);
      else I.get(copy.id).node.children.push(extra);
      if(conflict==='origin')extra.originId=a.id;
      else variant.links.push({id:newObjectId(variant),relation:'organization',color:'',
        fromId:conflict==='split'?a.id:extra.id,toId:conflict==='split'?extra.id:b.id});
      schema7Validate(variant);
      const saved=JSON.stringify(variant);
      assert(!planOrganizationTransfer(variant,dept.id,to.id)&&!planOrganizationTransfer(variant,a.id,to.id)&&JSON.stringify(variant)===saved,
        '#94-B P1 複数の対応を持つ組織は複製せず中止 '+conflict);
    }
  }

  // #65 編集パネルが生成するHTML属性を確認する。実際のクリック・アクセシビリティツリーは実ブラウザで確認する。
  {
    const originalCreate=document.createElement,originalText=document.createTextNode;
    const element=tag=>({tag,nodeType:1,attrs:{},children:[],style:{},setAttribute(k,v){this.attrs[k]=String(v);},append(c){this.children.push(c);},addEventListener(){}});
    document.createElement=element;document.createTextNode=text=>({nodeType:3,text});
    try{
      setState(reloadFixture(fixtures.sticky));
      const I=buildIndex(),team=[...I.values()].find(x=>x.kind==='node'&&x.layer===4&&x.node.children.length);
      const task=[...I.values()].find(x=>x.kind==='task'&&x.node.details.length);
      const detail=[...I.values()].find(x=>x.kind==='detail');
      const renamed=[...I.values()].find(x=>x.kind==='node'&&x.side==='revised');
      renamed.node.status='renamed';
      const before=JSON.stringify(state);
      const panels=[panelHeader(),panelNode(renamed,I),panelNode(team,I),panelTask(task,I),panelTask(detail,I),panelNote(state.notes[0]),panelLink(state.links[0])];
      const nodes=items=>items.filter(Boolean).flatMap(e=>[e,...nodes(e.children||[])]);
      for(const panel of panels){
        const all=nodes(panel),ids=all.map(e=>e.attrs?.id).filter(Boolean),controls=all.filter(e=>['input','textarea','select'].includes(e.tag));
        assert(new Set(ids).size===ids.length&&controls.every(e=>e.attrs.id||e.attrs.name),'#65 パネル内のID重複・IDとnameのない入力なし');
        assert(all.filter(e=>e.tag==='label').every(e=>e.attrs.for?controls.some(c=>c.attrs.id===e.attrs.for):nodes(e.children).some(c=>controls.includes(c))),'#65 labelは入力欄に関連付く');
        assert(all.filter(e=>e.attrs?.role==='radiogroup').every(e=>all.some(l=>l.attrs?.id===e.attrs['aria-labelledby']&&l.className==='field-label')),'#65 選択肢グループは表示名と関連付く');
        assert(controls.filter(e=>e.attrs['data-task-input']||e.tag==='select').every(e=>e.attrs['aria-label']),'#65 業務・詳細一覧の入力と状態に名前がある');
      }
      const linkFields=nodes(panels[6]).filter(e=>e.className==='field');
      assert(linkFields.length===4&&linkFields.slice(0,3).every(e=>e.children[0].tag==='div'&&!e.children[0].attrs.for)&&linkFields[3].children[1].attrs.role==='radiogroup','#65 説明表示と色の選択肢を区別');
      const first=nodes(panels[1]),again=nodes(panelNode(renamed,I));
      assert(first.filter(e=>e.tag==='label'&&e.attrs.for).length===3&&again.filter(e=>e.tag==='label'&&e.attrs.for).every(e=>!first.some(a=>a.attrs?.id===e.attrs.for)),'#65 旧名称を含む再描画後の入力ID');
      assert(JSON.stringify(state)===before,'#65 パネル生成で保存データ不変');
    }finally{document.createElement=originalCreate;document.createTextNode=originalText;}
  }
  return report;
}
function execute(html,fixtures){
  const listeners={};
  const stub={addEventListener(){},querySelector(){return stub;},querySelectorAll(){return [];},classList:{add(){},remove(){},toggle(){},contains(){return false;}},style:{setProperty(k,v){this[k]=v;},removeProperty(k){delete this[k];}},dataset:{},setAttribute(){},removeAttribute(){},getBoundingClientRect(){return {left:0,top:0,right:0,bottom:0,width:0,height:0};},append(){},focus(){},select(){},getContext(){return {font:'',measureText(t){const fs=Number(this.font.match(/[\d.]+(?=px)/)?.[0]||12.5);return {width:[...String(t)].reduce((w,c)=>w+fs*(c.charCodeAt(0)>255?1:0.6),0)};}};}};
  const captures=new Set(),classes=new Set();
  const canvas={...stub,scrollLeft:0,scrollTop:0,
    classList:{add(...v){v.forEach(x=>classes.add(x));},remove(...v){v.forEach(x=>classes.delete(x));},contains(v){return classes.has(v);},toggle(v,on){if(on)classes.add(v);else classes.delete(v);}},
    setPointerCapture(id){captures.add(id);},hasPointerCapture(id){return captures.has(id);},releasePointerCapture(id){captures.delete(id);},
    addEventListener(name,fn){listeners['#canvasWrap:'+name]=fn;}
  };
  const projectDialog={...stub,open:false,showModal(){this.open=true;},close(){this.open=false;}};
  const doc={querySelector(sel){if(sel==='#newProjectDlg')return projectDialog;if(sel==='#canvasWrap')return canvas;if(sel==='#diagramHost')return {...stub,addEventListener(name,fn){listeners[sel+':'+name]=fn;}};return stub;},querySelectorAll(){return [];},createElement(){return stub;},createTextNode(){return stub;},addEventListener(name,fn){listeners['document:'+name]=fn;},body:stub};
  const cache=new Map(),storage={getItem(k){return cache.get(k)??null;},setItem(k,v){cache.set(k,v);},removeItem(k){cache.delete(k);}};
  const script=html.split('<script>')[1].split('</script>')[0];new Function(script);
  const code=script.split('/* ---------- 起動 ---------- */')[0]+'\nfunction reloadFixture(value){return parseSavedJson(JSON.stringify(value));}\n';
  const run=new Function('document','location','localStorage','window','confirm','fixtures','listeners','CSS','TextEncoder',code+'\nreturn ('+scenarios.toString()+')();');
  return run(doc,{pathname:'/test'},storage,{innerWidth:1280,innerHeight:900,addEventListener(name,fn){listeners['window:'+name]=fn;}},()=>true,fixtures,listeners,{escape:s=>String(s)},TextEncoder);
}
const fixtures=Object.fromEntries(Object.entries({city:'city-reorg',detail:'task-details',sticky:'sticky-notes',elbow:'elbow-arrows'}).map(([k,v])=>[k,JSON.parse(read('samples/sample-'+v+'.json'))]));
const results=execute(read('org-transition-maker.html'),fixtures);
for(const result of results)console.log('OK '+result);
console.log(results.length+'項目成功');
