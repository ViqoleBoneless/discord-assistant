import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {revealTool} from './ui-navigation.mjs';
const {default:puppeteer}=await import(pathToFileURL(process.env.STUDIO_PUPPETEER).href);
const browser=await puppeteer.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});
try {
  const p=await browser.newPage(), errors=[];
  p.on('pageerror',e=>errors.push(e.message));
  await p.setRequestInterception(true);
  p.on('request',r=>/^https?:/.test(r.url())?r.abort():r.continue());
  await p.evaluateOnNewDocument(()=>{
    window.isTauri=true;window.writes=[];
    window.__TAURI_INTERNALS__={invoke:async(cmd,args={})=>{
      if(['library','vault_list','vencord_profiles','source_history','client_inventory','source_clients'].includes(cmd))return [];
      if(cmd==='vencord_view')return {exists:false,root:'C:/Fixture',plugins:[],themes:[],links:[],backups:[]};
      if(cmd==='source_workspace')return {exists:false,valid:false,root:'C:/Fixture',userplugins:'C:/Fixture/src/userplugins',git:true,node:true,pnpm:true};
      if(cmd==='presence_status')return {connected:false};
      window.writes.push(cmd);throw Error('Unexpected command '+cmd);
    }};
  });
  const click=async label=>{
    await revealTool(p,label);
    await p.waitForFunction(t=>[...document.querySelectorAll('button')].some(b=>b.offsetWidth&&!b.disabled&&(b.textContent.trim()===t||b.getAttribute('aria-label')===t)),{},label);
    await p.evaluate(t=>[...document.querySelectorAll('button')].find(b=>b.offsetWidth&&!b.disabled&&(b.textContent.trim()===t||b.getAttribute('aria-label')===t)).click(),label);
  };
  const openSearch=async()=>{await p.keyboard.down('Control');await p.keyboard.press('KeyK');await p.keyboard.up('Control');await p.waitForSelector('.commandPalette[open]');};
  const shot=async(name)=>{await p.evaluate(async()=>{await document.fonts.ready;await Promise.all(document.getAnimations().filter(a=>a.effect.getTiming().iterations!==Infinity).map(a=>a.finished.catch(()=>{})));});await p.screenshot({path:name});};
  await p.setViewport({width:1200,height:810});
  await p.goto(pathToFileURL(resolve('DiscordAsistan.html')).href);
  await click('Hesap bağlamadan devam et');
  await p.waitForSelector('.homeTools');
  assert.equal(await p.$$eval('.sidebar [data-tool]',bs=>new Set(bs.map(b=>b.dataset.tool)).size),22);
  assert.equal(await p.$$eval('.navGroupToggle[aria-expanded=false]',bs=>bs.length),0);
  await p.click('.navGroupToggle');
  assert.equal(await p.$$eval('.navGroupToggle[aria-expanded=false]',bs=>bs.length),1);
  await p.click('.navGroupToggle');
  assert.deepEqual(await p.$$eval('.homeTool:disabled',bs=>bs.map(b=>b.querySelector('strong').textContent)),['Konuşmalar','Sunucu Yönetimi']);
  await shot('QA-2.14-Genel-Bakis.png');
  // Description search must find the right tool even without its route name.
  await openSearch();await p.type('.commandPalette input','komutlarla');
  assert.equal(await p.$$eval('.commandPalette [role=option]',bs=>bs.length),1);
  await p.keyboard.press('Enter');
  await p.waitForSelector('.appTerminal',{visible:true});
  await p.waitForFunction(()=>!!document.querySelector('.sidebar [data-tool="Terminal"]')?.offsetWidth);
  await click('Vencord Studio');
  await p.waitForSelector('[aria-label="Vencord bölümleri"]');
  assert.equal(await p.$eval('.sourceBuild',e=>e.offsetWidth),0);
  await click('Özel derleme');await p.waitForSelector('.sourceBuild',{visible:true});
  await click('Kurulum ve bakım');await p.waitForSelector('.sourceBuild.setup',{visible:true});
  assert.ok(await p.$('.sourceBuild.setup'));
  await click('Kurulum ve bakım');
  assert.equal(await p.$eval('.sourceBuild',e=>e.offsetWidth),0);
  await shot('QA-2.14-Vencord.png');
  await click('Ayarlar');await click('GeceDüşük ışık için');
  await shot('QA-2.14-Ayarlar-Gece.png');
  for(const width of [760,860,1200,1600]){
    await p.setViewport({width,height:810});
    assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  }
  await p.setViewport({width:760,height:580});await click('Menü');
  await p.waitForSelector('.sidebar.open');
  await p.click('.navGroupToggle');
  await click('Ayarlar');
  assert.equal(await p.$('.sidebar.open'),null);
  assert.deepEqual(await p.evaluate(()=>window.writes),[]);
  assert.deepEqual(errors,[]);
  console.log('PASS 22 unique routes, initially open, independently collapsible groups, description search, auto-reveal, local account gates, Vencord sections, light/dark layouts, 760–1600 widths and drawer dismissal. No remote operations.');
} finally {await browser.close();}
