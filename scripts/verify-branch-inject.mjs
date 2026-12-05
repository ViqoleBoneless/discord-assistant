import assert from 'node:assert/strict';
import {resolve} from 'node:path';import {pathToFileURL} from 'node:url';
import {revealTool} from './ui-navigation.mjs';
const {default:puppeteer}=await import(pathToFileURL(process.env.STUDIO_PUPPETEER).href);
const browser=await puppeteer.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});
try{
 const p=await browser.newPage(),errors=[];p.on('pageerror',e=>errors.push(e.message));await p.setRequestInterception(true);p.on('request',r=>/^https?:/.test(r.url())?r.abort():r.continue());
 await p.evaluateOnNewDocument(()=>{
  window.isTauri=true;window.requests=[];window.executed=0;window.mods={stable:'Tespit edilmedi',ptb:'Tespit edilmedi',canary:'Tespit edilmedi'};window.sources={vencord:true,equicord:true};
  window.__TAURI_INTERNALS__={invoke:async(cmd,args={})=>{
   if(['library','vault_list','vencord_profiles','client_inventory','source_history'].includes(cmd))return [];
   if(cmd==='source_clients')return ['stable','ptb','canary'].map(id=>({id,installed:true,modification:window.mods[id]}));
   if(cmd==='source_workspace')return {root:'C:/Fixture/Desktop/'+args.variant,userplugins:'C:/Fixture/Desktop/'+args.variant+'/src/userplugins',exists:window.sources[args.variant],valid:window.sources[args.variant],git:true,node:true,pnpm:true};
   if(cmd==='vencord_view')return {exists:false,root:'C:/Fixture',plugins:[],themes:[],links:[],backups:[]};
   if(cmd==='source_prepare'){window.requests.push(args.request);window.current=args.request;return {ticket:'fixture',...args.request,hash:'a'.repeat(64),commands:[args.request.action==='inject_branch'?'pnpm inject -branch '+args.request.channel:'git clone'],plugins:[],files:0,bytes:0,script:'node scripts/runInstaller.mjs -- --install'};}
   if(cmd==='source_execute'){window.executed++;return 'fixture';}
   if(cmd==='source_status'){window.mods[window.current.channel]=window.current.variant==='equicord'?'Equicord':'Vencord';return {id:'fixture',...window.current,state:'succeeded',phase:'Bitti',message:'Inject edildi',artifacts:[],logs:[]};}
   throw Error('Unexpected '+cmd);
  }};
 });
 const click=async text=>{await revealTool(p,text);await p.waitForFunction(t=>[...document.querySelectorAll('button')].some(b=>b.offsetWidth&&!b.disabled&&b.textContent.trim()===t),{},text);await p.evaluate(t=>[...document.querySelectorAll('button')].find(b=>b.offsetWidth&&!b.disabled&&b.textContent.trim()===t).click(),text);};
 const open=async()=>{await p.goto(pathToFileURL(resolve('DiscordAsistan.html')).href);await click('Hesap bağlamadan devam et');await click('Vencord Studio');await click('Kurulum ve bakım');await p.waitForSelector('.sourceBuild.setup .sourceWorkspace select');};
 await p.setViewport({width:1200,height:900});
 for(const variant of ['equicord','vencord'])for(const branch of ['stable','ptb','canary']){
  await open();const selects=await p.$$('.sourceBuild.setup .sourceWorkspace select');await selects[0].select(branch);await selects[1].select(variant);
  await p.click('.sourceBuild.setup .checkLabel input');
  const label=({stable:'Stable',ptb:'PTB',canary:'Canary'})[branch]+'’ye inject et';
  await p.waitForFunction(text=>[...document.querySelectorAll('button')].some(b=>b.offsetWidth&&!b.disabled&&b.textContent===text),{},label);
  assert.equal(await p.evaluate(()=>window.requests.length),0,'Ready-source setup never prepares a clone or build automatically');
  await click(label);await p.waitForSelector('dialog[open]');
  const req=await p.evaluate(()=>window.requests.at(-1));assert.equal(req.action,'inject_branch');assert.equal(req.variant,variant);assert.equal(req.channel,branch);assert.equal(req.root,'C:/Fixture/Desktop/'+variant);
  assert.match(await p.$eval('dialog[open]',e=>e.textContent),new RegExp('pnpm inject -branch '+branch));
  await click('Vazgeç');assert.equal(await p.evaluate(()=>window.executed),0);
  if(variant==='equicord'&&branch==='stable'){await p.evaluate(async()=>{await document.fonts.ready;await Promise.all(document.getAnimations().filter(a=>a.effect.getTiming().iterations!==Infinity).map(a=>a.finished.catch(()=>{})));});await p.screenshot({path:'qa-results/Mevcut-Kaynak-Inject-2.28.png'});}
  await click(label);await p.waitForSelector('dialog[open] input');await p.type('dialog[open] input','ONAYLA');await click('Onaylanan işlemi uygula');await p.waitForFunction(()=>document.querySelector('dialog[open] [role=status]')?.textContent.includes('Inject edildi'));
  assert.equal(await p.evaluate(()=>window.executed),1);await click('Kapat');
  await p.waitForFunction(branch=>document.querySelector('.sourceBuild.setup select option[value='+branch+']').textContent.includes(window.mods[branch]),{},branch);
 }
 await open();await p.evaluate(()=>window.sources.equicord=false);const selects=await p.$$('.sourceBuild.setup .sourceWorkspace select');await selects[1].select('equicord');await click('Custom Vencord Kurulumunu başlat');await p.waitForSelector('dialog[open]');assert.equal(await p.evaluate(()=>window.requests.at(-1).action),'setup');await click('Vazgeç');
 await p.setViewport({width:760,height:580});assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=760));assert.deepEqual(errors,[]);
 console.log('PASS six existing-source inject combinations, exact branch/root/mod routing, no automatic clone/build, cancel zero executions, confirmed inject once, refreshed detection, missing-source setup fallback and 760px layout. All commands mocked.');
}finally{await browser.close();}
