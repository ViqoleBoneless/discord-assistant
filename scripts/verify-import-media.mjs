import {revealTool} from "./ui-navigation.mjs";
import {installLocalLogin,loginLocal} from "./qa-login.mjs";
import assert from "node:assert/strict";import {writeFile,unlink} from "node:fs/promises";import {resolve} from "node:path";import {pathToFileURL} from "node:url";
import {makeBackup,advancePage} from "../src/backups.ts";import {exportBackup} from "../src/backup-export.ts";
const fixture=resolve(".qa-studio-import.zip"),invalid=resolve(".qa-studio-invalid.zip");
const original=makeBackup("1",{id:"2",name:"İçe aktarma denemesi"},[{id:"3",name:"genel"}],true);
const row={id:"4",content:"Yedek metni",timestamp:"2026-11-04T10:00:00Z",author:{id:"1",username:"test"},attachments:[{id:"5",filename:"test.txt",url:"https://cdn.discordapp.com/attachments/3/5/test.txt",size:3}]};
const next=advancePage(original,"3",[row]);next.job.phase="done";next.job.assetBytes=3;
const {bytes}=await exportBackup(next.job,[next.page],next.assets.map(a=>({...a,status:"saved",data:new Blob(["abc"])})));
await writeFile(fixture,bytes);await writeFile(invalid,new Uint8Array([0,1,2]));
const {default:puppeteer}=await import(pathToFileURL(process.env.STUDIO_PUPPETEER).href);
const browser=await puppeteer.launch({executablePath:"C:/Program Files/Google/Chrome/Application/chrome.exe",headless:true});
try{
 const p=await browser.newPage(),errors=[],media=[];p.on("pageerror",e=>errors.push(e.message));await p.setRequestInterception(true);
 p.on("request",r=>{if(r.url().startsWith("https://images.example.com/")){media.push({url:r.url(),headers:r.headers()});r.respond({status:200,contentType:"image/png",body:Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==","base64")});}else /^https?:/.test(r.url())?r.abort():r.continue();});
 await p.evaluateOnNewDocument(()=>{localStorage.setItem("discordasistan.webhook.v1",JSON.stringify({content:"Önizleme",embeds:[{title:"Görseller",image:{url:"https://images.example.com/large.png"},thumbnail:{url:"https://images.example.com/small.png"}}]}));});
 const click=async label=>{
    await revealTool(p, label);
await p.waitForFunction(s=>[...document.querySelectorAll("button")].some(b=>b.offsetWidth&&!b.disabled&&(b.textContent.trim() === s || b.getAttribute("aria-label") === s)),{},label);await p.evaluate(s=>[...document.querySelectorAll("button")].find(b=>b.offsetWidth&&!b.disabled&&(b.textContent.trim() === s || b.getAttribute("aria-label") === s)).click(),label);};
 await p.setViewport({width:1200,height:900});await installLocalLogin(p);await p.goto(pathToFileURL(resolve("DiscordAsistan.html")).href);await loginLocal(p);
 await click("Webhook Studio");await p.waitForSelector(".previewMedia");assert.equal(media.length,0);
 await p.evaluate(()=>document.querySelector(".previewMedia.image button").click());await p.waitForFunction(()=>document.querySelector(".previewMedia.image img")?.naturalWidth>0);
 assert.equal(media.length,1);assert.equal(media[0].headers.authorization,undefined);assert.ok(!media[0].headers.referer);
 await p.evaluate(async()=>{await document.fonts.ready;await Promise.all(document.getAnimations().map(a=>a.finished.catch(()=>{})));});await p.screenshot({path:"Webhook-Medya.png"});
 await click("Yedek kasası");await (await p.$('input[accept=".zip"]')).uploadFile(fixture);
 await p.waitForFunction(()=>document.querySelector('.content:not([hidden]) [role=status]')?.textContent.includes("ekleriyle içe aktarıldı"));
 assert.equal(await p.$$eval(".backupVaultRow",r=>r.length),1);await click("Yedeği aç");await p.waitForSelector(".backupReaderAsset button");
 assert.match(await p.$eval(".backupReaderMessages",e=>e.textContent),/Yedek metni/);
 await p.screenshot({path:"ZIP-Ice-Aktarma.png"});
 await click("Tüm yedekler");await (await p.$('input[accept=".zip"]')).uploadFile(fixture);await p.waitForFunction(()=>document.querySelector('.content:not([hidden]) [role=status]')?.textContent.includes("zaten cihazda"));
 assert.equal(await p.$$eval(".backupVaultRow",r=>r.length),1);
 await (await p.$('input[accept=".zip"]')).uploadFile(invalid);await p.waitForFunction(()=>document.querySelector('.content:not([hidden]) [role=status]')?.textContent.includes("boyutu geçersiz"));
 assert.equal(await p.$$eval(".backupVaultRow",r=>r.length),1);
 await p.reload();await loginLocal(p);await click("Yedek kasası");await p.waitForSelector(".backupVaultRow");assert.equal(await p.$$eval(".backupVaultRow",r=>r.length),1);
 await p.setViewport({width:390,height:844});assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=390));assert.deepEqual(errors,[]);
 console.log("PASS ZIP import into real IndexedDB with attachment/read/reload, duplicate and invalid import preserve existing archive; media zero network until explicit load, rendered image without authorization/referrer, narrow layout. External requests mocked.");
}finally{await browser.close();await unlink(fixture);await unlink(invalid);}
