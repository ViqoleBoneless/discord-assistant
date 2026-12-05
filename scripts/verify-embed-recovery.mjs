import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {revealTool} from './ui-navigation.mjs';
const {default:puppeteer}=await import(pathToFileURL(process.env.STUDIO_PUPPETEER).href);
const browser=await puppeteer.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:!process.env.STUDIO_VISUAL});
try {
  const p=await browser.newPage(),errors=[];
  p.on('pageerror',e=>errors.push(e.message));
  await p.setRequestInterception(true);
  p.on('request',r=>/^https?:/.test(r.url())?r.abort():r.continue());
  await p.evaluateOnNewDocument(()=>{
    window.isTauri=true;
    window.messageReads=0; window.allowMessage=false;
    window.__TAURI_INTERNALS__={invoke:async(cmd,args={})=>{
      if(['library','vault_list'].includes(cmd))return [];
      if(cmd!=='native_request')throw Error('Unexpected command '+cmd);
      const path=new URL(args.request.url).pathname.replace('/api/v10','');
      if(args.request.method!=='GET')throw Error('Unexpected write');
      const json=(v,status=200)=>({status,headers:{},body:JSON.stringify(v)});
      if(path==='/users/@me')return json({id:'300',username:'Mock'});
      if(path==='/users/@me/guilds')return json([]);
      if(path==='/users/@me/relationships')return json([
        {id:'403',type:3,user:{id:'403',username:'incoming'}},
        {id:'402',type:2,user:{id:'402',username:'blocked'}},
        {id:'401',type:1,user:{id:'401',username:'friend'}},
        {id:'404',type:4,user:{id:'404',username:'outgoing'}}
      ]);
      if(path.startsWith('/channels/100/messages/')){
        window.messageReads++;
        const id=path.split('/').at(-1);
        if(id==='201')await new Promise(r=>window.releaseOld=r);
        if(!window.allowMessage)return json({code:50001,message:'Missing Access'},403);
        return json({id,channel_id:'100',content:'Doğrulanmış mesaj',author:{id:'300',username:'Mock'},embeds:[]});
      }
      throw Error('Unexpected route '+path);
    }};
  });
  const click=async label=>{
    await revealTool(p,label);
    await p.waitForFunction(t=>[...document.querySelectorAll('button')].some(b=>b.offsetWidth&&!b.disabled&&(b.textContent.trim()===t||b.getAttribute('aria-label')===t)),{},label);
    await p.evaluate(t=>[...document.querySelectorAll('button')].find(b=>b.offsetWidth&&!b.disabled&&(b.textContent.trim()===t||b.getAttribute('aria-label')===t)).click(),label);
  };
  await p.setViewport({width:1200,height:810});
  await p.goto(pathToFileURL(resolve('DiscordAsistan.html')).href);
  await p.type('.connectionForm input[type=password]','mock-only'); await click('Giriş yap');
  await click('Embed çıkarıcı');
  const fill=async value=>{await p.focus('[aria-label="Embed için mesaj bağlantısı"]');await p.keyboard.down('Control');await p.keyboard.press('A');await p.keyboard.up('Control');await p.keyboard.type(value);};
  await fill('https://discord.com/channels/300/100/201');
  await p.waitForFunction(()=>window.messageReads===1);
  await fill('https://discord.com/channels/300/100/202');
  await p.evaluate(()=>window.releaseOld());
  await p.waitForSelector('.embedExtractor [role=alert]');
  await p.waitForFunction(()=>[...document.querySelectorAll('.embedExtractor button')].some(b=>b.textContent==='Mesajı Oku'&&!b.disabled));
  assert.match(await p.$eval('.embedExtractor [role=alert]',e=>e.textContent),/erişim izni yok/);
  assert.ok(await p.$eval('.embedReadControls',e=>e.getBoundingClientRect().bottom < document.querySelector('.embedExtractor .empty').getBoundingClientRect().top));
  await click('DM ve Arkadaşlar'); await click('Arkadaşlık / İstek Yöneticisi'); await p.waitForSelector('.friendsPanel .resourceRow');
  assert.deepEqual(await p.$$eval('.friendsPanel .resourceRow strong',rows=>rows.map(r=>r.textContent)),['friend','blocked','incoming','outgoing']);
  await p.click('.selectableFriend strong');
  assert.equal(await p.$eval('.selectableFriend input',e=>e.checked),true);
  await p.focus('.selectableFriend input');await p.keyboard.press('Space');
  assert.equal(await p.$eval('.selectableFriend input',e=>e.checked),false);
  await click('Embed çıkarıcı'); await p.evaluate(()=>window.allowMessage=true);
  await fill('https://discord.com/channels/300/100/202'); await click('Mesajı Oku');
  await p.waitForSelector('.extractedCard');
  assert.match(await p.$eval('.extractedCard',e=>e.textContent),/Doğrulanmış mesaj/);
  await p.setViewport({width:760,height:580});
  assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=760));
  await p.screenshot({path:'qa-results/embed-recovery.png'});
  assert.deepEqual(errors,[]);
  if(process.env.STUDIO_VISUAL) { await p.setViewport({width:1100,height:760}); await new Promise(resolve=>setTimeout(resolve,180000)); }
  console.log('PASS overlapping reads, 403 recovery, navigation after failure, retry success, friend order/card/keyboard selection, 760px layout (mock API).');
} finally {await browser.close();}
