import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {installManagerBridge} from './qa-manager-bridge.mjs';
import {revealTool} from './ui-navigation.mjs';
import metadata from '../package.json' with {type:'json'};
const {version}=metadata;
const {default:puppeteer}=await import(pathToFileURL(process.env.STUDIO_PUPPETEER).href);
const browser=await puppeteer.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});
try {
  const p=await browser.newPage(), errors=[];
  p.on('pageerror',e=>errors.push(e.message));
  await p.setRequestInterception(true);
  p.on('request',r=>/^https?:/.test(r.url())?r.abort():r.continue());
  await p.evaluateOnNewDocument(()=>{
    window.writes=[];
    window.__TAURI_INTERNALS__={invoke:async(cmd,args={})=>{
      if(cmd==='library')return [{id:'fixture',name:'Yerel arşiv',count:4769,imported:1}];
      if(['vault_list','source_login_targets','source_clients'].includes(cmd))return [];
      if(cmd==='native_request'){
        const r=args.request,path=new URL(r.url).pathname.replace('/api/v10','');
        if(r.method!=='GET'){window.writes.push(path);throw Error('Unexpected write');}
        const json=v=>({status:200,headers:{},body:JSON.stringify(v)});
        if(path==='/users/@me')return json({id:'123',username:'Yerel test'});
        if(path==='/users/@me/guilds')return json([{id:'345',name:'Test topluluğu',owner:true}]);
        if(path==='/users/@me/channels')return json([{id:'654',type:1,recipients:[{id:'555',username:'Test kişisi'}]}]);
        if(path.endsWith('/channels'))return json([{id:'456',name:'genel',type:0,permission_overwrites:[]}]);
        if(path.endsWith('/roles'))return json([{id:'345',name:'@everyone',permissions:'8',position:0}]);
        if(path.endsWith('/relationships'))return json([{id:'555',type:1,user:{id:'555',username:'Test kişisi'}}]);
        if(path.endsWith('/emojis'))return json([]);
        throw Error('Unexpected fixture route '+path);
      }
      throw Error('Unexpected fixture command '+cmd);
    }};
  });
  await installManagerBridge(p);
  const click=async label=>{
    await revealTool(p,label);
    await p.waitForFunction(t=>[...document.querySelectorAll('button')].some(b=>b.offsetWidth&&!b.disabled&&(b.textContent.trim()===t||b.getAttribute('aria-label')===t)),{},label);
    await p.evaluate(t=>[...document.querySelectorAll('button')].find(b=>b.offsetWidth&&!b.disabled&&(b.textContent.trim()===t||b.getAttribute('aria-label')===t)).click(),label);
  };
  const ready=()=>p.evaluate(async()=>{await document.fonts.ready;await Promise.all(document.getAnimations().filter(a=>a.effect.getTiming().iterations!==Infinity).map(a=>a.finished.catch(()=>{})));});
  const shot=async name=>{await ready();await p.screenshot({path:'qa-results/layout-'+name+'.png'});};
  const navVisible=()=>p.evaluate(()=>{
    const nav=document.querySelector('.sidebar nav').getBoundingClientRect();
    const b=document.querySelector('.sidebar [aria-current=page]').getBoundingClientRect();
    return b.top>=nav.top-1&&b.bottom<=nav.bottom+1;
  });
  await mkdir('qa-results',{recursive:true});
  await p.setViewport({width:1200,height:810});
  await p.goto(pathToFileURL(resolve('DiscordAsistan.html')).href);
  await ready();
  assert.equal(await p.$eval('.loginStoryFoot',(e,v)=>e.textContent.includes('V'+v),version),true);
  assert.ok(await p.$eval('.loginLocal',e=>e.getBoundingClientRect().bottom<=innerHeight),'Local entry fits the default desktop window');
  await shot('login');
  await click('Hesap bağlamadan devam et');await click('Genel bakış');
  const padding=await p.$$eval('.metrics>div',es=>es.map(e=>parseFloat(getComputedStyle(e).paddingLeft)));
  assert.ok(padding.every(v=>v>=16),'Both metric panels have inner spacing');
  await shot('home');
  await p.evaluate(()=>[...document.querySelectorAll('.navGroupToggle')].find(b=>b.textContent.includes('Kişiselleştirme')).click());
  await p.keyboard.down('Control');await p.keyboard.press('KeyK');await p.keyboard.up('Control');
  await p.waitForSelector('.commandPalette[open]');await p.type('.commandPalette input','AI Asistan');await p.keyboard.press('Enter');
  await p.waitForFunction(()=>document.querySelector('.sidebar [aria-current=page]')?.dataset.tool==='AI Asistan');
  await p.waitForFunction(()=>document.querySelector('.sidebar [aria-current=page]')?.offsetWidth>0);
  assert.ok(await navVisible(),'Palette opens the collapsed group and reveals the active tool');
  await p.setViewport({width:760,height:580});await click('Menü');
  assert.ok(await navVisible(),'Drawer opening reveals the active tool');
  const alignment=await p.evaluate(()=>({header:document.querySelector('main>header').getBoundingClientRect().bottom,drawer:document.querySelector('.sidebar.open').getBoundingClientRect().top}));
  assert.equal(alignment.drawer,alignment.header,'Drawer meets the header without overlap');
  await shot('drawer');await p.keyboard.press('Escape');
  await p.setViewport({width:1200,height:810});await click('Discord hesabını bağla');
  await p.type('#loginToken','fixture-layout-only');await click('Giriş yap');
  await click('Arkadaşlar');await p.waitForSelector('.friendsPanel .resourceRow');
  const friends=await p.evaluate(()=>{
    const input=document.querySelector('.friendsPanel>.search input').getBoundingClientRect();
    const row=document.querySelector('.friendsPanel .resourceRow').getBoundingClientRect();
    return {width:input.width, fits:row.right<=document.documentElement.clientWidth, removed:!document.querySelector('.friendsPanel>.fieldTools')};
  });
  assert.ok(friends.width>500&&friends.fits&&friends.removed,'Friend search and selectable cards fit without obsolete action forms');
  await shot('friends');
  await p.type('.friendsPanel>.search input','No matching person');
  await p.waitForFunction(()=>document.querySelector('.friendsPanel .empty')?.textContent.includes('Aramana uygun kişi yok'));
  await click('Aramayı temizle');await p.waitForSelector('.friendsPanel .resourceRow');
  await click('Sunucu Yönetimi');await p.waitForSelector('.managerFields textarea');
  const fields=await p.evaluate(()=>{
    const input=document.querySelector('.managerFields textarea').getBoundingClientRect();
    const select=document.querySelector('.managerFields select').getBoundingClientRect();
    return {top:Math.abs(input.top-select.top),height:select.height};
  });
  assert.ok(fields.top<2&&fields.height<60,'Selectors stay aligned beside a multiline field');
  await shot('manager');
  await click('Toplu DM');await p.waitForSelector('.dmComposeLayout');await ready();
  assert.ok(await p.$eval('.dmComposeLayout',e=>e.getBoundingClientRect().top<500),'DM editor is visible without excessive stacked margins');
  await shot('dm');
  await click('Konuşmalar');await p.click('.conversationSources button:last-child');
  await p.waitForSelector('.conversationStudio .resourceRow');await ready();
  assert.ok(await p.$eval('.conversationStudio .resourceRow',e=>e.getBoundingClientRect().top<750),'DM list starts within the default window');
  await shot('conversations');
  await p.type('.dmBackups .entitySearch input','No matching conversation');
  await p.waitForFunction(()=>document.querySelector('.dmBackups .empty')?.textContent.includes('Aramana uygun konuşma yok'));
  await click('Aramayı temizle');await p.waitForSelector('.dmBackups .resourceRow');
  await click('Konuşmalar');await p.click('.conversationSources button:first-child');await click('Yedekler ve devam eden işler');await click('Kanalları oku');await p.waitForSelector('.backupChannels input[type=checkbox]');
  const backupSearch=await p.$eval('.backupChannels .entitySearch input',e=>({width:e.getBoundingClientRect().width,height:e.getBoundingClientRect().height}));
  assert.ok(backupSearch.width>300&&backupSearch.height>=18,'Backup search does not inherit checkbox dimensions');
  await shot('backup');
  await click('Emojiler');
  assert.equal(await p.$eval('.content:not([hidden]) .intro h1',e=>e.textContent),'Emojiler');
  await shot('emoji');
  await click('Arşivler');await click('Şablon kütüphanesi');
  assert.equal(await p.$eval('.templateLibrary h2',e=>e.textContent),'Şablon kütüphanesi');
  await shot('templates');
  await click('Ayarlar');await click('GeceDüşük ışık için');await click('Arşivler');await click('Sohbet arşivleri');
  const placeholderContrast=await p.$eval('.search',e=>{
    const luminance=rgb=>rgb.match(/[\d.]+/g).slice(0,3).map(Number).map(v=>{v/=255;return v<=.04045?v/12.92:((v+.055)/1.055)**2.4}).reduce((sum,v,i)=>sum+v*[.2126,.7152,.0722][i],0);
    const text=luminance(getComputedStyle(e.querySelector('input'),'::placeholder').color),background=luminance(getComputedStyle(e).backgroundColor);
    return (Math.max(text,background)+.05)/(Math.min(text,background)+.05);
  });
  assert.ok(placeholderContrast>=4.5,'Dark search placeholder remains readable');
  await shot('dark-archive');
  await click('Hesap değiştir / Çıkış yap');await p.waitForSelector('.loginScreen');await ready();
  const loginContrast=await p.$eval('.loginHelp',e=>{
    const luminance=rgb=>rgb.match(/[\d.]+/g).slice(0,3).map(Number).map(v=>{v/=255;return v<=.04045?v/12.92:((v+.055)/1.055)**2.4}).reduce((sum,v,i)=>sum+v*[.2126,.7152,.0722][i],0);
    const text=luminance(getComputedStyle(e).color),background=luminance(getComputedStyle(document.querySelector('.loginScreen')).backgroundColor);
    return (Math.max(text,background)+.05)/(Math.min(text,background)+.05);
  });
  assert.ok(loginContrast>=4.5,'Dark login help remains readable');
  await shot('dark-login');
  await p.click('.pluginLogin>summary');
  await p.click('.pluginLogin details>summary');
  for(const [width,height] of [[760,580],[860,810],[1200,810],[1600,900]]){
    await p.setViewport({width,height});
    assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'No horizontal overflow at '+width);
    assert.ok(await p.$eval('.pluginClient select',e=>e.getBoundingClientRect().right<=document.documentElement.clientWidth),'Plugin login client selector fits at '+width);
  }
  assert.deepEqual(await p.evaluate(()=>window.writes),[]);
  assert.deepEqual(errors,[]);
  console.log('PASS login fit/version, metric padding, collapsed-group palette reveal, drawer alignment/visibility, friend forms, mixed-height management fields, DM spacing, emoji/title and template hierarchy, 760–1600px. Fixtures only; no remote writes.');
} finally {await browser.close();}
