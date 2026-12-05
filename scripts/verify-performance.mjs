import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {writeFile} from 'node:fs/promises';

const {chromium} = await import(pathToFileURL(process.env.STUDIO_PLAYWRIGHT).href);
const browser = await chromium.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe', headless:true});
try {
  const page = await browser.newPage({viewport:{width:1200,height:900}}), errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.route(/^https?:/, route => route.abort());
  await page.addInitScript(() => {
    localStorage.setItem('discordasistan.language', 'tr');
    window.isTauri = true;
    window.fixture = {calls:[], active:0, peak:0, delay:40};
    window.__TAURI_INTERNALS__ = {invoke:async (cmd,args={}) => {
      const f = window.fixture; f.calls.push({cmd,args});
      if (['library','vault_list','source_history','client_inventory'].includes(cmd)) return [];
      if (cmd === 'updater_status') return {configured:false,currentVersion:'1.0.0'};
      if (cmd === 'source_clients') return [{id:'stable',installed:true,modification:'Vencord'}];
      if (cmd === 'source_workspace') {
        await new Promise(resolve => setTimeout(resolve,80));
        return {root:'C:/Fixture/'+args.variant,userplugins:'C:/Fixture/'+args.variant+'/src/userplugins',valid:false,exists:false,login_plugin_ready:false,applied_clients:[],node:true,pnpm:true,git:true};
      }
      if (cmd !== 'native_request') throw Error('Unexpected mock: '+cmd);
      const url = args.request.url;
      const json = body => ({status:200,headers:{'content-type':'application/json'},body:JSON.stringify(body)});
      if (url.endsWith('/users/@me')) return json({id:'300',username:'Test'});
      if (url.includes('/users/@me/guilds')) return json([{id:'100',name:'Test server'}]);
      if (url.endsWith('/100/emojis')) return json(Array.from({length:55},(_,i)=>({id:String(i+1),name:'emoji_'+(i+1)})));
      if (url.startsWith('https://cdn.discordapp.com/emojis/')) {
        f.active++; f.peak=Math.max(f.peak,f.active);
        await new Promise(resolve=>setTimeout(resolve,f.delay));
        f.active--;
        if (url.endsWith('/2.png')) return {status:404,headers:{},body:'missing'};
        return {status:200,headers:{'content-type':'image/png'},body:[...atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==')].map(c=>c.charCodeAt(0))};
      }
      throw Error('Unexpected URL: '+url);
    }};
  });
  const click = async label => {
    await page.evaluate(label => {
      const button=[...document.querySelectorAll('.sidebar [data-tool]')].find(b=>b.dataset.tool===label);
      const toggle=button?.closest('.navGroup')?.querySelector('.navGroupToggle');
      if(toggle?.getAttribute('aria-expanded')==='false')toggle.click();
    },label);
    await page.getByRole('button',{name:label,exact:true}).first().click();
  };
  await page.goto(pathToFileURL(resolve('DiscordAsistan.html')).href);
  await page.locator('#loginToken').fill('fixture-only');
  await click('Giriş yap');
  await click('Emojiler');
  const started=Date.now();
  await click('Emojileri getir');
  await page.waitForFunction(()=>document.querySelector('.emojiGrid')?.getAttribute('aria-busy')==='false');
  const elapsed=Date.now()-started;
  assert.equal(await page.locator('.emojiTile').count(),24);
  assert.equal(await page.locator('.emojiTile img').count(),23);
  assert.match(await page.locator('.emojiGrid').textContent(),/Önizleme yüklenemedi/);
  assert.equal(await page.evaluate(()=>window.fixture.peak),4);
  const initialRequests=await page.evaluate(()=>window.fixture.calls.filter(c=>c.cmd==='native_request'&&c.args.request.url.includes('cdn.discordapp.com/emojis/')).length);
  assert.equal(initialRequests,24);
  await page.evaluate(()=>window.fixture.delay=250);
  await click('Sonraki emojiler');
  await page.waitForFunction(()=>window.fixture.active===4);
  await click('Mesajdan');
  assert.equal(await page.locator('.emojiArchive').count(),0);
  await page.waitForFunction(()=>window.fixture.active===0);
  assert.equal(await page.locator('.emojiArchive').count(),0);
  await page.evaluate(()=>window.fixture.calls=[]);
  await click('Vencord Studio');
  await page.waitForFunction(()=>document.querySelector('input[value="C:/Fixture/vencord"]'));
  const scans=await page.evaluate(()=>window.fixture.calls.filter(c=>c.cmd==='source_workspace').map(c=>c.args.variant).sort());
  assert.deepEqual(scans,['equicord','vencord']);
  assert.deepEqual(errors,[]);
  const result={previewCount:24,successfulPreviews:23,peakConcurrentDownloads:4,previewElapsedMs:elapsed,workspaceScans:scans,cancellation:'passed',pageErrors:errors};
  await writeFile('qa-results/performance-ui.json',JSON.stringify(result,null,2));
  console.log('PASS:',JSON.stringify(result));
} finally { await browser.close(); }
