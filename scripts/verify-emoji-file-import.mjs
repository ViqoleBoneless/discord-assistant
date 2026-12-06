import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {mkdir,writeFile} from 'node:fs/promises';
import {zipSync,strToU8} from 'fflate';
import {revealTool} from './ui-navigation.mjs';
const {default:puppeteer}=await import(pathToFileURL(process.env.STUDIO_PUPPETEER).href);
const png=Uint8Array.from(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==','base64'));
const gif=Uint8Array.from(Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7','base64'));
await mkdir('qa-results',{recursive:true});
const zip=resolve('qa-results/emoji-import-fixture.zip');
const pagedZip=resolve('qa-results/emoji-import-paged-fixture.zip');
await writeFile(zip,zipSync({'smile.png':png,'folder/wave.gif':gif,'bad.png':strToU8('not an image'),'notes.txt':strToU8('ignored')}));
await writeFile(pagedZip,zipSync(Object.fromEntries(Array.from({length:25},(_,i)=>['emoji_'+i+'.png',png]))));
const browser=await puppeteer.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});
try{
 const p=await browser.newPage(),errors=[];p.on('pageerror',e=>errors.push(e.message));await p.setRequestInterception(true);p.on('request',r=>/^https?:/.test(r.url())?r.abort():r.continue());
 await p.evaluateOnNewDocument(()=>{
  window.isTauri=true;window.posts=[];window.exports=[];window.mediaReads=0;window.target=[{id:'900',name:'smile'}];window.targetAdmin=true;
  window.__TAURI_INTERNALS__={invoke:async(cmd,args={})=>{
   if(['library','vault_list'].includes(cmd))return [];
   if(cmd==='export_begin'){window.exports.push({name:args.name,bytes:0});return 'export-fixture';}
   if(cmd==='export_chunk'){window.exports.at(-1).bytes+=args.bytes.length;return;}
   if(cmd==='export_finish'||cmd==='export_cancel')return;
   if(cmd!=='native_request')throw Error('Unexpected command '+cmd);
   const r=args.request,url=r.url,json=body=>({status:200,headers:{},body:JSON.stringify(body)});
   if(r.method==='POST'){const body=JSON.parse(r.body);window.posts.push(body);const created={id:'901',name:body.name};window.target.push(created);return json(created);}
   if(url.endsWith('/users/@me'))return json({id:'300',username:'Emoji test'});
   if(url.includes('/users/@me/guilds'))return json([
    {id:'100',name:'Source',owner:true},
    {id:'200',name:'Target',permissions:window.targetAdmin?'9':'1'},
    {id:'300',name:'Member only',permissions:'1'},
    {id:'400',name:'Unknown permissions'},
    {id:'500',name:'Invalid permissions',permissions:'invalid'},
    {id:'600',name:'Can create expressions',permissions:'8796093022208'},
   ]);
   if(url.endsWith('/100/emojis'))return json([{id:'1',name:'smile'}]);
   if(url.endsWith('/200/emojis'))return json(window.target);
   if(url.startsWith('https://cdn.discordapp.com/emojis/')){window.mediaReads++;return {status:200,headers:{},body:[...atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==')].map(c=>c.charCodeAt(0))};}
   throw Error('Unexpected URL '+url);
  }};
 });
 const click=async text=>{await revealTool(p,text);await p.waitForFunction(t=>[...document.querySelectorAll('button')].some(b=>b.offsetWidth&&!b.disabled&&b.textContent.trim()===t),{},text);await p.evaluate(t=>[...document.querySelectorAll('button')].find(b=>b.offsetWidth&&!b.disabled&&b.textContent.trim()===t).click(),text);};
 await p.setViewport({width:1200,height:900});await p.goto(pathToFileURL(resolve('DiscordAsistan.html')).href);
 await p.type('#loginToken','fixture-only');await click('Giriş yap');await click('Emojiler');await click('Emojileri getir');await p.waitForSelector('.emojiTile img');
 assert.equal(await p.evaluate(()=>window.mediaReads),1);
 await click('Seçilenleri arşivle');await p.waitForFunction(()=>window.exports.length===1&&window.exports[0].bytes>0);
 await p.waitForFunction(()=>[...document.querySelectorAll('.emojiArchive button.primary')].some(b=>b.textContent.trim()==='ZIP indir'&&!b.disabled));
 assert.equal(await p.evaluate(()=>window.exports[0].name),'emojis_100.zip');
 await click('Dosyadan');const input=await p.$('input[aria-label="Emoji ZIP veya görsel dosyaları"]');await input.uploadFile(pagedZip);
 await p.waitForSelector('.emojiFilePager');
 assert.deepEqual(await p.$$eval('.emojiFileImport .emojiTransfer option',options=>options.map(o=>o.value)),['','100','200']);
 for(const width of [1200,760]){
  await p.setViewport({width,height:900});
  assert.ok(await p.evaluate(()=>{
   const review=document.querySelector('.emojiFileImport .emojiTransfer button.primary').getBoundingClientRect();
   const pager=document.querySelector('.emojiFilePager').getBoundingClientRect();
   return pager.top-review.bottom>=16 && document.documentElement.scrollWidth<=window.innerWidth;
  }));
 }
 await click('Sonraki dosyalar');
 assert.equal(await p.$$('.emojiFileImport .emojiTile').then(rows=>rows.length),1);
 await click('Önceki dosyalar');
 assert.equal(await p.$$('.emojiFileImport .emojiTile').then(rows=>rows.length),24);
 await p.setViewport({width:1200,height:900});
 await input.uploadFile(zip);
 await p.waitForFunction(()=>document.querySelector('.emojiFileImport [role=status]')?.textContent.includes('2 emoji hazır'));
 assert.equal(await p.$$('.emojiFileImport .emojiTile').then(rows=>rows.length),2);
 assert.equal(await p.$('.emojiFilePager'),null);
 const mediaReads=await p.evaluate(()=>window.mediaReads);
 await p.select('.emojiFileImport .emojiTransfer select','200');await click('Aktarımı incele · 2 emoji');await click('Vazgeç');assert.equal(await p.evaluate(()=>window.posts.length),0);
 await p.screenshot({path:'qa-results/Emoji-Dosyadan-2.24.png'});
 await click('Aktarımı incele · 2 emoji');
 await p.evaluate(()=>{window.targetAdmin=false;});
 await p.type('dialog[open] input','ONAYLA');await click('Onaylanan işlemi uygula');
 await p.waitForFunction(()=>document.querySelector('dialog[open] [role=status]')?.textContent.includes('Hedef sunucuda yönetici yetkisi gerekli.'));
 assert.equal(await p.evaluate(()=>window.posts.length),0);
 await click('Kapat');
 await p.evaluate(()=>{window.targetAdmin=true;});
 await click('Aktarımı incele · 2 emoji');await p.type('dialog[open] input','ONAYLA');await click('Onaylanan işlemi uygula');
 await p.waitForFunction(()=>document.querySelector('dialog[open] [role=status]')?.textContent.includes('2/2 emoji eşlendi'));
 assert.equal(await p.evaluate(()=>window.posts.length),1);assert.equal(await p.evaluate(()=>window.posts[0].name),'wave');
 assert.match(await p.evaluate(()=>window.posts[0].image),/^data:image\/gif;base64,/);
 assert.equal(await p.evaluate(()=>window.mediaReads),mediaReads,'Local upload never fetches CDN bytes');
 const receipt=await p.evaluate(()=>JSON.parse(localStorage.getItem('discordasistan.emoji.file-transfer.v1')));
 assert.ok(receipt.items.every(item=>!('bytes' in item)&&!('mime' in item)));
 await click('Kapat');await p.setViewport({width:760,height:580});assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=760));
 await p.evaluate(()=>document.documentElement.dataset.theme='dark');await p.screenshot({path:'qa-results/Emoji-Dosyadan-2.24-Dark.png'});
 assert.deepEqual(errors,[]);console.log('PASS automatic first-page previews and ZIP save, prominent primary download, ZIP file previews, invalid-image report, review/cancel zero writes, same-name preservation, local GIF upload, metadata-only receipt, no CDN import requests, dark/light 760px layout. All services mocked.');
}finally{await browser.close();}
