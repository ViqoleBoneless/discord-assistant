import assert from 'node:assert/strict';
import {resolve} from 'node:path';import {pathToFileURL} from 'node:url';
import {revealTool} from './ui-navigation.mjs';
const {default:puppeteer}=await import(pathToFileURL(process.env.STUDIO_PUPPETEER).href);
const browser=await puppeteer.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});
try{
 const p=await browser.newPage(),errors=[];p.on('pageerror',e=>errors.push(e.message));await p.setRequestInterception(true);p.on('request',r=>/^https?:/.test(r.url())?r.abort():r.continue());
 await p.evaluateOnNewDocument(()=>{window.isTauri=true;window.executed=0;window.requests=[];window.__TAURI_INTERNALS__={invoke:async(cmd,args={})=>{
 if(['library','vault_list','vencord_profiles','client_inventory','source_history'].includes(cmd))return [];
 if(cmd==='source_clients')return [{id:'stable',installed:true,modification:'Vencord'},{id:'ptb',installed:true,modification:'Equicord'},{id:'canary',installed:false,modification:'Tespit edilmedi'}];
 if(cmd==='source_workspace')return {root:'C:/Fixture/Desktop/'+args.variant,userplugins:'C:/Fixture/src/userplugins',exists:window.executed>0,valid:window.executed>0,git:true,node:true,pnpm:true};
 if(cmd==='vencord_view')return {exists:false,root:'C:/Fixture',plugins:[],themes:[],links:[],backups:[]};
 if(cmd==='source_prepare'){window.requests.push(args.request);return {ticket:'fixture',root:args.request.root,variant:args.request.variant,action:args.request.action,hash:'a'.repeat(64),commands:['git clone','src/userplugins','pnpm install','pnpm build --dev','apply '+args.request.channel],plugins:[],files:0,bytes:0,script:''};}
 if(cmd==='source_execute'){window.executed++;return 'fixture';}
 if(cmd==='source_status')return {id:'fixture',root:'C:/Fixture',variant:'equicord',action:'setup',state:'succeeded',phase:'Tamamlandı',message:'Özel kaynak hazır',artifacts:[],logs:[]};
 throw Error('Unexpected fixture '+cmd);
 }}});
 const click=async t=>{await revealTool(p,t);await p.waitForFunction(t=>[...document.querySelectorAll('button')].some(b=>b.offsetWidth&&!b.disabled&&b.textContent.trim()===t),{},t);await p.evaluate(t=>[...document.querySelectorAll('button')].find(b=>b.offsetWidth&&!b.disabled&&b.textContent.trim()===t).click(),t);};
 await p.setViewport({width:1200,height:900});await p.goto(pathToFileURL(resolve('DiscordAsistan.html')).href);await click('Hesap bağlamadan devam et');await click('Vencord Studio');await click('Kurulum ve bakım');
 await p.waitForSelector('.sourceWorkspace>label:first-child option[value=ptb]');
 const selects=await p.$$('.sourceWorkspace>label select');await selects[0].select('ptb');
 await p.waitForFunction(()=>document.querySelector('.sourceWorkspace>label:nth-child(2) select').value==='equicord');
 assert.equal(await p.$$eval('.sourceWorkspace>label:first-child option',xs=>xs.some(x=>x.value==='canary')),false);
 await click('Custom Vencord Kurulumunu başlat');await p.waitForSelector('dialog[open]');assert.equal(await p.evaluate(()=>window.requests.at(-1).channel),'ptb');assert.equal(await p.evaluate(()=>window.requests.at(-1).variant),'equicord');assert.equal(await p.evaluate(()=>window.requests.at(-1).action),'setup');
 await click('Vazgeç');assert.equal(await p.evaluate(()=>window.executed),0);
 await click('Custom Vencord Kurulumunu başlat');await p.waitForSelector('dialog[open] input');await p.type('dialog[open] input','ONAYLA');await click('Onaylanan işlemi uygula');await p.waitForFunction(()=>window.executed===1);await p.waitForFunction(()=>document.querySelector('dialog[open] [role=status]').textContent.includes('hazır'));await click('Kapat');
 await click('Özel derleme');await p.waitForSelector('.sourceBuild.manage');await click('Yeni eklenti kur');assert.ok(await p.$('.pluginCatalog'));
 assert.ok(await p.evaluate(()=>document.querySelector('.sourceBuild').textContent.includes('GitHub deposundan özel eklenti al')));
 await click('Kaynağı derle');await click('Kaynak işlemini incele');await p.waitForSelector('dialog[open]');assert.equal(await p.evaluate(()=>window.requests.at(-1).action),'build');assert.equal(await p.evaluate(()=>window.requests.at(-1).channel),'ptb');await click('Vazgeç');
 await p.screenshot({path:'QA-2.16-Custom-Derleme.png'});assert.deepEqual(errors,[]);console.log('PASS installed Discord filter, detected mod selection, PTB/Equicord setup plan, cancel with zero execution, reviewed setup, refreshed source, plugin catalog/GitHub preservation and build target. Mock services only.');
}finally{await browser.close();}
