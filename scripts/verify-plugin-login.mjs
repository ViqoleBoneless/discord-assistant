import assert from 'node:assert/strict';
import {resolve} from 'node:path';import {pathToFileURL} from 'node:url';
const {default:puppeteer}=await import(pathToFileURL(process.env.STUDIO_PUPPETEER).href);
const browser=await puppeteer.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});
try{
 const p=await browser.newPage(),errors=[];p.on('pageerror',e=>errors.push(e.message));await p.setRequestInterception(true);p.on('request',r=>/^https?:/.test(r.url())?r.abort():r.continue());
 await p.evaluateOnNewDocument(()=>{window.isTauri=true;window.calls=[];window.result={waiting:true,token:null};window.__TAURI_INTERNALS__={invoke:async(cmd,args={})=>{
   window.calls.push({cmd,args});if(['library','vault_list'].includes(cmd))return[];
   if(cmd==='source_clients')return [{id:'stable',installed:true,modification:'Vencord'},{id:'ptb',installed:true,modification:'Equicord'}];
   if(cmd==='plugin_login_open_discord'){if(window.openFailure)throw Error('fixture launch failure');return;}
   if(cmd==='source_workspace')return {valid:args.variant==='vencord',root:'C:/Fixture/Vencord',userplugins:'C:/Fixture/Vencord/src/userplugins',login_plugin_installed:!!window.pluginInstalled,login_plugin_ready:!!window.pluginReady,applied_clients:window.pluginReady?['stable']:[]};
   if(cmd==='source_prepare')return {ticket:'fixture-install'};
   if(cmd==='source_execute'){window.installCancelled=false;return 'fixture-job';}
   if(cmd==='source_cancel'){window.installCancelled=true;return;}
   if(cmd==='source_status')return window.installCancelled?{state:'cancelled',phase:'Bitti',message:'Kurulum durduruldu; önceki eklenti geri alındı.'}:window.holdInstall?{state:'running',phase:'Kaynak derleniyor',message:''}:window.failInstall?{state:'failed',phase:'Bitti',message:'Derleme başarısız; önceki eklenti geri alındı.'}:(window.pluginReady=true,window.pluginInstalled=true,{state:'succeeded',phase:'Bitti',message:'Eklenti kuruldu ve Discord yeniden başlatıldı.'});
   if(cmd==='plugin_login_start'){if(window.holdStart)await new Promise(r=>window.finishStart=r);return;}
   if(cmd==='plugin_login_poll')return window.result;
   if(cmd==='plugin_login_stop')return;
   if(cmd==='native_request'){const url=args.request.url;return {status:200,headers:{},body:JSON.stringify(url.endsWith('/users/@me')?{id:'300',username:'Plugin fixture'}:[])}}
   throw Error('Unexpected fixture '+cmd);
 }}});
 const click=async text=>{await p.waitForFunction(t=>[...document.querySelectorAll('button')].some(b=>b.offsetWidth&&!b.disabled&&b.textContent.trim()===t),{},text);await p.evaluate(t=>[...document.querySelectorAll('button')].find(b=>b.offsetWidth&&!b.disabled&&b.textContent.trim()===t).click(),text);};
 await p.setViewport({width:1200,height:810});await p.goto(pathToFileURL(resolve('DiscordAsistan.html')).href);
 await p.click('.pluginLogin>summary');assert.equal(await p.$('.pluginLogin details'),null);await p.waitForSelector('.pluginLogin>label:nth-of-type(2) select option[value=vencord]');await click('Eklentiyi Otomatik Kur');await p.waitForFunction(()=>document.querySelector('.pluginLogin button.primary')?.textContent==='Bağlantı kur');
 const request=await p.evaluate(()=>window.calls.find(c=>c.cmd==='source_prepare').args.request);assert.equal(request.action,'login_plugin');assert.equal(request.variant,'vencord');assert.equal(request.channel,'stable');assert.equal(request.root,'C:/Fixture/Vencord');
 await p.evaluate(()=>{window.holdInstall=true;window.pluginReady=false;});await click('Kurulumu yeniden kontrol et');await click('Eklentiyi Güncelle');await p.waitForFunction(()=>document.querySelector('.pluginMessage')?.textContent==='Kaynak derleniyor');
 assert.equal(await p.$eval('.pluginClient select',e=>e.disabled),true);
 await click('Kurulumu durdur');await p.waitForFunction(()=>document.querySelector('.pluginMessage')?.textContent.includes('durduruldu'));
 await p.evaluate(()=>{window.holdInstall=false;window.failInstall=true;});await click('Eklentiyi Güncelle');await p.waitForFunction(()=>document.querySelector('.pluginMessage')?.textContent.includes('Derleme başarısız'));
 await p.evaluate(()=>window.failInstall=false);await click('Eklentiyi Güncelle');await click('Bağlantı kur');
 await p.waitForFunction(()=>window.calls.some(c=>c.cmd==='plugin_login_poll'));
 assert.equal(await p.evaluate(()=>window.calls.find(c=>c.cmd==='plugin_login_open_discord').args.client),'stable');
 assert.match(await p.$eval('.pluginCountdown',e=>e.textContent),/kaldı/);
 assert.match(await p.evaluate(()=>window.calls.find(c=>c.cmd==='plugin_login_start').args.nonce),/^[a-f0-9]{64}$/);
 await click('Bağlantıyı iptal et');await p.evaluate(()=>window.result={waiting:false,token:'fixture-late-token'});
 assert.equal(await p.evaluate(()=>window.calls.filter(c=>c.cmd==='native_request').length),0);
 // Late start completion after cancellation must also close the native session.
 await p.evaluate(()=>{window.result={waiting:true,token:null};window.holdStart=true;});await click('Bağlantı kur');await p.waitForFunction(()=>window.finishStart);await click('Bağlantıyı iptal et');await p.evaluate(()=>window.finishStart());
 await p.waitForFunction(()=>window.calls.filter(c=>c.cmd==='plugin_login_stop').length>=3);
 await p.evaluate(()=>{window.holdStart=false;window.result={waiting:false,token:null};});await click('Bağlantı kur');await p.waitForFunction(()=>document.querySelector('.pluginLogin').textContent.includes('süresi doldu'));
 await p.evaluate(()=>window.result={waiting:false,token:null,declined:true});await click('Bağlantı kur');await p.waitForFunction(()=>document.querySelector('.pluginMessage')?.textContent.includes('reddedildi'));
 await p.evaluate(()=>{window.result={waiting:true,token:null};window.openFailure=true;});await click('Bağlantı kur');await p.waitForFunction(()=>document.querySelector('.pluginMessage')?.textContent.includes('otomatik açılamadı'));await click('Bağlantıyı iptal et');
 await p.evaluate(()=>{window.openFailure=false;window.result={waiting:false,token:'fixture-plugin-token'};});await click('Bağlantı kur');await p.waitForSelector('.sidebar',{visible:true});
 assert.equal(await p.$eval('.accountBar strong',e=>e.textContent),'Plugin fixture');
 assert.doesNotMatch(await p.evaluate(()=>JSON.stringify(localStorage)),/fixture-plugin-token/);
 assert.equal(await p.evaluate(()=>window.calls.filter(c=>c.cmd==='vault_save').length),0);
 assert.deepEqual(errors,[]);console.log('PASS automatic install/update workflow, selected client, progress, cancellation/failure recovery UI; plugin login wait, cancellation, late start, expiry, verified account and memory-only default. All services mocked.');
}finally{await browser.close();}
