import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';
import ts from 'typescript';
import {loginPluginSource} from '../src/login-plugin-source.ts';
import {readOnlineMembers} from '../src/online-recipients.ts';
const settle=()=>new Promise(resolve=>setImmediate(resolve));
const nonce='a'.repeat(64);
const health=(extra={})=>({ok:true,json:async()=>({app:'DiscordAsistan',version:2,nonce,prompt:true,waiting:true,client:'stable',...extra})});
function fixture(fetch,hostname='discord.com',failFirstModal=false,guardEnabled=false,memberFetch=async()=>({status:404})){
  const calls=[],toasts=[],modals=[],timers=new Map();let reads=0,sequence=0;
  const listeners=new Map(),captures=[];
  class Element {
    constructor(anchor){this.anchor=anchor;}
    closest(){return this.anchor;}
  }
  const jsx=(type,props)=>({type,props});
  const common={
    AuthenticationStore:{getToken(){reads++;return 'fixture-only-token';}},showToast:t=>toasts.push(t),ConfirmModal:'modal',
    openModal(render){if(failFirstModal){failFirstModal=false;throw Error('Webpack not ready');}const key='modal-'+modals.length;const element=render({onClose:()=>common.closeModal(key)});modals.push({key,props:element.props,closed:false});return key;},
    closeModal(key){const modal=modals.find(m=>m.key===key);if(modal&&!modal.closed){modal.closed=true;modal.props.onCloseCallback?.();}}
  };
  const module={exports:{}};
  const require=name=>{
    if(name==='@webpack/common')return common;
    if(name==='@utils/types')return {default:p=>p};
    if(name==='@utils/discord')return {getIntlMessage:()=> 'Herunterladen'};
    if(name==='@components/ErrorBoundary')return {default:{wrap:f=>f}};
    if(name==='react/jsx-runtime')return {jsx,jsxs:jsx};
    return {Button:'button',Paragraph:'p'};
  };
  vm.runInNewContext(ts.transpileModule(loginPluginSource,{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX}}).outputText,{
    module,exports:module.exports,require,AbortController,Element,URL,crypto,TextEncoder,TextDecoder,atob,btoa,location:{hostname},document:{addEventListener:(name,fn)=>listeners.set(name,fn),removeEventListener:name=>listeners.delete(name)},
    VencordNative:{pluginHelpers:{DiscordAsistanLogin:{downloadGuardPulse:async()=>({enabled:guardEnabled,error:''}),downloadGuardStop(){},downloadGuardCapture:async url=>captures.push(url),bridgeRequest:async(path,body)=>{
      const url='http://127.0.0.1:48231'+path, options=body===undefined?{}:{method:'POST',body};
      if(path!=='/online-members') calls.push({url,options});
      const result=await (path==='/online-members'?memberFetch:fetch)(url,options);
      return {status:result.status??(result.ok?200:503),body:result.raw??(result.json?JSON.stringify(await result.json()):'{}')};
    }}}},
    setTimeout(fn,delay){const id=++sequence;timers.set(id,{fn,delay});return id;},clearTimeout:id=>timers.delete(id),
    fetch:async(url,options)=>{calls.push({url,options});return fetch(url,options);}
  });
  const plugin=module.exports.default;
  return {plugin,calls,toasts,modals,timers,captures,common,reads:()=>reads,
    clickAttachment(href,attributes={},options={}){
      const anchor={href,hasAttribute:name=>Object.hasOwn(attributes,name),getAttribute:name=>attributes[name]??null};
      let prevented=false,stopped=false;
      listeners.get('click')?.({button:0,...options,target:new Element(anchor),preventDefault(){prevented=true;},stopImmediatePropagation(){stopped=true;}});
      return {prevented,stopped};
    },
    async start(){plugin.start();await settle();},
    async tick(){const due=[...timers].filter(([,t])=>t.delay===1500);assert.ok(due.length,'Watchers schedule the next check');for(const [id,timer] of due){timers.delete(id);timer.fn();}await settle();},
    async transfer(){plugin.settingsAboutComponent().props.children.find(c=>c.type==='button').props.onClick();await settle();},
    async confirm(){modals.at(-1).props.onConfirm();await settle();},
    async decline(){common.closeModal(modals.at(-1).key);await settle();}
  };
}

