import assert from 'node:assert/strict';
import {resolve} from 'node:path';import {pathToFileURL} from 'node:url';
import {revealTool} from './ui-navigation.mjs';
const {default:puppeteer}=await import(pathToFileURL(process.env.STUDIO_PUPPETEER).href);
const browser=await puppeteer.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});
try {
 const p=await browser.newPage(),errors=[];p.on('pageerror',e=>errors.push(e.message));await p.setRequestInterception(true);p.on('request',r=>/^https?:/.test(r.url())?r.abort():r.continue());
 await p.evaluateOnNewDocument(()=>{
  window.isTauri=true;window.writes=[];window.reads=[];
  window.__TAURI_INTERNALS__={invoke:async(cmd,args={})=>{
   if(['library','vault_list'].includes(cmd))return [];
   if(cmd!=='native_request')throw Error('Unexpected '+cmd);
   const r=args.request,path=new URL(r.url).pathname.replace('/api/v10','');
   const json=body=>({status:200,headers:{},body:JSON.stringify(body)});
   if(r.method!=='GET'){
    window.writes.push({path,body:JSON.parse(r.body||'{}'),method:r.method});
    if(path==='/users/@me/channels'&&r.method==='POST')return json({id:'103',type:1,recipients:[{id:'403',username:'ClosedDM'}]});
    throw Error('Unexpected mutation '+path);
   }
   window.reads.push(path);
   if(path==='/users/@me')return json({id:'300',username:'Me'});
   if(path==='/users/@me/guilds')return json([]);
   if(path==='/users/@me/relationships')return json([{id:'401',type:1,user:{id:'401',username:'Friend'}},{id:'402',type:2,user:{id:'402',username:'Blocked'}}]);
   if(path==='/users/@me/channels')return json([{id:'100',type:1,recipients:[{id:'401',username:'Friend'}]},{id:'102',type:1,recipients:[{id:'402',username:'Blocked'}]}]);
   if(['/channels/102/messages','/channels/103/messages'].includes(path))return json([{id:'202',channel_id:path.split('/')[2],pinned:false,timestamp:'2026-11-08T10:00:00Z',content:'Own message',author:{id:'300',username:'Me'}},{id:'201',channel_id:path.split('/')[2],pinned:false,timestamp:'2026-11-08T09:00:00Z',content:'Other message',author:{id:'402',username:'Other'}}]);
   throw Error('Unexpected path '+path);
  }};
 });
 const click=async label=>{await revealTool(p,label);await p.waitForFunction(t=>[...document.querySelectorAll('button')].some(b=>b.offsetWidth&&!b.disabled&&(b.textContent.trim()===t||b.getAttribute('aria-label')===t)),{},label);await p.evaluate(t=>[...document.querySelectorAll('button')].find(b=>b.offsetWidth&&!b.disabled&&(b.textContent.trim()===t||b.getAttribute('aria-label')===t)).click(),label);};
 const input='input[aria-label="DM temizlenecek Discord kullanıcı ID’si"]';
 const enter=async value=>{await p.$eval(input,e=>e.value='');await p.type(input,value);};
 const preview=async()=>{await click('Geçmişi oku');await p.waitForSelector('.friendMessages .cleaner');await click('Silmeyi incele');await p.waitForSelector('dialog[open] .cleanPreview .message');assert.deepEqual(await p.$$eval('dialog[open] .cleanPreview .message p',rows=>rows.map(e=>e.textContent)),['Own message']);assert.equal(await p.$eval('dialog[open] .deliveryFoot .primary',e=>e.disabled),true);await click('Temizleme penceresini kapat');await click('Kişi seçimine dön');};
 await p.setViewport({width:1200,height:900});await p.goto(pathToFileURL(resolve('DiscordAsistan.html')).href);await p.type('#loginToken','fixture-only');await click('Giriş yap');await click('DM ve Arkadaşlar');await p.waitForSelector('.friendRecipients .entityRow');
 assert.equal(await p.$$('.friendRecipients .entityRow').then(rows=>rows.length),1);
 const before=await p.evaluate(()=>window.reads.length);await enter('invalid');await click('ID ile DM’yi bul');await p.waitForFunction(()=>document.querySelector('.dmIdLookup [role=status]')?.textContent.includes('Geçerli'));assert.equal(await p.evaluate(()=>window.reads.length),before);
 await enter('402');await click('ID ile DM’yi bul');await p.waitForFunction(()=>document.querySelector('.friendMessages')?.textContent.includes('Discord kullanıcı ID’si: 402'));assert.deepEqual(await p.evaluate(()=>window.writes),[]);await preview();
 await enter('403');await p.evaluate(async()=>{await document.fonts.ready;await Promise.all(document.getAnimations().filter(a=>a.effect.getTiming().iterations!==Infinity).map(a=>a.finished.catch(()=>{})));});await p.screenshot({path:'qa-results/DM-ID-Temizleyici-2.26.png'});
 await click('ID ile DM’yi bul');await p.waitForFunction(()=>document.querySelector('.friendMessages')?.textContent.includes('Discord kullanıcı ID’si: 403'));await preview();
 assert.deepEqual(await p.evaluate(()=>window.writes),[{path:'/users/@me/channels',body:{recipient_id:'403'},method:'POST'}]);
 await p.setViewport({width:760,height:580});assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=760));await p.evaluate(()=>document.documentElement.dataset.theme='dark');await p.screenshot({path:'qa-results/DM-ID-Temizleyici-2.26-Dark.png'});
 assert.deepEqual(errors,[]);console.log('PASS inline ID validation, blocked nonfriend DM reuse, closed nonfriend DM lookup, verified recipient ID, seed channel works before list refresh, own-message-only preview and cancel with no message deletion, relationship changes or sends; dark/light 760px layout. Fake services only.');
}finally{await browser.close();}
