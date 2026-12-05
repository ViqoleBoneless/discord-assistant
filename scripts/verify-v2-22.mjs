import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {revealTool} from './ui-navigation.mjs';
const {default:puppeteer}=await import(pathToFileURL(process.env.STUDIO_PUPPETEER).href);
const browser=await puppeteer.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});
try {
  const p=await browser.newPage(),errors=[];
  p.on('pageerror',e=>errors.push(e.message));
  await p.setRequestInterception(true);p.on('request',r=>/^https?:/.test(r.url())?r.abort():r.continue());
  await p.evaluateOnNewDocument(()=>{
    window.isTauri=true;window.writes=[];
    window.WebSocket=class {
      constructor(){setTimeout(()=>this.onmessage?.({data:JSON.stringify({op:10,d:{heartbeat_interval:45000}})}),0);}
      send(raw){if(JSON.parse(raw).op===2)setTimeout(()=>this.onmessage?.({data:JSON.stringify({op:0,t:'READY',d:{user_guild_settings:[{guild_id:'701',muted:true},{guild_id:'702',muted:false},{guild_id:'703',muted:true,mute_config:{end_time:'2020-01-01T00:00:00Z'}}]}})}),0);}
      close(){}
    };
    window.__TAURI_INTERNALS__={invoke:async(command,args={})=>{
      if(['library','vault_list'].includes(command))return [];
      if(command!=='native_request')throw Error('Unexpected command '+command);
      const path=new URL(args.request.url).pathname.replace('/api/v10','');
      if(args.request.method!=='GET'){window.writes.push(path);throw Error('Unexpected write');}
      const json=value=>({status:200,headers:{},body:JSON.stringify(value)});
      if(path==='/users/@me')return json({id:'300',username:'Me'});
      if(path==='/users/@me/guilds')return json([{id:'701',name:'Muted'},{id:'702',name:'Open'},{id:'703',name:'Expired'},{id:'704',name:'Default'}]);
      if(path==='/users/@me/relationships')return json([{id:'401',type:1,user:{id:'401',username:'Friend'}},{id:'402',type:1,user:{id:'402',username:'Second'}}]);
      if(path==='/users/@me/channels')return json([{id:'100',type:1,recipients:[{id:'401',username:'Friend'}]},{id:'101',type:1,recipients:[{id:'402',username:'Second'}]}]);
      if(path==='/channels/101/messages')return json([{id:'203',channel_id:'101',pinned:false,timestamp:'2026-11-08T10:00:00Z',content:'Second own',author:{id:'300',username:'Me'}}]);
      if(path==='/channels/100/messages')return json([
        {id:'202',pinned:false,channel_id:'100',timestamp:'2026-11-08T10:00:00Z',content:'My message',author:{id:'300',username:'Me'}},
        {id:'201',pinned:false,channel_id:'100',timestamp:'2026-11-08T09:00:00Z',content:'Friend message',author:{id:'401',username:'Friend'}}
      ]);
      throw Error('Unexpected path '+path);
    }};
  });
  const click=async label=>{
    await revealTool(p,label);
    await p.waitForFunction(t=>[...document.querySelectorAll('button')].some(b=>b.offsetWidth&&!b.disabled&&(b.textContent.trim()===t||b.getAttribute('aria-label')===t)),{},label);
    await p.evaluate(t=>[...document.querySelectorAll('button')].find(b=>b.offsetWidth&&!b.disabled&&(b.textContent.trim()===t||b.getAttribute('aria-label')===t)).click(),label);
  };
  await p.setViewport({width:1200,height:810});await p.goto(pathToFileURL(resolve('DiscordAsistan.html')).href);
  await p.type('#loginToken','mock-only');await click('Giriş yap');await click('Konuşmalar');
  await p.click('.conversationSources button:last-child');await p.waitForSelector('.dmBackups .resourceRow');
  assert.equal(await p.$('.dmBackups .cleaner'),null);
  assert.equal(await p.$('.dmBackups input[type=checkbox]'),null);
  assert.ok(await p.$('.dmBackups button'));
  await click('DM ve Arkadaşlar');await p.waitForSelector('.friendRecipients .entityRow');await p.click('.friendRecipients .entityRow');await p.click('.friendRecipients .entityRow:nth-child(2)');await click('Seçilen 2 kişinin DM mesajlarını temizle');
  await click('Geçmişi oku');await p.waitForFunction(()=>document.querySelector('.friendMessages').textContent.includes('2 kendi mesajın yüklendi'));
  assert.equal(await p.$eval('[aria-label="Temizleyici gönderen kimliği"]',e=>e.value),'300');
  await click('Silmeyi incele');await p.waitForSelector('dialog[open] .cleanPreview .message');
  assert.deepEqual(await p.$$eval('dialog[open] .cleanPreview .message p',rows=>rows.map(e=>e.textContent)),['My message','Second own']);
  assert.equal(await p.$eval('dialog[open] .deliveryFoot .primary',e=>e.disabled),true);
  await click('Temizleme penceresini kapat');await click('Kişi seçimine dön');
  await click('Toplu Sunucu İşlemleri');await click('Bildirimleri sessize al');
  await p.waitForFunction(()=>document.querySelector('.batchManager')?.textContent.includes('3 uygun sunucu'));
  assert.deepEqual(await p.$$eval('.batchManager .entityRow > span:last-child',rows=>rows.map(e=>e.childNodes[0].textContent)),['Open','Expired','Default']);
  await click('Bildirimleri aç');await p.waitForFunction(()=>document.querySelector('.batchManager')?.textContent.includes('1 uygun sunucu'));
  assert.deepEqual(await p.$$eval('.batchManager .entityRow > span:last-child',rows=>rows.map(e=>e.childNodes[0].textContent)),['Muted']);
  await click('Sunucudan ayrıl');assert.equal(await p.$$('.batchManager .entityRow').then(rows=>rows.length),4);
  await click('Konuşmalar');await p.click('.conversationSources button:last-child');await p.waitForSelector('.dmBackups .resourceRow');
  await p.waitForFunction(()=>!document.querySelector('.inlineChannelBackup button').disabled);
  await p.click('.inlineChannelBackup button');await p.waitForSelector('.channelBackupCheck');
  assert.equal(await p.$eval('.inlineChannelBackup',e=>e.querySelector('[role=status]')===null),true);
  const completedHeight=await p.$eval('.dmBackups .resourceRow',e=>e.getBoundingClientRect().height);
  await click('Toplu Sunucu İşlemleri');await click('Konuşmalar');await p.click('.conversationSources button:last-child');await p.waitForSelector('.channelBackupCheck');
  const reopenedHeight=await p.$eval('.dmBackups .resourceRow',e=>e.getBoundingClientRect().height);
  assert.ok(Math.abs(completedHeight-reopenedHeight)<2,'Completed and reopened backup rows have the same height');
  assert.deepEqual(await p.evaluate(()=>window.writes),[]);
  await click('DM ve Arkadaşlar');await p.waitForSelector('.friendRecipients .entityRow');await p.screenshot({path:'qa-results/DM-Temizleyici-2.22.png'});
  await click('Konuşmalar');await p.waitForSelector('.channelBackupCheck');
  await p.setViewport({width:760,height:580});assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=760));
  await p.screenshot({path:'qa-results/dm-backup-clean-split.png'});
  await p.evaluate(()=>document.documentElement.dataset.theme='dark');
  await p.screenshot({path:'qa-results/dm-backup-clean-split-dark.png'});
  assert.deepEqual(errors,[]);
  console.log('PASS multiple DM cleanup, complementary mute filters with expiry, compact completed/reopened backup and green check; backup-only DM area, per-friend cleanup, own-message default, review/cancel with zero remote writes and 760px layout. Mock API.');
} finally {await browser.close();}
