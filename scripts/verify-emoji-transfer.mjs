import {revealTool} from "./ui-navigation.mjs";
import assert from "node:assert/strict";import {resolve} from "node:path";import {pathToFileURL} from "node:url";
const {default:puppeteer}=await import(pathToFileURL(process.env.STUDIO_PUPPETEER).href);
const browser=await puppeteer.launch({executablePath:"C:/Program Files/Google/Chrome/Application/chrome.exe",headless:true});
try{const p=await browser.newPage(),errors=[];p.on("pageerror",e=>errors.push(e.message));await p.setRequestInterception(true);p.on("request",r=>/^https?:/.test(r.url())?r.abort():r.continue());
await p.evaluateOnNewDocument(()=>{window.isTauri=true;window.posts=[];window.__TAURI_INTERNALS__={invoke:async(cmd,args={})=>{
 if(cmd==="library"||cmd==="vault_list")return [];if(cmd!=="native_request")throw Error("Unknown command");
 const r=args.request,u=r.url,json=b=>({status:200,headers:{"content-type":"application/json"},body:JSON.stringify(b)});
 if(r.method==="POST"){window.posts.push({url:u,body:JSON.parse(r.body)});localStorage.setItem("fixture-target",JSON.stringify([{id:"10",name:"hello"},{id:"11",name:"wave"}]));return json({id:"11",name:"wave"});}
 if(u.endsWith("/users/@me"))return json({id:"300",username:"Test"});
 if(u.includes("/users/@me/guilds"))return json([{id:"100",name:"Kaynak"},{id:"200",name:"Hedef"}]);
 if(u.endsWith("/100/channels"))return json([]);
 if(u.endsWith("/100/emojis"))return json([{id:"1",name:"hello"},{id:"2",name:"wave"}]);
 if(u.endsWith("/200/emojis"))return json(JSON.parse(localStorage.getItem("fixture-target")||'[{"id":"10","name":"hello"}]'));
 if(u.startsWith("https://cdn.discordapp.com/emojis/")){if(Object.keys(r.headers).length)throw Error("CDN credential leak");return {status:200,headers:{"content-type":"image/png"},body:[137,80,78,71,13,10,26,10,1]};}
 throw Error("Unexpected URL");}};});
const click=async label=>{
    await revealTool(p, label);
await p.waitForFunction(s=>[...document.querySelectorAll("button")].some(b=>b.offsetWidth&&!b.disabled&&(b.textContent.trim() === s || b.getAttribute("aria-label") === s)),{},label);await p.evaluate(s=>[...document.querySelectorAll("button")].find(b=>b.offsetWidth&&!b.disabled&&(b.textContent.trim() === s || b.getAttribute("aria-label") === s)).click(),label);};
async function login(){await p.type(".connectionForm input[type=password]","mock-only");await click("Giriş yap");await click("Kaynak");await click("Emojiler");await click("Emojileri getir");await p.waitForSelector(".emojiTransfer summary");await p.click(".emojiTransfer summary");}
await p.setViewport({width:1200,height:1000});await p.goto(pathToFileURL(resolve("DiscordAsistan.html")).href);await login();await p.select(".emojiTransfer select","200");await click("Aktarımı incele · 2 emoji");await p.waitForSelector("dialog[open]");await click("Vazgeç");assert.equal(await p.evaluate(()=>window.posts.length),0);
await click("Aktarımı incele · 2 emoji");await p.waitForSelector("dialog[open] input");await p.type("dialog[open] input","ONAYLA");await click("Onaylanan işlemi uygula");await p.waitForFunction(()=>document.querySelector("dialog[open] [role=status]").textContent.includes("2/2 emoji eşlendi"));
assert.equal(await p.evaluate(()=>window.posts.length),1);assert.equal(await p.evaluate(()=>window.posts[0].body.name),"wave");assert.match(await p.evaluate(()=>window.posts[0].body.image),/^data:image\/png;base64,/);await click("Kapat");await p.reload();await login();assert.equal(await p.evaluate(()=>window.posts.length),0);assert.match(await p.$eval(".emojiTransfer",e=>e.textContent),/2\/2 eşleme/);
await p.setViewport({width:390,height:844});assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=390));assert.deepEqual(errors,[]);console.log("PASS reviewed emoji transfer, cancel zero writes, same-name target preserved, single media upload, persisted receipt and no replay on reload, narrow layout. All API responses mocked.");
}finally{await browser.close();}