test('Toplu DM isteği Discord eklentisinden çevrim içi üyeleri şifreli yerel bağlantıyla alır', async()=>{
  const account='100000000000000001', guild='100000000000000002', channel='100000000000000003';
  const online='100000000000000004', offline='100000000000000005', bot='100000000000000006';
  let pending, complete, selectedGuild='other';
  const f=fixture(async()=>({status:404}),'discord.com',false,false,async (url,options)=>{
    assert.ok(url.endsWith('/online-members'));
    if(options.method==='POST'){complete(options.body);return {status:202};}
    return {status:200,raw:pending};
  });
  Object.assign(f.common,{
    GuildStore:{getGuild:id=>id===guild?{id}:null},
    SelectedGuildStore:{getGuildId:()=>selectedGuild},
    NavigationRouter:{transitionToGuild:id=>{selectedGuild=id;}},
    SelectedChannelStore:{getChannelId:()=>channel},
    ChannelMemberStore:{getProps:(guildId,channelId)=>{
      assert.equal(guildId,guild);
      assert.equal(channelId,channel);
      return {rows:[null,{type:'GROUP'},{user:{id:online}},{userId:offline},{member:{userId:bot}},{userId:account}]};
    }},
    PresenceStore:{getStatus:id=>id===offline?'offline':'idle'},
    UserStore:{getCurrentUser:()=>({id:account}),getUser:id=>({id,username:'member',bot:id===bot})}
  });
  globalThis.isTauri=true;
  globalThis.window={__TAURI_INTERNALS__:{invoke:(command,{request})=>{
    assert.equal(command,'plugin_online_members');
    assert.ok(!request.includes(guild));
    pending=request;
    return new Promise(resolve=>{complete=resolve;void f.start();});
  }}};
  try {
    const result=await readOnlineMembers('fixture-only-token',account,guild,new AbortController().signal);
    assert.equal(selectedGuild,guild);
    assert.deepEqual(result.rows.map(row=>row.id),[online]);
    assert.equal(f.reads(),1);
  } finally {
    f.plugin.stop();
    delete globalThis.isTauri;
    delete globalThis.window;
  }
});

test('Image previews and open-original links stay clickable, only explicit download controls are captured',async()=>{
  const f=fixture(async()=>({status:404}),'discord.com',false,true);
  await f.start();
  const image='https://cdn.discordapp.com/attachments/1/2/image.png?ex=abc&hm=def';
  for(const attributes of [{},{'aria-label':'Open original'},{title:'Resmi büyüt'}]){
    assert.deepEqual(f.clickAttachment(image,attributes),{prevented:false,stopped:false});
  }
  assert.equal(f.clickAttachment(image,{download:''},{ctrlKey:true}).prevented,false);
  assert.equal(f.clickAttachment('https://example.com/attachments/1/2/image.png',{download:''}).prevented,false);
  assert.deepEqual(f.captures,[]);
  for(const attributes of [{download:''},{'aria-label':'İndir'},{title:'Herunterladen'}]){
    assert.deepEqual(f.clickAttachment(image,attributes),{prevented:true,stopped:true});
  }
  assert.deepEqual(f.captures,[image,image,image]);
  f.plugin.stop();
  assert.equal(f.clickAttachment(image,{download:''}).prevented,false);
});

test('Discord native image and file save methods ask Studio before opening their own dialog',async()=>{
  const f=fixture(async()=>({status:404}),'discord.com',false,true);
  await f.start();
  const originals=[];
  let source=`({async saveImage(e,t,n){return originalSave(e,t,n)},async saveFile(e,t){return originalSave(e,t)}})`;
  for(const {replacement:{match,replace}} of f.plugin.patches){
    const pattern=new RegExp(match.source.replaceAll('\\i','[A-Za-z_$][\\w$]*'));
    assert.match(source,pattern);
    source=source.replace(pattern,replace.replaceAll('$self','plugin'));
  }
  const nativeSave=vm.runInNewContext(source,{plugin:f.plugin,originalSave:(...args)=>{originals.push(args);return 'original';}});
  const image='https://media.discordapp.net/attachments/1/2/image.png?ex=abc&hm=def&format=webp';
  assert.equal(await nativeSave.saveImage(image,'image/webp'), 'canceled');
  assert.equal(await nativeSave.saveFile(image,'image.webp'), null);
  assert.deepEqual(f.captures,[image,image]);
  assert.deepEqual(originals,[]);
  for(const url of ['https://example.com/image.png','https://cdn.discordapp.com/avatars/1/image.png','blob:https://discord.com/image']){
    assert.equal(await nativeSave.saveImage(url,'image/png'),'original');
  }
  f.plugin.stop();
  assert.equal(await nativeSave.saveImage(image,'image/webp'),'original');
  assert.equal(originals.length,4);
});

