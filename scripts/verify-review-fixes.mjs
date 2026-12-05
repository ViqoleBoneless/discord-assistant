import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {revealTool} from './ui-navigation.mjs';
const {default:puppeteer}=await import(pathToFileURL(process.env.STUDIO_PUPPETEER).href);
const browser=await puppeteer.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});
try {
 const p=await browser.newPage(),errors=[];p.on('pageerror',e=>errors.push(e.message));
 await p.setViewport({width:1200,height:900});
 await p.setRequestInterception(true);p.on('request',r=>/^https?:/.test(r.url())?r.abort():r.continue());
 await p.evaluateOnNewDocument(()=>{
  window.isTauri=true;window.writes=[];window.downloads=0;window.historyReads=0;
  const good={id:'a'.repeat(64),name:'Healthy archive',count:1,imported:1};
  const bad={id:'b'.repeat(64),name:'Damaged archive',count:0,imported:2,error:'Bu arşiv okunamadı veya bozuk. Diğer arşivler kullanılabilir.'};
  window.__TAURI_INTERNALS__={invoke:async(cmd,args={})=>{
   if(cmd==='library')return[bad,good];if(cmd==='vault_list')return[];
   if(cmd==='open_archive'){assertSafe(args.id===good.id);return{entry:good,messages:[{author:'Person',text:'Healthy archive still opens',date:'2026-11-09T12:00:00Z'}]};}
   if(cmd==='manager_disconnect')return null;if(cmd==='manager_tick')return{errors:[]};
   if(cmd!=='native_request')throw Error('Unexpected '+cmd);
   const r=args.request,u=new URL(r.url),path=u.pathname.replace('/api/v10','');
   if(r.method!=='GET'){window.writes.push(path);throw Error('No live writes allowed');}
   const json=value=>({status:200,headers:{},body:JSON.stringify(value)});
   if(u.hostname==='cdn.discordapp.com'){window.downloads++;return{status:window.downloads===1?500:200,headers:{},body:window.downloads===1?[]:[97,98,99]};}
   if(path==='/users/@me')return json({id:'300',username:'Me'});
   if(path==='/users/@me/guilds')return json([{id:'100',name:'Fixture guild'}]);
   if(path==='/guilds/100/channels')return json([{id:'10',guild_id:'100',name:'general',type:0}]);
   if(path==='/channels/10/messages'){
    window.historyReads++;
    return json([500,499,498].filter(id=>!u.searchParams.has('before')||BigInt(id)<BigInt(u.searchParams.get('before'))).map((id,i)=>({id:String(id),channel_id:'10',content:'Body '+id,timestamp:'2026-11-09T12:00:00Z',author:{id:i===1?'402':'401',username:i===1?'deniz_b':'deniz_a',global_name:'Deniz'},attachments:i===0?[{id:'600',filename:'a.txt',size:3,url:'https://cdn.discordapp.com/attachments/10/600/a.txt'}]:[]})));
   }
   throw Error('Unexpected read '+path);
  }};
  function assertSafe(ok){if(!ok)throw Error('Damaged archive must not be opened');}
 });
 const click=async label=>{await revealTool(p,label);await p.waitForFunction(t=>[...document.querySelectorAll('button')].some(b=>b.offsetWidth&&!b.disabled&&b.textContent.trim()===t),{},label);await p.evaluate(t=>[...document.querySelectorAll('button')].find(b=>b.offsetWidth&&!b.disabled&&b.textContent.trim()===t).click(),label);};
 await p.goto(pathToFileURL(resolve('DiscordAsistan.html')).href);
 await p.type('#loginToken','fixture-only');await click('Giriş yap');
 await click('Arşivler');await p.waitForSelector('.record[aria-disabled="true"]');
 assert.match(await p.$eval('.record[aria-disabled="true"]',e=>e.textContent),/bozuk/);
 await p.evaluate(()=>[...document.querySelectorAll('.record')].find(e=>e.textContent.includes('Healthy archive')).click());
 await p.waitForFunction(()=>document.body.textContent.includes('Healthy archive still opens'));
 await click('Konuşmalar');await p.click('button[aria-label="Fixture guild"]');
 const inline='.inlineChannelBackup[data-channel="10"]';
 await p.waitForFunction(s=>document.querySelector(s+' .primary')&&!document.querySelector(s+' .primary').disabled,{},inline);
 await p.click(inline+' .primary');
 await p.waitForFunction(s=>[...document.querySelectorAll(s+' button')].some(b=>b.textContent==='Eksikleri yeniden dene'&&!b.disabled),{},inline);
 assert.equal(await p.$(inline+' .channelBackupCheck'),null);
 const first=await p.evaluate(()=>({downloads:window.downloads,reads:window.historyReads}));
 assert.equal(first.downloads,1);
 await p.evaluate(s=>[...document.querySelectorAll(s+' button')].find(b=>b.textContent==='Eksikleri yeniden dene').click(),inline);
 await p.waitForSelector(inline+' .channelBackupCheck');
 assert.equal(await p.evaluate(()=>window.downloads),2);
 assert.equal(await p.evaluate(()=>window.historyReads),first.reads,'Retry must not re-read completed message pages');
 assert.equal(await p.$$eval(inline+' button',bs=>bs.filter(b=>b.textContent==='Eksikleri yeniden dene').length),0);
 await click('Yedek kasası');await click('Yedeği aç');
 await p.waitForFunction(()=>document.querySelectorAll('.backupReaderFilters label:nth-child(2) option').length===3);
 const choices=await p.$$eval('.backupReaderFilters label:nth-child(2) option',rows=>rows.map(e=>({value:e.value,text:e.textContent})));
 assert.ok(choices.some(c=>c.value==='401'&&c.text.includes('Deniz')));assert.ok(choices.some(c=>c.value==='402'&&c.text.includes('Deniz')));
 await p.select('.backupReaderFilters label:nth-child(2) select','402');
 await p.waitForFunction(()=>document.querySelectorAll('.backupReaderMessages .message').length===1);
 assert.match(await p.$eval('.backupReaderMessages',e=>e.textContent),/Body 499/);
 await p.select('.backupReaderFilters label:nth-child(2) select','401');
 await p.waitForFunction(()=>document.querySelectorAll('.backupReaderMessages .message').length===2);
 assert.deepEqual(await p.evaluate(()=>window.writes),[]);
 await p.setViewport({width:760,height:580});assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=760));
 await p.screenshot({path:'qa-results/review-fixes-2.30.png'});
 await p.evaluate(()=>document.documentElement.dataset.theme='dark');await p.screenshot({path:'qa-results/review-fixes-2.30-dark.png'});
 assert.deepEqual(errors,[]);
 console.log('PASS damaged archive isolation, healthy archive opening, failed-attachment-only retry in the same job without re-reading messages, ID-based separation of same-name authors, no Discord writes, 760px light/dark layout. Mock services.');
}finally{await browser.close();}
