import {revealTool} from "./ui-navigation.mjs";
import {pathToFileURL as moduleUrl} from 'node:url'; const {default:puppeteer}=await import(moduleUrl(process.env.STUDIO_PUPPETEER).href);
import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
const b=await puppeteer.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});
try{
const p=await b.newPage();const errors=[];p.on('pageerror',e=>errors.push(e.message));
await p.setRequestInterception(true);p.on('request',r=>/^https?:/.test(r.url())?r.abort():r.continue());
await p.evaluateOnNewDocument(()=>{
window.fetch=async(url,opts)=>{
if(opts.signal.aborted)throw new DOMException('Aborted','AbortError');
if(url.includes('generativelanguage'))return Response.json({candidates:[{finishReason:'STOP',content:{parts:[{text:'Topluluğa hoş geldin.'}]}}]});
if(url.endsWith('/users/@me'))return Response.json({id:'123',username:'Deneme hesabı'});
if(url.includes('/users/@me/guilds'))return Response.json([{id:'345',name:'Tasarım topluluğu'}]);
if(url.endsWith('/channels'))return Response.json([{id:'456',name:'genel',type:0}]);
if(url.endsWith('/roles'))return Response.json([{id:'567',name:'Moderatör',position:1,permissions:'8',color:0}]);
if(url.endsWith('/emojis'))return Response.json([{id:'678',name:'studio'}]);
if(url.includes('/messages?'))return Response.json([{id:'999',content:'Birlikte tasarlıyoruz.',timestamp:'2026-11-04T12:00:00Z',author:{id:'123',username:'Deneme hesabı'}}]);
throw Error('Unexpected API');
};
});
const click=async label=>{
    await revealTool(p, label);
await p.waitForFunction(s=>[...document.querySelectorAll('button')].some(b=>b.offsetWidth&&!b.disabled&&(b.textContent.trim() === s || b.getAttribute("aria-label") === s)),{},label);return p.evaluate(s=>{const btn=[...document.querySelectorAll('button')].find(b=>b.offsetWidth&&!b.disabled&&(b.textContent.trim() === s || b.getAttribute("aria-label") === s));if(!btn)throw Error(s);btn.click()},label);};
await p.setViewport({width:1200,height:810});await p.goto(pathToFileURL(resolve('DiscordAsistan.html')).href);
await p.type('.connectionForm input[type=password]','mock-token');await click('Giriş yap');
await p.waitForSelector('.guildList');await click('Tasarım topluluğu');await p.waitForSelector('.resourceRow');await click('Mesajları aç');await p.waitForSelector('.resourcePanel .message');
assert.ok(await p.$('.resourcePanel .inlineChannelBackup'));
assert.equal(await p.$$eval('.resourcePanel button',bs=>bs.some(b=>b.textContent.includes('Kütüphaneye kaydet'))),false);
assert.ok(await p.$$eval('.resourcePanel button',bs=>bs.some(b=>b.textContent.includes('Yüklenen 1 mesajı JSON indir'))));
await p.evaluate(async()=>{await document.fonts.ready;await Promise.all(document.getAnimations().map(a=>a.finished.catch(()=>{})))});
await p.screenshot({path:'Discord-Calisma-Alani.png'});
await click('Arşivler');assert.equal(await p.$('.record'),null);
await click('Konuşmalar');await click('Kanallara dön');assert.ok(await p.$('.guildList button[aria-label="Tasarım topluluğu"]'));await p.type('.guildList input','tasarim');assert.equal(await p.$$eval('.guildList button',bs=>bs.length),1);
await click('Emojiler');await click('Emojileri getir');await p.waitForFunction(()=>document.querySelector('.emojiTile')?.textContent.includes('studio'));
await click('Hesap değiştir / Çıkış yap');assert.equal(await p.$('.guildList'),null);
assert.doesNotMatch(await p.evaluate(()=>JSON.stringify(localStorage)),/mock-token/);
await p.type('#loginToken','mock-token');await click('Giriş yap');await click('AI Asistan');await p.type('.assistantConfig input[type=password]','mock-api-key');await p.type('.assistantComposer textarea','Bir duyuru yaz');await click('Gönder');await p.waitForSelector('.assistantThread .model');
assert.match(await p.$eval('.assistantThread',e=>e.textContent),/Topluluğa/);
assert.doesNotMatch(await p.evaluate(()=>JSON.stringify(localStorage)),/mock-api-key/);
await p.setViewport({width:390,height:844});assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=390));
assert.deepEqual(errors,[]);
console.log('PASS account connection, server search, channel/emoji browsing, full-backup entry and scoped JSON export without partial library capture, disconnect, AI conversation and narrow layout. All remote responses mocked.');
}finally{await b.close()}
