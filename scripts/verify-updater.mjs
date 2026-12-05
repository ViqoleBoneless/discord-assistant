import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {mkdir} from 'node:fs/promises';
const {default:puppeteer} = await import(pathToFileURL(process.env.STUDIO_PUPPETEER).href);
const browser = await puppeteer.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});
const errors=[];
const release={version:'1.1.0',notes:'Yeni sürüm notları\n<script>window.notesExecuted=true</script>',bytes:1024};
async function page(options={}) {
  const p=await browser.newPage();p.on('pageerror',e=>errors.push(e.message));
  const localOrigin = process.env.STUDIO_TEST_URL ? new URL(process.env.STUDIO_TEST_URL).origin : null;
  await p.setRequestInterception(true);p.on('request',r=>/^https?:/.test(r.url())&&new URL(r.url()).origin!==localOrigin?r.abort():r.continue());
  await p.evaluateOnNewDocument((options,release)=>{
    localStorage.setItem('discordasistan.language',options.language||'tr');
    localStorage.setItem('discordasistan.preferences.v2',JSON.stringify({theme:options.theme||'light',motion:false}));
    window.isTauri=true;window.calls=[];window.updateFixture={configured:true,...options};window.callbacks={};window.events={};let sequence=0;
    window.__TAURI_EVENT_PLUGIN_INTERNALS__={unregisterListener:()=>{}};
    window.__TAURI_INTERNALS__={metadata:{currentWindow:{label:'main'}},transformCallback:fn=>{window.callbacks[++sequence]=fn;return sequence;},invoke:async(cmd,args={})=>{
      window.calls.push({cmd,args});const f=window.updateFixture;
      if(cmd==='updater_status')return {configured:f.configured,currentVersion:'1.0.0',repository:f.configured?'owner/app':'',lastResult:f.lastResult||null};
      if(cmd==='updater_check'){if(f.offline)throw 'Güncellemeler denetlenemedi. İnternet bağlantını kontrol edip tekrar dene.';return f.current?null:release;}
      if(cmd==='updater_install'){
        if(f.failDownload)throw 'SHA-256 eşleşmedi. Güncelleme uygulanmadı; tekrar dene.';
        window.callbacks[window.events['app-update-progress']]?.({payload:{downloaded:512,total:1024}});
        if(f.holdDownload)await new Promise(resolve=>window.finishDownload=resolve);
        return;
      }
      if(cmd==='updater_apply')return;
      if(cmd==='plugin:event|listen'){window.events[args.event]=args.handler;return args.handler;}
      if(cmd==='plugin:event|unlisten')return;
      if(['library','vault_list'].includes(cmd))return [];
      throw Error('Unexpected fixture '+cmd);
    }};
  },options,release);
  await p.setViewport({width:options.width||1200,height:810});
  await p.goto(process.env.STUDIO_TEST_URL || pathToFileURL(resolve('DiscordAsistan.html')).href);
  await p.waitForSelector('.loginScreen');await p.waitForFunction(()=>window.calls.some(c=>c.cmd==='updater_status'));
  return p;
}
const click=async(p,text)=>{
  await p.waitForFunction(t=>[...document.querySelectorAll('button')].some(b=>b.offsetWidth&&!b.disabled&&b.textContent.trim()===t),{},text);
  await p.evaluate(t=>[...document.querySelectorAll('button')].find(b=>b.offsetWidth&&!b.disabled&&b.textContent.trim()===t).click(),text);
};
async function settings(p){await click(p,'Hesap bağlamadan devam et');await p.waitForSelector('[data-tool="Ayarlar"]');await p.click('[data-tool="Ayarlar"]');await p.waitForFunction(()=>document.body.textContent.includes('Uygulama güncellemeleri'));}
try {
  await mkdir('qa-results',{recursive:true});
  let p=await page({configured:false});await settings(p);
  assert.equal(await p.evaluate(()=>window.calls.filter(c=>c.cmd==='updater_check').length),0);
  assert.equal(await p.$eval('.updateDialog',e=>e.open),false);
  assert.match(await p.$eval('.settingsStudio',e=>e.textContent),/GitHub güncelleme deposu henüz eklenmedi/);await p.close();

  for(const options of [{current:true},{offline:true}]){
    p=await page(options);await settings(p);assert.equal(await p.$eval('.updateDialog',e=>e.open),false);
    assert.match(await p.$eval('.settingsStudio',e=>e.textContent),options.offline?/İnternet bağlantını kontrol/:/Uygulama güncel/);await p.close();
  }
  p=await page();await p.waitForSelector('.updateDialog[open]');
  assert.equal(await p.evaluate(()=>document.activeElement.textContent),'Şimdi değil');
  await p.click('.updateNotes summary');assert.equal(await p.evaluate(()=>window.notesExecuted),undefined);
  await p.screenshot({path:'qa-results/update-dialog-tr.png'});
  await click(p,'Şimdi değil');assert.equal(await p.$eval('.updateDialog',e=>e.open),false);
  assert.equal(await p.evaluate(()=>window.calls.filter(c=>c.cmd==='updater_install').length),0);
  await settings(p);await click(p,'Güncellemeleri denetle');await p.waitForSelector('.updateDialog[open]');
  await p.evaluate(()=>window.updateFixture.failDownload=true);await click(p,'Güncelle');await p.waitForSelector('.updateError');
  assert.equal(await p.evaluate(()=>window.calls.filter(c=>c.cmd==='updater_apply').length),0);
  await p.evaluate(()=>{window.updateFixture.failDownload=false;window.updateFixture.holdDownload=true;});await click(p,'Güncelle');
  await p.waitForFunction(()=>window.finishDownload);assert.equal(await p.$eval('.updateProgress progress',e=>e.value),512);
  assert.equal(await p.$eval('.updateDialog .textButton',e=>e.disabled),true);
  await p.keyboard.press('Escape');assert.equal(await p.$eval('.updateDialog',e=>e.open),true);
  assert.match(await p.evaluate(()=>localStorage.getItem('discordasistan.interrupted.v1')),/app-update/);
  await p.evaluate(()=>window.finishDownload());await p.waitForFunction(()=>window.calls.some(c=>c.cmd==='updater_apply'));
  assert.deepEqual(await p.evaluate(()=>window.calls.filter(c=>c.cmd==='updater_install').map(c=>c.args)),[{version:'1.1.0'},{version:'1.1.0'}]);
  await p.close();

  p=await page({language:'en',theme:'dark',width:760});await p.waitForSelector('.updateDialog[open]');
  assert.match(await p.$eval('.updateDialog',e=>e.textContent),/Would you like to update DiscordAsistan/);
  assert.equal(await p.$eval('.updateDialog',e=>e.scrollWidth<=e.clientWidth),true);
  await p.screenshot({path:'qa-results/update-dialog-en-dark.png'});await click(p,'Not now');await p.close();

  p=await page({current:true,lastResult:{ok:false,version:'1.1.0'}});await p.waitForSelector('.updateDialog[open]');
  assert.match(await p.$eval('.updateError',e=>e.textContent),/Önceki sürüm korundu/);await click(p,'Kapat');await p.close();
  assert.deepEqual(errors,[]);
  console.log('PASS updater: disabled config, current/offline startup, yes/no, manual check, notes as text, download progress, Escape/close protection, failed hash retry, rollback notice, Turkish/English and narrow dark layout. Native/GitHub services mocked.');
} finally {await browser.close();}
