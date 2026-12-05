import {revealTool} from "./ui-navigation.mjs";
import assert from "node:assert/strict";import {resolve} from "node:path";import {pathToFileURL} from "node:url";
const {default:puppeteer}=await import(pathToFileURL(process.env.STUDIO_PUPPETEER).href);
const browser=await puppeteer.launch({executablePath:"C:/Program Files/Google/Chrome/Application/chrome.exe",headless:true});
try{
 const p=await browser.newPage(),errors=[];p.on("pageerror",e=>errors.push(e.message));await p.setRequestInterception(true);p.on("request",r=>/^https?:/.test(r.url())?r.abort():r.continue());
 await p.evaluateOnNewDocument(()=>{
  window.isTauri=true;window.posts=[];window.__TAURI_INTERNALS__={invoke:async(cmd,args)=>{
   if(cmd==="library")return [{name:"Test arşivi",count:12}];
   if(cmd==="presence_status")return {connected:false,application_id:null};
   if(cmd!=="native_request")throw Error("Unknown command");
   const r=args.request,url=r.url,json=v=>({status:200,headers:{"content-type":"application/json"},body:JSON.stringify(v)});
   if(r.method==="POST"){window.posts.push({url,body:JSON.parse(r.body)});if(url.endsWith("/users/@me/channels"))return json({id:"500",type:1,recipients:[{id:JSON.parse(r.body).recipient_id}]});return new Promise(resolve=>{window.finishDM=()=>resolve(json({id:"600",channel_id:"500",nonce:JSON.parse(r.body).nonce,author:{id:"300"}}));});}
   if(url.endsWith("/users/@me"))return json({id:"300",username:"Test"});
   if(url.includes("/users/@me/guilds"))return json([]);
   if(url.endsWith("/relationships"))return json([{id:"301",type:1,user:{id:"301",username:"Bir"}},{id:"302",type:1,user:{id:"302",username:"İki"}}]);
   throw Error("Unknown URL");
  }};
 });
 const click=async label=>{
    await revealTool(p, label);
await p.waitForFunction(s=>[...document.querySelectorAll("button")].some(b=>b.offsetWidth&&!b.disabled&&(b.textContent.trim() === s || b.getAttribute("aria-label") === s)),{},label);await p.evaluate(s=>[...document.querySelectorAll("button")].find(b=>b.offsetWidth&&!b.disabled&&(b.textContent.trim() === s || b.getAttribute("aria-label") === s)).click(),label);};
 await p.setViewport({width:1200,height:900});await p.goto(pathToFileURL(resolve("DiscordAsistan.html")).href);
 await p.type(".connectionForm input","mock-only");await click("Giriş yap");await click("Terminal");await p.type('input[aria-label="Uygulama komutu"]',"arşivler");await p.keyboard.press("Enter");await p.waitForFunction(()=>document.querySelector(".terminalOutput").textContent.includes("12 mesaj"));
 await click("Konuşmalar");await click("Terminal");assert.match(await p.$eval(".terminalOutput",e=>e.textContent),/12 mesaj/);
 await click("Toplu DM");await p.waitForSelector(".dmRecipients input");
 await p.$$eval(".dmRecipients input",inputs=>inputs.forEach(i=>i.click()));await p.type(".dmStudio textarea","Merhaba");
 await click("Gönderimi incele");await p.waitForSelector("dialog[open]");assert.equal(await p.evaluate(()=>window.posts.length),0);await click("Kapat");assert.equal(await p.evaluate(()=>window.posts.length),0);
 await click("Gönderimi incele");await p.waitForSelector("dialog[open] input");await p.type("dialog[open] input","GÖNDER");await click("Seçilenlere gönder");await p.waitForFunction(()=>window.finishDM);
 await click("Durdur");await p.evaluate(()=>window.finishDM());await p.waitForFunction(()=>document.querySelector(".dmStudio>[role=status]").textContent.includes("Durduruldu"));
 assert.equal(await p.evaluate(()=>window.posts.length),2);assert.deepEqual(await p.evaluate(()=>JSON.parse(localStorage.getItem("discordasistan.dm.v1")).targets.map(t=>t.state)),["sent","pending"]);
 await click("Kapat");await p.screenshot({path:"Toplu-DM.png"});await p.reload();await p.type(".connectionForm input","mock-only");await click("Giriş yap");await click("Toplu DM");
 assert.equal(await p.evaluate(()=>window.posts.length),0);assert.match(await p.$eval(".dmReceipt",e=>e.textContent),/Gönderildi/);
 await p.setViewport({width:390,height:844});assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=390));assert.deepEqual(errors,[]);
 console.log("PASS terminal service query/history, DM preview cancel with zero POST, stop during in-flight send preserves receipt and halts next recipient, reload never auto sends, narrow layout. All external requests blocked.");
}finally{await browser.close();}
