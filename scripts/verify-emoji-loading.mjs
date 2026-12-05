import assert from "node:assert/strict";
import {resolve} from "node:path";
import {pathToFileURL} from "node:url";
import {revealTool} from "./ui-navigation.mjs";
const {default:puppeteer}=await import(pathToFileURL(process.env.STUDIO_PUPPETEER).href);
const browser=await puppeteer.launch({executablePath:"C:/Program Files/Google/Chrome/Application/chrome.exe",headless:true});
try {
  const p=await browser.newPage(),errors=[];
  p.on("pageerror",e=>errors.push(e.message));
  await p.setRequestInterception(true);
  p.on("request",r=>/^https?:/.test(r.url())?r.abort():r.continue());
  await p.evaluateOnNewDocument(()=>{
    window.isTauri=true;window.requests=[];window.mediaDelay=0;window.listDelay=0;
    window.__TAURI_INTERNALS__={invoke:async(cmd,args={})=>{
      if(cmd==="library"||cmd==="vault_list")return [];
      if(cmd!=="native_request")throw Error("Unexpected bridge command: "+cmd);
      const r=args.request,u=r.url;window.requests.push(u);
      const json=body=>({status:200,headers:{"content-type":"application/json"},body:JSON.stringify(body)});
      if(u.endsWith("/users/@me"))return json({id:"300",username:"Test"});
      if(u.includes("/users/@me/guilds"))return json([{id:"100",name:"Emoji sunucusu"}]);
      if(u.endsWith("/100/channels"))return json([]);
      if(u.endsWith("/users/@me/channels"))return json([]);
      if(u.endsWith("/100/emojis")){
        await new Promise(r=>setTimeout(r,window.listDelay));
        return json(Array.from({length:55},(_,i)=>({id:String(i+1),name:"emoji_"+(i+1),animated:i===54})));
      }
      if(u.endsWith("/channels/200/messages/201"))return json({id:"201",channel_id:"200",content:"<:message_emoji:99>",author:{id:"300",username:"Test"},timestamp:"2026-11-07T00:00:00Z"});
      if(u.startsWith("https://cdn.discordapp.com/emojis/")){
        if(Object.keys(r.headers).length)throw Error("CDN credential leak");
        await new Promise(r=>setTimeout(r,window.mediaDelay));
        if(u.endsWith("/2.png"))return {status:404,headers:{},body:"missing"};
        return {status:200,headers:{"content-type":u.endsWith("gif")?"image/gif":"image/png"},body:[...atob(u.endsWith("gif")?"R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7":"iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==")].map(c=>c.charCodeAt(0))};
      }
      throw Error("Unexpected URL: "+u);
    }};
  });
  async function click(label){await revealTool(p,label);await p.waitForFunction(s=>[...document.querySelectorAll("button")].some(b=>b.offsetWidth&&!b.disabled&&(b.textContent.trim()===s||b.getAttribute("aria-label")===s)),{},label);await p.evaluate(s=>[...document.querySelectorAll("button")].find(b=>b.offsetWidth&&!b.disabled&&(b.textContent.trim()===s||b.getAttribute("aria-label")===s)).click(),label);}
  const count=fragment=>p.evaluate(fragment=>window.requests.filter(u=>u.includes(fragment)).length,fragment);
  await p.setViewport({width:1200,height:900});
  await p.goto(pathToFileURL(resolve("DiscordAsistan.html")).href);
  await p.type("#loginToken","mock-only");await click("Giriş yap");await click("Emojiler");
  await click("Mesajdan");await click("Sunucudan");
  assert.equal(await count("/100/emojis"),0,"Opening/switching sources must not load lists");
  await click("Emojileri getir");await p.waitForSelector(".emojiTile");
  await p.waitForFunction(()=>document.querySelector('.emojiGrid').getAttribute('aria-busy')==='false');
  assert.equal(await count("cdn.discordapp.com/emojis/"),24,"Only first-page previews load automatically");
  assert.equal(await p.$$eval(".emojiTile",els=>els.length),24);
  assert.equal(await p.$$eval(".emojiTile img",els=>els.length),23,"One failed emoji must not block remaining previews");
  assert.match(await p.$eval('.emojiGrid',e=>e.textContent),/Önizleme yüklenemedi/);
  await click("Sonraki emojiler");await p.waitForFunction(()=>document.querySelectorAll('.emojiTile img').length===24);
  await click("Sonraki emojiler");await p.waitForFunction(()=>document.querySelectorAll('.emojiTile img').length===7&&[...document.querySelectorAll('.emojiTile img')].every(i=>i.naturalWidth>0));
  assert.equal(await count("cdn.discordapp.com/emojis/"),55,"Later pages load their own previews");
  await click("Mesajdan");await p.type('input[aria-label="Emoji için mesaj bağlantısı"]',"https://discord.com/channels/100/200/201");
  await click("Sunucudan");assert.equal(await count("/100/emojis"),1,"Cached source is reused");
  await p.evaluate(()=>window.mediaDelay=500);
  await click("Sonraki emojiler");await click("Mesajdan");
  assert.equal(await p.$('.emojiArchive'),null,"Source switch works during preview loading");
  await click("Emojileri getir");await p.waitForFunction(()=>document.querySelector('.emojiTile strong')?.textContent===':message_emoji:');
  await new Promise(r=>setTimeout(r,600));
  assert.equal(await p.$$eval('.emojiTile img',els=>els.length),1,"New source loads its own preview while late old-source previews are ignored");
  await click("Sunucudan");
  await p.evaluate(()=>window.listDelay=500);
  await click("Listeyi yenile");await click("Mesajdan");
  await new Promise(r=>setTimeout(r,600));
  assert.equal(await p.$eval('.emojiTile strong',e=>e.textContent),':message_emoji:',"Late list response cannot replace selected source");
  await p.setViewport({width:760,height:580});
  assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=760));
  await p.evaluate(()=>document.documentElement.setAttribute('data-theme','dark'));
  await p.screenshot({path:"qa-results/emoji-responsive.png"});
  assert.deepEqual(errors,[]);
  console.log("PASS: explicit list reads, source cache, automatic page-only previews without global navigation lock, all 55 previews, isolated media failure, source switch during loads, late response protection, 760px layout; mocked API, external HTTP blocked.");
} finally {await browser.close();}
