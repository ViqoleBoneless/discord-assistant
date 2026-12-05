import assert from 'node:assert/strict';
import {resolve} from 'node:path';import {pathToFileURL} from 'node:url';
import {revealTool} from './ui-navigation.mjs';
const {default:puppeteer}=await import(pathToFileURL(process.env.STUDIO_PUPPETEER).href);
const browser=await puppeteer.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});
try{
 const p=await browser.newPage(),errors=[];p.on('pageerror',e=>errors.push(e.message));await p.setRequestInterception(true);p.on('request',r=>/^https?:/.test(r.url())?r.abort():r.continue());
 await p.evaluateOnNewDocument(()=>{
  window.isTauri=true;window.calls=[];window.template={format:'discord-assistant-template',version:1,name:'Saved community',source_guild_id:'100',roles:[{id:'100',name:'@everyone',permissions:'0',color:0,position:0}],channels:[{id:'101',name:'general',type:0,position:0,parent_id:null,permission_overwrites:[]}]};
  window.__TAURI_INTERNALS__={invoke:async(cmd,args={})=>{
   window.calls.push({cmd,args});if(['library','vault_list'].includes(cmd))return [];
   if(cmd==='template_list')return [{id:'a'.repeat(64),name:'Saved community',roles:1,channels:1,source:'studio',removable:true},{id:'b'.repeat(64),name:'V1 community',roles:1,channels:1,source:'v1',removable:false}];
   if(cmd==='template_open')return window.template;
   if(cmd==='native_request'){const r=args.request;if(r.method!=='GET')throw Error('No Discord writes allowed');return {status:200,headers:{},body:JSON.stringify(r.url.endsWith('/users/@me')?{id:'300',username:'Library test'}:r.url.includes('/users/@me/guilds')?[{id:'100',name:'Source'},{id:'200',name:'Target'}]:[])};}
   throw Error('Unexpected command '+cmd);
  }};
 });
 const click=async text=>{await revealTool(p,text);await p.waitForFunction(t=>[...document.querySelectorAll('button')].some(b=>b.offsetWidth&&!b.disabled&&b.textContent.trim()===t),{},text);await p.evaluate(t=>[...document.querySelectorAll('button')].find(b=>b.offsetWidth&&!b.disabled&&b.textContent.trim()===t).click(),text);};
 await p.setViewport({width:1200,height:900});await p.goto(pathToFileURL(resolve('DiscordAsistan.html')).href);
 await p.type('#loginToken','fixture-only');await click('Giriş yap');await click('Arşivler');await click('Şablon kütüphanesi');await p.waitForSelector('.templateLibrary .resourceRow');
 assert.equal(await p.$('[data-tool="Sunucu şablonları"]'),null);assert.equal(await p.$$('.templateLibrary .resourceRow').then(rows=>rows.length),2);
 await click('Şablonu incele');await p.waitForSelector('.templatePreview');assert.match(await p.$eval('.templatePreview',e=>e.textContent),/Saved community/);
 await p.evaluate(async()=>{await document.fonts.ready;await Promise.all(document.getAnimations().filter(a=>a.effect.getTiming().iterations!==Infinity).map(a=>a.finished.catch(()=>{})));});
 await p.screenshot({path:'qa-results/Sablon-Kutuphanesi-2.25.png'});
 await click('Kopyalayıcıda aç');await p.waitForSelector('.templateEditor');assert.match(await p.$eval('.templateStudio',e=>e.textContent),/Saved community/);
 await click('Kütüphaneden seç');await p.waitForSelector('.templateStudio .templateLibrary .resourceRow');await click('Bu şablonu seç');await p.waitForFunction(()=>!document.querySelector('.templateStudio .templateLibrary'));
 await p.evaluate(()=>window.dispatchEvent(new CustomEvent('studio-task-navigation',{detail:{page:'Discord',view:'Sunucu şablonları'}})));
 await p.waitForSelector('.content:not([hidden]) .templateLibrary');assert.match(await p.$eval('.content:not([hidden]) .templateLibrary',e=>e.textContent),/Saved community/);
 assert.equal(await p.evaluate(()=>window.calls.some(c=>['template_save','template_remove'].includes(c.cmd))),false);
 await p.setViewport({width:760,height:580});assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=760));
 await p.evaluate(()=>document.documentElement.dataset.theme='dark');await p.screenshot({path:'qa-results/Sablon-Kutuphanesi-2.25-Dark.png'});
 await p.setViewport({width:1200,height:900});await p.reload();await click('Hesap bağlamadan devam et');await click('Arşivler');await click('Şablon kütüphanesi');await p.waitForSelector('.templateLibrary .resourceRow');
 assert.equal(await p.evaluate(()=>window.calls.find(c=>c.cmd==='template_list').args.actor),'0');
 assert.equal(await p.evaluate(()=>window.calls.some(c=>c.cmd==='native_request')),false,'Local library requires no Discord connection');
 assert.equal(await p.$$eval('.templateLibrary button',bs=>bs.some(b=>b.textContent==='Kopyalayıcıda aç')),false);
 assert.deepEqual(errors,[]);console.log('PASS removed sidebar tab, archive template library, Studio/V1 visibility, read-only preview, handoff to cloner, in-cloner picker, old-route compatibility, zero remote writes or template file mutations and dark/light 760px layout. Mock services.');
}finally{await browser.close();}
