import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {revealTool} from './ui-navigation.mjs';
const {default:puppeteer}=await import(pathToFileURL(process.env.STUDIO_PUPPETEER).href);
const browser=await puppeteer.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true,userDataDir:resolve('qa-results/browser-portability')});
const errors=[];
try {
 const page=await browser.newPage();page.on('pageerror',e=>errors.push(e.message));
 await page.setRequestInterception(true);page.on('request',r=>/^https?:/.test(r.url())?r.abort():r.continue());
 await page.evaluateOnNewDocument(()=>{
  window.isTauri=true;window.fixture={valid:false,exists:false,ready:false,applied:[],fail:false,requests:[],calls:[]};
  window.__TAURI_INTERNALS__={invoke:async(cmd,args={})=>{
   const f=window.fixture;f.calls.push({cmd,args});
   if(['library','vault_list','client_inventory','source_history'].includes(cmd))return [];
   if(cmd==='source_clients')return ['stable','ptb','canary'].map(id=>({id,installed:true,modification:'Vencord'}));
   if(cmd==='source_workspace')return {root:'C:/Another User/Desktop/'+args.variant,userplugins:'C:/Another User/Desktop/'+args.variant+'/src/userplugins',valid:f.valid,exists:f.exists,login_plugin_installed:f.valid,login_plugin_ready:f.ready,applied_clients:f.applied,node:false,pnpm:false,git:false};
   if(cmd==='source_prepare'){f.requests.push(args.request);return {ticket:'fixture',...args.request,hash:'a'.repeat(64),commands:['Check tools','Clone','Build','Apply'],plugins:[],files:0,bytes:0,script:''};}
   if(cmd==='source_execute')return 'fixture-job';
   if(cmd==='source_status'){
    if(f.fail)return {state:'failed',phase:'Bitti',message:'Fixture: derleme başarısız; eski kaynak geri alındı.'};
    f.ready=true;f.valid=true;f.exists=true;f.applied=[f.requests.at(-1).channel];
    return {state:'succeeded',phase:'Bitti',message:'Özel kaynak ve giriş eklentisi hazır.',artifacts:[],logs:[]};
   }
   if(['source_cancel','plugin_login_start','plugin_login_stop','plugin_login_open_discord'].includes(cmd))return;
   if(cmd==='plugin_login_poll')return {waiting:true,token:null};
   throw Error('Unexpected fixture '+cmd);
  }};
 });
 const click=async text=>{await page.waitForFunction(t=>[...document.querySelectorAll('button')].some(b=>b.offsetWidth&&!b.disabled&&b.textContent.trim()===t),{},text);await page.evaluate(t=>[...document.querySelectorAll('button')].find(b=>b.offsetWidth&&!b.disabled&&b.textContent.trim()===t).click(),text);};
 const open=async()=>{await page.goto(pathToFileURL(resolve('DiscordAsistan.html')).href);await page.click('.pluginLogin>summary');await page.waitForFunction(()=>document.querySelector('.pluginLogin button.primary')?.textContent==='Eklentiyi Otomatik Kur');};
 await page.setViewport({width:1200,height:900});
 await open();await new Promise(r=>setTimeout(r,900));
 for(const width of [1200,900,760]){
  await page.setViewport({width,height:900});
  const spacing=await page.$eval('.pluginLogin',panel=>{
   const selects=panel.querySelectorAll(':scope>label select'),row=panel.querySelector(':scope>.fieldTools');
   const [primary,secondary]=row.querySelectorAll('button');
   const select=selects[selects.length-1].getBoundingClientRect(),first=primary.getBoundingClientRect(),second=secondary.getBoundingClientRect();
   return {above:first.top-select.bottom,between:Math.abs(first.top-second.top)<1?second.left-first.right:second.top-first.bottom,overflow:panel.scrollWidth>panel.clientWidth};
  });
  assert.ok(spacing.above>=15.5,`Selector/action gap at ${width}px: ${spacing.above}`);
  assert.ok(spacing.between>=9.5,`Action gap at ${width}px: ${spacing.between}`);
  assert.equal(spacing.overflow,false);
  if(width===1200||width===760)await (await page.$('.pluginLogin')).screenshot({path:`qa-results/vencord-login-spacing-${width}.png`});
 }
 await page.setViewport({width:1200,height:900});
 for(const valid of [false,true])for(const variant of ['vencord','equicord'])for(const channel of ['stable','ptb','canary']){
  await open();await page.evaluate(valid=>{window.fixture.valid=valid;window.fixture.exists=valid;},valid);await click('Kurulumu yeniden kontrol et');
  await page.waitForFunction(()=>!document.querySelector('.pluginClient select').disabled);
  await page.select('.pluginClient select',channel);await page.select('.pluginLogin>label:nth-of-type(2) select',variant);
  await click(valid?'Eklentiyi Güncelle':'Eklentiyi Otomatik Kur');await page.waitForFunction(()=>document.querySelector('.pluginLogin button.primary')?.textContent==='Bağlantı kur');
  const request=await page.evaluate(()=>window.fixture.requests.at(-1));
  assert.equal(request.action,valid?'login_plugin':'setup');assert.equal(request.login_plugin,!valid);assert.equal(request.variant,variant);assert.equal(request.channel,channel);
  assert.equal(await page.evaluate(()=>window.fixture.calls.filter(c=>c.cmd==='plugin_login_start').length),0);
  await click('Bağlantı kur');await page.waitForSelector('.pluginCountdown');await click('Bağlantıyı iptal et');
 }
 await open();await page.evaluate(()=>window.fixture.fail=true);await click('Eklentiyi Otomatik Kur');await page.waitForFunction(()=>document.querySelector('.pluginMessage')?.textContent.includes('başarısız'));
 assert.equal(await page.$eval('.pluginLogin button.primary',e=>e.textContent),'Eklentiyi Otomatik Kur');
 await new Promise(r=>setTimeout(r,900));await page.evaluate(()=>document.querySelector('.pluginLogin').scrollIntoView({block:'start'}));
 await page.screenshot({path:'qa-results/vencord-login-install.png',fullPage:true});
 await page.evaluate(()=>{window.fixture.fail=false;window.fixture.valid=true;window.fixture.exists=true;window.fixture.ready=true;window.fixture.applied=['ptb'];});await click('Kurulumu yeniden kontrol et');
 await page.waitForFunction(()=>!document.querySelector('.pluginLogin button.primary').disabled);
 assert.equal(await page.$eval('.pluginLogin button.primary',e=>e.textContent),'Eklentiyi Güncelle','An installed plugin on another channel requires an update/apply operation');
 await page.screenshot({path:'qa-results/vencord-login-update.png',fullPage:true});
 await click('Hesap bağlamadan devam et');await revealTool(page,'Vencord Studio');await click('Vencord Studio');await page.waitForSelector('.sourceBuild.setup');
 assert.equal(await page.$eval('[aria-label="Vencord bölümleri"] button',e=>e.textContent),'Kurulum ve bakım');
 assert.equal(await page.$eval('[aria-label="Vencord bölümleri"]',e=>e.textContent.includes('Kişiselleştirme')),false);
 assert.equal(await page.evaluate(()=>document.body.innerText.includes('Yalnız yerel makbuzlar okundu')),false);
 await page.waitForFunction(()=>!document.querySelector('.sourceBuild.setup button.primary').disabled);
 await click('Custom Vencord Kurulumunu başlat');await page.waitForSelector('dialog[open]');
 assert.equal(await page.evaluate(()=>window.fixture.requests.at(-1).login_plugin),true);await click('Vazgeç');
 await new Promise(r=>setTimeout(r,400));await page.screenshot({path:'qa-results/vencord-studio-setup.png'});
 await page.setViewport({width:900,height:720});await page.screenshot({path:'qa-results/vencord-studio-compact.png'});
 assert.deepEqual(errors,[]);console.log('PASS 12 install combinations: new/existing source × Vencord/Equicord × Stable/PTB/Canary; missing tools; success/failure; channel readiness; explicit login consent; Studio default and removed personalization. Mock services, no live installations.');
} finally {await browser.close();}
