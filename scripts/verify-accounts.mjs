import {revealTool} from "./ui-navigation.mjs";
import assert from "node:assert/strict";import {resolve} from "node:path";import {pathToFileURL} from "node:url";
const {default:puppeteer}=await import(pathToFileURL(process.env.STUDIO_PUPPETEER).href);
const browser=await puppeteer.launch({executablePath:"C:/Program Files/Google/Chrome/Application/chrome.exe",headless:true});
try{
 const p=await browser.newPage(),errors=[];p.on("pageerror",e=>errors.push(e.message));await p.setRequestInterception(true);p.on("request",r=>/^https?:/.test(r.url())?r.abort():r.continue());
 await p.evaluateOnNewDocument(()=>{
  window.isTauri=true;window.calls=[];window.holdOpen=false;window.mismatch=false;
  window.__TAURI_INTERNALS__={invoke:async(cmd,args={})=>{
   window.calls.push(cmd);
   const records=()=>JSON.parse(localStorage.getItem("fixture-vault")||"[]");
   if(cmd==="library")return [];
   if(cmd==="vault_list")return records().map(({token,...c})=>({...c,key:c.user_id,unavailable:false}));
   if(cmd==="vault_save"){localStorage.setItem("fixture-vault",JSON.stringify([...records().filter(c=>c.user_id!==args.credential.user_id),args.credential]));return;}
   if(cmd==="vault_remove"){localStorage.setItem("fixture-vault",JSON.stringify(records().filter(c=>c.user_id!==args.key)));return;}
   if(cmd==="vault_open"){const credential=records().find(c=>c.user_id===args.key);if(window.holdOpen)return new Promise(resolve=>{window.finishOpen=()=>resolve(credential);});return window.mismatch?{...credential,token:"fixture-other"}:credential;}
   if(cmd==="native_request"){
    const r=args.request,who=r.headers.authorization==="fixture-A"?"300":r.headers.authorization==="fixture-B"?"400":"999";
    const json=value=>({status:200,headers:{"content-type":"application/json"},body:JSON.stringify(value)});
    if(r.url.endsWith("/users/@me"))return json({id:who,username:who==="300"?"Hesap A":who==="400"?"Hesap B":"Başka hesap"});
    if(r.url.includes("/users/@me/guilds"))return json([{id:who==="300"?"301":"401",name:who==="300"?"A sunucusu":"B sunucusu"}]);
   }
   throw Error("Unknown fixture command");
  }};
 });
 const click=async label=>{
    await revealTool(p, label);
await p.waitForFunction(s=>[...document.querySelectorAll("button")].some(b=>b.offsetWidth&&!b.disabled&&(b.textContent.trim() === s || b.getAttribute("aria-label") === s)),{},label);await p.evaluate(s=>[...document.querySelectorAll("button")].find(b=>b.offsetWidth&&!b.disabled&&(b.textContent.trim() === s || b.getAttribute("aria-label") === s)).click(),label);};
 async function login(token,remember=true){await p.type('.connectionForm input[type=password]',token);assert.equal(await p.$eval('.loginRemember input',e=>e.checked),true);if(!remember)await p.click('.loginRemember input');await click("Giriş yap");await p.waitForSelector(".accountBar");}
 await p.setViewport({width:1200,height:900});await p.goto(pathToFileURL(resolve("DiscordAsistan.html")).href);
 await login("fixture-A",false);assert.equal(await p.evaluate(()=>window.calls.filter(c=>c==="vault_save").length),0);
 await click("Hesap değiştir / Çıkış yap");await login("fixture-A");await p.waitForFunction(()=>JSON.parse(localStorage.getItem("fixture-vault")).length===1);
 await click("Hesap değiştir / Çıkış yap");await login("fixture-B");await p.waitForFunction(()=>JSON.parse(localStorage.getItem("fixture-vault")).length===2);
 await p.reload();await p.waitForSelector(".accountBar");
 assert.equal(await p.$eval(".accountBar strong",e=>e.textContent),"Hesap B");
 assert.equal(await p.evaluate(()=>window.calls.filter(c=>c==="vault_open").length),1);
 await click("Hesap değiştir / Çıkış yap");await p.click(".savedAccounts summary");await click("Bu hesapla bağlan");await p.waitForSelector(".accountBar");
 assert.equal(await p.$eval(".accountBar strong",e=>e.textContent),"Hesap A");assert.match(await p.$eval(".guildList",e=>e.textContent),/A sunucusu/);
 await p.reload();await p.waitForSelector(".accountBar");assert.equal(await p.$eval(".accountBar strong",e=>e.textContent),"Hesap A");
 await click("Hesap değiştir / Çıkış yap");await p.click(".savedAccounts summary");await p.evaluate(()=>window.holdOpen=true);await click("Bu hesapla bağlan");await p.waitForFunction(()=>window.finishOpen);await click("İptal");const reads=await p.evaluate(()=>window.calls.filter(c=>c==="native_request").length);await p.evaluate(()=>{window.finishOpen();window.holdOpen=false;});await p.waitForFunction(()=>!document.querySelector('.connectionForm .primary').disabled || document.querySelector('.connectionForm input[type=password]').value==="");
 assert.equal(await p.evaluate(()=>window.calls.filter(c=>c==="native_request").length),reads);assert.equal(await p.$(".accountBar"),null);
 await p.evaluate(()=>window.mismatch=true);await click("Bu hesapla bağlan");await p.waitForFunction(()=>[...document.querySelectorAll(".workspaceStatus")].some(e=>e.textContent.includes("eşleşmiyor")));
 assert.equal(await p.$(".accountBar"),null);await p.evaluate(()=>window.mismatch=false);
 await click("Kaldır");await p.waitForSelector("dialog[open]");await click("Vazgeç");assert.equal(await p.evaluate(()=>JSON.parse(localStorage.getItem("fixture-vault")).length),2);
 await click("Kaldır");await p.waitForSelector("dialog[open] input");await p.type("dialog[open] input","ONAYLA");await click("Onaylanan işlemi uygula");await p.waitForFunction(()=>JSON.parse(localStorage.getItem("fixture-vault")).length===1);await click("Kapat");
 await p.reload();await p.waitForFunction(()=>document.querySelector(".savedAccounts summary").textContent.includes("1"));assert.equal(await p.evaluate(()=>window.calls.filter(c=>c==="vault_open").length),0);
 await p.screenshot({path:"Sifreli-Hesaplar.png"});await p.setViewport({width:390,height:844});assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=390));assert.deepEqual(errors,[]);
 console.log("PASS default save, opt-out, session restore, saved-account switch, explicit logout, cancellation, identity validation, removal, narrow viewport. Mock credentials only.");
}finally{await browser.close();}
