import {revealTool} from './ui-navigation.mjs';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
import {mkdir} from 'node:fs/promises';
import assert from 'node:assert/strict';
const {default:puppeteer}=await import(pathToFileURL(process.env.STUDIO_PUPPETEER).href);
const browser=await puppeteer.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});
try {
  const p=await browser.newPage(), errors=[];
  p.on('pageerror',e=>errors.push(e.message));
  await p.setRequestInterception(true);
  p.on('request',r=>{
    if(r.url().startsWith('https://cdn.discordapp.com/avatars/'))return r.respond({status:200,contentType:'image/png',body:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/l9sAAAAASUVORK5CYII=','base64')});
    return /^https?:/.test(r.url())?r.abort():r.continue();
  });
  await p.evaluateOnNewDocument(()=>{
    window.writes=[];
    window.fetch=async(url,opts={})=>{
      if(opts.signal?.aborted)throw new DOMException('Aborted','AbortError');
      if(opts.method&&opts.method!=='GET'){window.writes.push({url,method:opts.method});throw Error('Unexpected write');}
      if(url.endsWith('/users/@me'))return Response.json({id:'123',username:'Yerel test'});
      if(url.includes('/users/@me/guilds'))return Response.json([{id:'101',name:'Birinci topluluk'},{id:'102',name:'İkinci topluluk'}]);
      if(url.endsWith('/users/@me/channels'))return Response.json([
        {id:'401',type:1,recipients:[{id:'501',username:'Fotoğraflı kişi',avatar:'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'}]},
        {id:'402',type:1,recipients:[{id:'502',username:'Fotosuz kişi'}]},
        {id:'403',type:3,name:'Grup sohbeti',recipients:[{id:'503',username:'Grup üyesi'}]}
      ]);
      if(url.endsWith('/guilds/101/channels'))return Response.json([
        {id:'201',name:'müşteri-iletişim-ve-destek-kayıtları-arşiv-kanalı',type:0},
        {id:'202',name:'duyurular',type:5},
      ]);
      if(url.endsWith('/guilds/102/channels'))return Response.json([{id:'301',name:'sohbet',type:0},{id:'302',name:'haberler',type:5}]);
      if(url.includes('/messages?'))return Response.json([{id:'999',content:'Yerel test mesajı',timestamp:'2026-11-07T12:00:00Z',author:{id:'501',username:'Fotoğraflı kişi'}}]);
      throw Error('Unexpected API '+url);
    };
  });
  const click=async(label,selector='button',prefix=false)=>{
    if(selector==='button'&&!prefix)await revealTool(p,label);
    await p.waitForFunction((text,selector,prefix)=>[...document.querySelectorAll(selector)].some(b=>b.offsetWidth&&!b.disabled&&(prefix?b.textContent.trim().startsWith(text):b.textContent.trim()===text||b.getAttribute('aria-label')===text)),{},label,selector,prefix);
    await p.evaluate((text,selector,prefix)=>[...document.querySelectorAll(selector)].find(b=>b.offsetWidth&&!b.disabled&&(prefix?b.textContent.trim().startsWith(text):b.textContent.trim()===text||b.getAttribute('aria-label')===text)).click(),label,selector,prefix);
  };
  const ready=()=>p.waitForFunction(()=>[...document.querySelectorAll('.conversationSources button')].every(b=>!b.disabled));
  const selections=()=>p.$$eval('.backupChannels label:has(input[type=checkbox])',rows=>rows.map(r=>({id:r.querySelector('small').textContent,checked:r.querySelector('input').checked})));
  const shot=async(name)=>{await p.evaluate(async()=>{await document.fonts.ready;await Promise.all(document.getAnimations().filter(a=>a.effect.getTiming().iterations!==Infinity).map(a=>a.finished.catch(()=>{})));});await p.screenshot({path:'qa-results/'+name+'.png'});};
  await mkdir('qa-results',{recursive:true});
  await p.setViewport({width:1200,height:900});
  await p.goto(pathToFileURL(resolve('DiscordAsistan.html')).href);
  await p.type('.connectionForm input[type=password]','mock-conversations-only');await click('Giriş yap');
  await click('Konuşmalar');
  await p.waitForSelector('.conversationSources',{visible:true});
  assert.equal(await p.$('.sidebar [data-tool="Sunucular"]'),null);
  assert.equal(await p.$eval('.conversationSources button[aria-pressed=true]',e=>e.textContent.startsWith('Discord Sunucusu')),true);
  await click('Birinci topluluk');await ready();
  await click('Sunucuyu yedekle');await p.waitForSelector('.backupChannels input[type=checkbox]');await ready();
  assert.deepEqual(await selections(),[{id:'201',checked:true},{id:'202',checked:true}]);
  await click('Sohbetlere dön');
  await click('Kanalı yedekle','.resourceRow button');
  await p.waitForFunction(()=>document.querySelector('.resourceRow .inlineChannelBackup button')?.textContent.includes('ZIP indir'));
  assert.equal(await p.$('.backupStudio'),null,'Single channel backup must stay in its row');
  const backedUpRow = '.conversationRow:has([data-channel="201"])';
  for (const width of [1200, 1194, 1024, 860, 760]) {
    await p.setViewport({width,height:831});
    const bounds = await p.$eval(backedUpRow,row=>{
      const title=row.querySelector('strong').getBoundingClientRect();
      const actions=row.querySelector('.channelActions').getBoundingClientRect();
      return {height:title.height,width:title.width,actionsRight:actions.right,rowRight:row.getBoundingClientRect().right,scroll:document.documentElement.scrollWidth};
    });
    assert.ok(bounds.height < 26 && bounds.width > 90 && bounds.actionsRight <= bounds.rowRight && bounds.scroll <= width, JSON.stringify({viewport:width,...bounds}));
  }
  await p.setViewport({width:1194,height:831});
  const menu = backedUpRow + ' details';
  await p.click(menu + ' summary');
  assert.ok(await p.$(menu + '[open]'));
  assert.deepEqual(await p.$$eval(menu + ' button',items=>items.map(item=>item.textContent.trim())), ['Yeni mesajları ekle','Yedeği yenile']);
  await shot('QA-Konuşmalar-Sunucu-Yedek-Menüsü');
  await p.keyboard.press('Escape');
  assert.equal(await p.$(menu + '[open]'),null);
  await shot('QA-Konuşmalar-Sunucu-Acik');
  await p.evaluate(()=>{window.showSaveFilePicker=async()=>({createWritable:async()=>({write:async blob=>{window.savedZip=blob;},close:async()=>{},abort:async()=>{}})});});
  await click('ZIP indir','.resourceRow button');
  await p.waitForFunction(()=>window.savedZip?.type==='application/zip');
  await click('İkinci topluluk');await ready();
  await click('Sunucuyu yedekle');await p.waitForSelector('.backupChannels input[type=checkbox]');await ready();
  assert.deepEqual(await selections(),[{id:'301',checked:true},{id:'302',checked:true}]);
  assert.match(await p.$eval('[aria-label="Yedeklenecek sunucu seç"]',e=>e.textContent),/İkinci topluluk/);
  await click('Sohbetlere dön');await click('DM','.conversationSources button',true);await p.waitForSelector('.conversationStudio .resourceRow');await ready();
  assert.match(await p.$eval('.conversationStudio h2',e=>e.textContent),/DM yedekleri/);
  assert.equal(await p.$('.conversationStudio .archiveFilters'),null);
  const avatar=await p.$eval('.conversationStudio .resourceRow img',e=>e.getAttribute('src'));
  assert.equal(avatar,'https://cdn.discordapp.com/avatars/501/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.png?size=64');
  assert.match(await p.$$eval('.conversationStudio .resourceRow',rows=>rows.find(e=>e.textContent.includes('Fotosuz kişi')).querySelector('.entityAvatar').textContent),/FO/);
  await shot('QA-Konuşmalar-DM-Acik');
  await click('Discord Sunucusu','.conversationSources button',true);await ready();
  assert.match(await p.$eval('.resourcePanel',e=>e.textContent),/sohbet/);
  assert.match(await p.$eval('.resourcePanel',e=>e.textContent),/haberler/);
  assert.equal(await p.$('.backupStudio'),null);
  await click('Ayarlar');await click('GeceDüşük ışık için');await click('Konuşmalar');await ready();
  await p.setViewport({width:760,height:580});await shot('QA-Konuşmalar-Sunucu-Gece-Dar');
  assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'Server layout overflows at 760px');
  await click('DM','.conversationSources button',true);await p.waitForSelector('.conversationStudio .resourceRow');await ready();await shot('QA-Konuşmalar-DM-Gece-Dar');
  assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'DM layout overflows at 760px');
  assert.deepEqual(await p.evaluate(()=>window.writes),[]);
  assert.deepEqual(errors,[]);
  console.log('PASS unified conversations navigation, two server backup targets, inline single-channel backup→ZIP without setup navigation, DM avatar/fallback, preserved server view, dark/light and 760x580 layouts. All network mocked; inline backup saved locally with zero Discord mutations.');
} finally {await browser.close();}
