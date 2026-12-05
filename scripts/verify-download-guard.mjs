import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {mkdir,writeFile} from 'node:fs/promises';
const library=process.env.STUDIO_PUPPETEER || resolve('../v2-local-validation/vencord/node_modules/puppeteer-core/lib/puppeteer/puppeteer-core.js');
const {default:puppeteer}=await import(pathToFileURL(library).href);
const browser=await puppeteer.launch({executablePath:process.env.STUDIO_BROWSER || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',headless:true,args:['--no-first-run']});
await mkdir('.impeccable/review',{recursive:true});
try {
 const p=await browser.newPage(),errors=[];
 p.on('pageerror',e=>errors.push(e.message));
 await p.setRequestInterception(true);p.on('request',r=>/^https?:/.test(r.url())?r.abort():r.continue());
 await p.evaluateOnNewDocument(()=>{
  localStorage.setItem('discordasistan.language','tr');window.isTauri=true;window.calls=[];window.callbacks={};
  window.guard={enabled:false,connected:false,key_set:false,items:[]};window.verdict='risky';
  let callback=0;
  window.__TAURI_INTERNALS__={transformCallback(fn){const id=++callback;window.callbacks[id]=fn;return id;},unregisterCallback(){},invoke:async(cmd,args={})=>{
   window.calls.push({cmd,args});
   if(cmd==='download_guard_status')return structuredClone(window.guard);
   if(cmd==='download_guard_configure'){window.guard.enabled=args.enabled;window.guard.connected=args.enabled;if(args.apiKey!==null){if(!/^[a-f0-9]{64}$/i.test(args.apiKey))throw Error('VirusTotal API anahtarı 64 onaltılık karakter olmalı.');window.guard.key_set=true;}return structuredClone(window.guard);}
   if(cmd==='open_external'){window.openedExternal=args.url;return;}
   if(cmd==='download_guard_action'){
    const item=window.guard.items.find(i=>i.id===args.id);if(!item)throw Error('Missing fixture item');
    if(args.action==='scan'){item.phase=window.cachedReport?'clean':'waiting';item.analysis=window.cachedReport?'':'fixture-analysis';item.sha256='b'.repeat(64);item.size=2097152;item.auto_checking=!window.cachedReport;if(window.cachedReport){item.checked=67;item.report_source='file';item.report_date=1795000000;}}
    if(args.action==='poll'){item.phase=window.verdict==='error'?'waiting':window.verdict;item.checked=67;item.malicious=window.verdict==='risky'?3:0;item.suspicious=0;if(window.verdict==='error')item.message='VirusTotal istek kotası doldu. Bir süre sonra tekrar deneyin.';}
    if(args.action==='save')item.phase='saved';
    if(args.action==='cancel')item.phase='cancelled';
    if(args.action==='remove')window.guard.items=window.guard.items.filter(i=>i.id!==args.id);
    return structuredClone(window.guard);
   }
   if(['library','vault_list','source_clients','template_list'].includes(cmd))return [];
   if(cmd==='system_region')return 'TR';
   if(cmd==='source_workspace')return {valid:false,exists:false,root:'C:/Fixture/Vencord',userplugins:'C:/Fixture/Vencord/src/userplugins',applied_clients:[]};
   if(cmd==='updater_status')return {configured:false,currentVersion:'1.0.0',repository:''};
   if(cmd==='archive_storage')return {settings:{retention_days:0},bytes:0,files:0};
   if(cmd==='plugin:event|listen')return ++callback;
   if(cmd==='plugin:event|unlisten')return;
   throw Error('Unexpected command '+cmd);
  }};
  window.captureFixture=(id,name)=>window.guard.items.unshift({id,name,size:0,phase:'pending',sha256:'',analysis:'',malicious:0,suspicious:0,checked:0,message:'',auto_checking:false,report_date:0,report_source:''});
 });
 const click=async text=>{await p.waitForFunction(t=>[...document.querySelectorAll('button')].some(b=>b.offsetWidth&&!b.disabled&&b.textContent.trim()===t),{},text);await p.evaluate(t=>[...document.querySelectorAll('button')].find(b=>b.offsetWidth&&!b.disabled&&b.textContent.trim()===t).click(),text);};
 const waitTitle=async text=>p.waitForFunction(t=>document.querySelector('#guard-dialog-title')?.textContent===t,{},text);
 const shot=async name=>{await p.evaluate(async()=>{await document.fonts.ready;for(const a of document.getAnimations())if(a.effect?.getTiming().iterations!==Infinity)await a.finished.catch(()=>{});});await p.screenshot({path:'.impeccable/review/'+name+'.png',fullPage:true});};
 await p.setViewport({width:1200,height:810});await p.goto(pathToFileURL(resolve('DiscordAsistan.html')).href);
 await click('Hesap bağlamadan devam et');await click('İndirme koruması');await p.waitForSelector('.guardStudio');
 await shot('download-desktop-empty');
 await p.click('.guardSwitch');await p.waitForFunction(()=>document.querySelector('.guardSwitch').getAttribute('aria-checked')==='true');
 await p.evaluate(()=>window.captureFixture('0','anahtarsiz-kontrol.txt'));await waitTitle('Bir Discord indirmesi yakalandı.');
 assert.equal(await p.$eval('.guardDialog .guardPrimary',b=>b.disabled),true,'Scan requires an API key');
 await click('İndirme');await p.click('.guardQueueRow');await waitTitle('İndirilmedi');await click('Kaydı kaldır');
 await p.type('#guard-api-key','a'.repeat(64));await p.click('.guardKeyField button');await p.waitForFunction(()=>document.querySelector('#guard-api-key').value==='');
 await p.click('.guardSetup a.guardTextLink');await p.waitForFunction(()=>window.openedExternal==='https://www.virustotal.com/gui/my-apikey');assert.equal(p.url().startsWith('file:'),true,'API link stays outside the app');
 assert.equal(await p.evaluate(()=>JSON.stringify(localStorage).includes('a'.repeat(64))),false);
 await p.evaluate(()=>window.captureFixture('1','tasarim-dosyalari.zip'));await waitTitle('Bir Discord indirmesi yakalandı.');await shot('download-captured');
 assert.equal(await p.evaluate(()=>window.calls.filter(c=>c.cmd==='download_guard_action'&&c.args.id==='1').length),0,'Capture does not fetch, save or upload');
 await p.keyboard.press('Tab');assert.equal(await p.$eval('.guardDialog',d=>d.contains(document.activeElement)),true,'Native dialog traps keyboard focus');
 await p.keyboard.press('Escape');await p.waitForFunction(()=>!document.querySelector('.guardDialog').open);await p.click('.guardQueueRow');await waitTitle('Bir Discord indirmesi yakalandı.');
 await click('Direkt indir');await waitTitle('Kaydedildi');assert.equal(await p.evaluate(()=>window.calls.some(c=>c.args.action==='scan')),false);await click('Kaydı kaldır');
 await p.evaluate(()=>window.captureFixture('2','kurulum.exe'));await waitTitle('Bir Discord indirmesi yakalandı.');await click("VirusTotal'de tara");await waitTitle('Analiz bekleniyor');await click('Sonucu kontrol et');await waitTitle('Risk tespit edildi');
 assert.equal(await p.evaluate(()=>window.calls.filter(c=>c.args.id==='2'&&c.args.action==='save').length),0);await shot('download-risky');
 await p.click('.guardDialog .guardHash summary');await p.click('.guardDialog .guardHash a');await p.waitForFunction(()=>window.openedExternal==='https://www.virustotal.com/gui/file/'+'b'.repeat(64));assert.equal(p.url().startsWith('file:'),true,'Report is dispatched to the native browser handler');
 await click('İndirme');await p.waitForFunction(()=>!document.querySelector('.guardDialog').open);
 await p.evaluate(()=>{window.verdict='clean';window.captureFixture('3','sunum.pdf');});await waitTitle('Bir Discord indirmesi yakalandı.');await click("VirusTotal'de tara");await waitTitle('Analiz bekleniyor');await click('Sonucu kontrol et');await waitTitle('Sonuç temiz');await shot('download-clean');await click('Dosyayı indir');await waitTitle('Kaydedildi');await click('Kaydı kaldır');
 await p.evaluate(()=>{window.verdict='risky';window.captureFixture('6','bilerek-indirilen-test.zip');});await waitTitle('Bir Discord indirmesi yakalandı.');await click("VirusTotal'de tara");await waitTitle('Analiz bekleniyor');await click('Sonucu kontrol et');await waitTitle('Risk tespit edildi');await click('Yine de indir');await waitTitle('Kaydedildi');assert.equal(await p.evaluate(()=>window.calls.filter(c=>c.args.id==='6'&&c.args.action==='save').length),1);await click('Kaydı kaldır');
 await p.evaluate(()=>{window.captureFixture('7','arka-plan-sonucu.pdf');});await waitTitle('Bir Discord indirmesi yakalandı.');await click("VirusTotal'de tara");await waitTitle('Analiz bekleniyor');
 await p.evaluate(()=>{const i=window.guard.items.find(i=>i.id==='7');i.phase='clean';i.checked=68;i.auto_checking=false;});await waitTitle('Sonuç temiz');assert.equal(await p.evaluate(()=>window.calls.some(c=>c.args.id==='7'&&c.args.action==='poll')),false,'Native result reaches UI without renderer API polling');await click('İndirme');
 await p.evaluate(()=>{window.cachedReport=true;window.captureFixture('8','mevcut-rapor.zip');});await waitTitle('Bir Discord indirmesi yakalandı.');await click("VirusTotal'de tara");await waitTitle('Sonuç temiz');await p.waitForFunction(()=>document.querySelector('.guardDialog').textContent.includes('mevcut VirusTotal raporu'));await shot('download-cached-report');assert.equal(await p.evaluate(()=>window.calls.some(c=>c.args.id==='8'&&c.args.action==='poll')),false);await click('İndirme');await p.evaluate(()=>window.cachedReport=false);
 await p.evaluate(()=>{window.verdict='inconclusive';window.captureFixture('4','inceleme.zip');});await waitTitle('Bir Discord indirmesi yakalandı.');await click("VirusTotal'de tara");await waitTitle('Analiz bekleniyor');await click('Sonucu kontrol et');await waitTitle('Sonuç kesin değil');await click('İndirme');
 await p.evaluate(()=>{window.verdict='error';window.captureFixture('5','cok-uzun-dosya-adi-'.repeat(8)+'.zip');});await waitTitle('Bir Discord indirmesi yakalandı.');await click("VirusTotal'de tara");await waitTitle('Analiz bekleniyor');await click('Sonucu kontrol et');await p.waitForFunction(()=>document.querySelector('.guardDialog .guardError')?.textContent.includes('kota'));await waitTitle('Analiz bekleniyor');assert.equal(await p.evaluate(()=>window.calls.filter(c=>c.args.id==='5'&&c.args.action==='scan').length),1);
 for(const [width,theme,name] of [[760,'light','download-760-error'],[390,'light','download-mobile-dialog'],[1200,'dark','download-dark-error']]){
  await p.setViewport({width,height:810});await p.evaluate(theme=>document.documentElement.dataset.theme=theme,theme);await shot(name);
  assert.equal(await p.$eval('.guardDialog',d=>d.scrollWidth<=d.clientWidth),true,'Dialog content fits at '+width);
 }
 await p.setViewport({width:1200,height:810});await p.evaluate(()=>document.documentElement.dataset.theme='light');await click('İndirme');await shot('download-desktop');
 assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);

 await p.type('#guard-api-key','invalid');
 await click('EN');
 await p.waitForFunction(()=>document.querySelector('.guardStudio h1').textContent==='Download Protection');
 assert.equal(await p.$eval('[data-tool="İndirme koruması"]',button=>button.textContent.trim()),'Download Protection');
 assert.equal(await p.$eval('.guardConnection',badge=>badge.textContent),'Discord connected');
 assert.equal(await p.$eval('.guardSwitch',button=>button.getAttribute('aria-label')),'Discord download protection');
 assert.equal(await p.$eval('#guard-api-key',input=>input.placeholder),'API key saved');
 assert.equal(await p.$eval('#guard-api-key',input=>input.value),'invalid');
 await click('Save');
 await p.waitForFunction(()=>document.querySelector('.guardStudio [role="alert"]')?.textContent==='The VirusTotal API key must contain 64 hexadecimal characters.');
 await click('TR');
 await p.waitForFunction(()=>document.querySelector('.guardStudio [role="alert"]')?.textContent==='VirusTotal API anahtarı 64 onaltılık karakter olmalı.');
 await click('EN');
 await p.evaluate(()=>{window.verdict='error';window.captureFixture('en','Discord bağlı');});
 await waitTitle('A Discord download was intercepted.');
 assert.equal(await p.$eval('.guardFile strong',name=>name.textContent),'Discord bağlı');
 assert.equal(await p.$eval('.guardQueueHeading span',count=>count.textContent),'1 pending file');
 await click('Scan with VirusTotal');
 await waitTitle('Waiting for analysis');
 await click('Check result');
 await p.waitForFunction(()=>document.querySelector('.guardDialog [role="status"].guardError')?.textContent==='The VirusTotal request quota has been reached. Try again later.');
 await p.evaluate(()=>{
  const item=window.guard.items.find(i=>i.id==='en');
  item.phase='error';
  item.message='Discord dosyası alınamadı (HTTP 403). Mesajdan tekrar indirin.';
 });
 await waitTitle('Operation could not be completed');
 assert.equal(await p.$eval('.guardDialogBody > p',message=>message.textContent),'Could not retrieve the Discord file (HTTP 403). Try downloading it again from the message.');
 await click('Download directly');
 await waitTitle('Saved');
 assert.equal(await p.evaluate(()=>window.calls.find(c=>c.args.id==='en'&&c.args.action==='save').args.language),'en');
 await click('Remove entry');
 assert.deepEqual(errors,[]);
 await writeFile('.impeccable/review/download-browser.json',JSON.stringify({passed:true,mockedNativeAndVirusTotal:true,scenarios:['capture-no-network','missing-key-blocks-scan','session-only-key','direct-save-without-scan','risk-no-auto-save','risk-explicit-override-save','clean-confirm-save','inconclusive','quota-retains-poll-without-reupload','keyboard-native-dialog','long-filename','760-and-390-dialog','dark-theme','cached-report-resolves-immediately','native-background-result-reaches-ui','api-link-default-browser-command','report-link-default-browser-command'],screenshots:['download-desktop-empty','download-desktop','download-captured','download-risky','download-clean','download-cached-report','download-760-error','download-mobile-dialog','download-dark-error']},null,2));
 console.log('PASS: download guard UI scenarios, including live TR/EN switching and localized native errors.');
} finally { await browser.close(); }