test('Dağıtılan ve kurulan giriş eklentisi aynı kaynaktır',async()=>{
  assert.equal(loginPluginSource,await readFile(new URL('../public/plugins/DiscordAsistanLogin/index.tsx',import.meta.url),'utf8'));
});
test('Algılama oturumu okumaz; yalnız onaydan sonra aktarılır ve aynı istek tekrar sorulmaz',async()=>{
  const f=fixture(async url=>url.endsWith('/health')?health():{status:202});
  await f.start();assert.equal(f.reads(),0);assert.equal(f.modals.length,1);
  assert.equal(f.modals[0].props.confirmText,'Giriş yap');assert.equal(f.modals[0].props.cancelText,'Hayır');
  await f.tick();assert.equal(f.modals.length,1);assert.equal(f.reads(),0);
  await f.confirm();assert.equal(f.reads(),1);assert.ok(f.modals[0].closed);
  const writes=f.calls.filter(c=>c.options?.method==='POST');assert.equal(writes.length,1);
  assert.deepEqual(JSON.parse(writes[0].options.body),{token:'fixture-only-token',nonce,automatic:false});
  assert.ok(f.calls.every(c=>c.url.startsWith('http://127.0.0.1:48231/')));
  assert.ok(!JSON.stringify(f.toasts).includes('fixture-only-token'));
  f.plugin.stop();assert.equal(f.timers.size,0);
});
test('Hayır veya pencereyi kapatma oturumu okumadan isteği reddeder; yeni bağlantı tekrar sorulur',async()=>{
  let current=nonce;
  const f=fixture(async url=>url.endsWith('/health')?health({nonce:current}):{status:202});
  await f.start();await f.decline();assert.equal(f.reads(),0);
  assert.deepEqual(JSON.parse(f.calls.at(-1).options.body),{nonce,automatic:false});
  assert.ok(f.calls.at(-1).url.endsWith('/decline'));
  await f.tick();assert.equal(f.modals.length,1);
  current='b'.repeat(64);await f.tick();assert.equal(f.modals.length,2);f.plugin.stop();
});
test('İptal ve süre dolması açık modalı kapatır; eski onay yeni oturumu aktaramaz',async()=>{
  let pairing=health();const f=fixture(async()=>pairing);
  await f.start();const confirm=f.modals[0].props.onConfirm;
  pairing={ok:false};await f.tick();assert.ok(f.modals[0].closed);
  confirm();await settle();assert.equal(f.reads(),0);
  assert.equal(f.calls.filter(c=>c.options?.method==='POST').length,0);f.plugin.stop();
  let current=nonce;const g=fixture(async()=>health({nonce:current}));await g.start();
  current='b'.repeat(64);await g.confirm();assert.equal(g.reads(),0);g.plugin.stop();
});
test('Yalnız seçili Discord sürümü ve doğrulanmış Studio isteği modal açar',async()=>{
  for(const extra of [{client:'ptb'},{app:'other'},{nonce:'invalid'},{waiting:false},{prompt:false}]){
    const f=fixture(async()=>health(extra));await f.start();assert.equal(f.modals.length,0);assert.equal(f.reads(),0);f.plugin.stop();
  }
  const ptb=fixture(async()=>health({client:'ptb'}),'ptb.discord.com');await ptb.start();assert.equal(ptb.modals.length,1);ptb.plugin.stop();
});
test('Elle aktarım eski Studio ile çalışır; durdurma geç tamamlanan isteği etkisizleştirir',async()=>{
  const f=fixture(async url=>url.endsWith('/health')?health({nonce:'legacy'}):{status:202});await f.transfer();assert.equal(f.reads(),1);
  let release;const g=fixture(()=>new Promise(r=>{release=r}));
  const pending=g.transfer();g.plugin.stop();release(health());await pending;assert.equal(g.reads(),0);assert.equal(g.calls.length,1);
  let finish;const h=fixture(()=>new Promise(r=>{finish=r}));h.plugin.start();h.plugin.stop();finish(health());await settle();
  assert.equal(h.modals.length,0);assert.equal(h.timers.size,0);
});

test('Modal açılışı hazır değilse aynı nonce sonraki turda yeniden denenir',async()=>{
 const f=fixture(async()=>health(),'discord.com',true);
 await f.start();assert.equal(f.modals.length,0);assert.equal(f.reads(),0);
 await f.tick();assert.equal(f.modals.length,1);assert.equal(f.reads(),0);f.plugin.stop();
});

test('Geçici köprü kesintisinden sonra onay penceresi aynı istek için yeniden açılır',async()=>{
 let offline=false;
 const f=fixture(async()=>{if(offline)throw Error('connection reset');return health();});
 await f.start();assert.equal(f.modals.length,1);
 offline=true;await f.tick();assert.ok(f.modals[0].closed);
 offline=false;await f.tick();assert.equal(f.modals.length,2);assert.equal(f.reads(),0);
 await f.confirm();assert.equal(f.reads(),1);f.plugin.stop();
});
