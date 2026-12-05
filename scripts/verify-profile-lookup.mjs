import assert from 'node:assert/strict';
import {resolve} from 'node:path';import {pathToFileURL} from 'node:url';
import {revealTool} from './ui-navigation.mjs';
const {default:puppeteer}=await import(pathToFileURL(process.env.STUDIO_PUPPETEER).href);
const browser=await puppeteer.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});
try{
 const p=await browser.newPage(),errors=[];p.on('pageerror',e=>errors.push(e.message));await p.setRequestInterception(true);p.on('request',r=>/^https?:/.test(r.url())?r.abort():r.continue());
 await p.evaluateOnNewDocument(()=>{
  window.isTauri=true;window.reads=[];window.writes=[];window.saves=[];localStorage.setItem('discordasistan.language','tr');
  window.__TAURI_INTERNALS__={invoke:async(cmd,args={})=>{
   if(['library','vault_list'].includes(cmd))return [];
   if(cmd==='export_begin'){window.saves.push({name:args.name,bytes:[]});return 'fixture-save';}
   if(cmd==='export_chunk'){window.saves.at(-1).bytes.push(...args.bytes);return;}
   if(cmd==='export_finish')return;
   if(cmd==='export_cancel')throw Error('Unexpected save cancellation');
   if(cmd!=='native_request')throw Error('Unexpected '+cmd);
   const r=args.request,url=new URL(r.url);
   if(url.hostname==='cdn.discordapp.com'){
    if(r.headers.authorization)throw Error('CDN received token');
    return {status:200,headers:{'content-type':url.pathname.endsWith('.gif')?'image/gif':'image/png'},body:[71,73,70,56]};
   }
   const path=url.pathname.replace('/api/v10','');
   if(r.method!=='GET'){window.writes.push(path);throw Error('No writes expected');}
   window.reads.push(path+url.search);const json=body=>({status:200,headers:{},body:JSON.stringify(body)});
   if(path==='/guilds/500')return json({id:'500',name:'Test Server',description:'Server description',icon:'ab'.repeat(16),banner:'a_'+'cd'.repeat(16),approximate_member_count:42,approximate_presence_count:12,premium_tier:2,premium_subscription_count:7});
   if(path==='/guilds/501')return json({id:'501',name:'No Images',icon:null,banner:null});
   if(path==='/guilds/502')return {status:403,headers:{},body:'{"code":50001}'};
   if(path==='/users/@me')return json({id:'300',username:'Me'});
   if(path==='/users/@me/guilds')return json([]);
   if(path==='/users/@me/relationships')return json([{id:'402',type:2,user:{id:'402',username:'BlockedContact'}}]);
   if(path==='/users/@me/channels')return json([{id:'100',type:1,recipients:[{id:'403',username:'DmContact'}]}]);
   if(/^\/users\/\d+\/profile$/.test(path)){
    const id=path.split('/')[2];
    if(id==='401')return json({user:{id,avatar:'ab'.repeat(16),banner:'a_'+'cd'.repeat(16),username:'ProfileUser',global_name:'Visible profile',public_flags:64},user_profile:{bio:'Public biography',pronouns:'they/them',accent_color:12345}});
    if(id==='406'){await new Promise(resolve=>setTimeout(resolve,900));return json({user:{id,username:'LateUser'}});}
    if(id==='407')return json({user:{id,username:'CurrentUser'}});
    return {status:id==='405'?404:403,headers:{},body:JSON.stringify({code:50001})};
   }
   if(/^\/users\/\d+$/.test(path))return {status:403,headers:{},body:'{"code":50001}'};
   throw Error('Unexpected path '+path);
  }};
 });
 const click=async label=>{await revealTool(p,label);await p.waitForFunction(t=>[...document.querySelectorAll('button')].some(b=>b.offsetWidth&&!b.disabled&&b.textContent.trim()===t),{},label);await p.evaluate(t=>[...document.querySelectorAll('button')].find(b=>b.offsetWidth&&!b.disabled&&b.textContent.trim()===t).click(),label);};
 const input='.inspectorStudio .hookInput input';
 const enter=async value=>{await p.click(input);await p.keyboard.down('Control');await p.keyboard.press('A');await p.keyboard.up('Control');await p.keyboard.press('Backspace');await p.type(input,value);};
 await p.setViewport({width:1200,height:900});await p.goto(pathToFileURL(resolve('DiscordAsistan.html')).href);await p.type('#loginToken','fixture-only');await click('Giriş yap');await click('Profil & ID');await click('Kullanıcı');
 await enter('401');await p.waitForFunction(()=>document.querySelector('.inspectorCard')?.textContent.includes('Visible profile'),{timeout:5000}).catch(async error=>{console.log(await p.evaluate(()=>({reads:window.reads,content:document.querySelector('.inspectorStudio')?.textContent,input:document.querySelector('.inspectorStudio input')?.value,selected:[...document.querySelectorAll('.inspectorStudio [aria-pressed=true]')].map(e=>e.textContent)})));throw error;});assert.match(await p.$eval('.inspectorCard',e=>e.textContent),/Public biography/);assert.match(await p.$eval('.inspectorCard',e=>e.textContent),/Bravery/);
 assert.equal(await p.evaluate(()=>window.reads.includes('/users/401')),false,'User token never uses the restricted bot endpoint');
 await p.evaluate(async()=>{await document.fonts.ready;await Promise.all(document.getAnimations().filter(a=>a.effect.getTiming().iterations!==Infinity).map(a=>a.finished.catch(()=>{})));});await p.screenshot({path:'qa-results/Profil-Sorgusu-2.29.png'});
 await click('Profil fotoğrafını indir');await p.waitForFunction(()=>window.saves.length===1&&document.querySelector('.workspaceStatus')?.textContent.includes('kaydedildi'));
 await click('Banneri indir');await p.waitForFunction(()=>window.saves.length===2&&document.querySelector('.workspaceStatus')?.textContent.includes('kaydedildi'));
 assert.deepEqual(await p.evaluate(()=>window.saves.map(s=>s.name)),['user-401-avatar.png','user-401-banner.gif']);
 assert.deepEqual(await p.evaluate(()=>window.saves[0].bytes),[71,73,70,56]);
 await click('Sunucu');await enter('500');await p.waitForFunction(()=>document.querySelector('.inspectorCard')?.textContent.includes('Test Server'));
 assert.match(await p.$eval('.inspectorCard',e=>e.textContent),/42.*üye/s);assert.match(await p.$eval('.inspectorCard',e=>e.textContent),/Server description/);
 await click('Profil fotoğrafını indir');await p.waitForFunction(()=>window.saves.length===3&&document.querySelector('.workspaceStatus')?.textContent.includes('kaydedildi'));
 await click('Banneri indir');await p.waitForFunction(()=>window.saves.length===4&&document.querySelector('.workspaceStatus')?.textContent.includes('kaydedildi'));
 assert.deepEqual(await p.evaluate(()=>window.saves.slice(2).map(s=>s.name)),['guild-500-avatar.png','guild-500-banner.gif']);
 await p.screenshot({path:'qa-results/Sunucu-Profil-Indirme.png'});
 await p.setViewport({width:760,height:580});assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=760));
 await p.screenshot({path:'qa-results/Sunucu-Profil-Indirme-760.png'});
 await enter('501');await p.waitForFunction(()=>document.querySelector('.inspectorCard')?.textContent.includes('No Images'));assert.match(await p.$eval('.inspectorCard',e=>e.textContent),/bulunmuyor/);
 await enter('502');await p.waitForFunction(()=>document.querySelector('.workspaceStatus')?.textContent.includes('üyeliğini'));assert.equal(await p.$('.inspectorCard'),null);
 await click('Kullanıcı');
 await enter('402');await p.waitForFunction(()=>document.querySelector('.inspectorCard')?.textContent.includes('BlockedContact'),{timeout:5000}).catch(async error=>{console.log(await p.evaluate(()=>({reads:window.reads,content:document.querySelector('.inspectorStudio')?.textContent,input:document.querySelector('.inspectorStudio input')?.value})));throw error;});assert.match(await p.$eval('.inspectorCard',e=>e.textContent),/sınırlı bilgiler/);
 await enter('403');await p.waitForFunction(()=>document.querySelector('.inspectorCard')?.textContent.includes('DmContact'));assert.match(await p.$eval('.inspectorCard',e=>e.textContent),/Mevcut DM konuşmaları/);
 await enter('404');await p.waitForFunction(()=>document.querySelector('.inspectorStudio .workspaceStatus')?.textContent.includes('paylaşmıyor'));assert.equal(await p.$('.inspectorCard'),null);assert.doesNotMatch(await p.$eval('.inspectorStudio .workspaceStatus',e=>e.textContent),/^Error:/);
 await enter('405');await p.waitForFunction(()=>document.querySelector('.inspectorStudio .workspaceStatus')?.textContent.includes('bulunamadı'));
 await enter('406');await p.waitForFunction(()=>window.reads.some(path=>path.startsWith('/users/406/profile')));await enter('407');await p.waitForFunction(()=>document.querySelector('.inspectorCard')?.textContent.includes('CurrentUser'));assert.doesNotMatch(await p.$eval('.inspectorCard',e=>e.textContent),/LateUser/);
 assert.deepEqual(await p.evaluate(()=>window.writes),[]);
 await p.setViewport({width:760,height:580});assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=760));await p.evaluate(()=>document.documentElement.dataset.theme='dark');await p.screenshot({path:'qa-results/Profil-Sorgusu-2.29-Dark.png'});
 assert.deepEqual(errors,[]);console.log('PASS guild ID/counts/missing assets/access errors, four avatar/banner downloads preserve bytes and filenames without CDN token, user-profile endpoint despite denied basic endpoint, nested profile/bio/badges, blocked contact and DM fallbacks, clear denied/missing errors, late-result isolation, zero Discord writes and dark/light 760px layout. Fake services.');
}finally{await browser.close();}
