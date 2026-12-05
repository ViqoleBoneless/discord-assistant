import test from "node:test";
import assert from "node:assert/strict";
import { DiscordClient, DiscordError } from "../src/discord.ts";
import { readMessage } from "../src/message-reader.ts";
import { purge } from "../src/purge.ts";
import { makeBackup, runBackup, storedBackupRetryable } from "../src/backups.ts";
import { createJournal, applyTemplate } from "../src/templates.ts";

const signal = () => new AbortController().signal;
const row = {id:"300", channel_id:"200", content:"fixture", timestamp:"2026-11-08T12:00:00Z", author:{id:"400",username:"Person"}, pinned:false};

test("Kopyalayıcı gerçek istemcinin 200 temel izin yanıtıyla belirsiz adım bırakmadan tamamlanır", async () => {
  let permissions="0",writes=0;
  const api=new DiscordClient("fixture",async(url,init)=>{
    if(init.method==="PATCH"){writes++;permissions=JSON.parse(init.body).permissions;return Response.json({id:"100",name:"@everyone",permissions});}
    if(url.endsWith("/roles"))return Response.json([{id:"100",name:"@everyone",permissions,color:0,position:0}]);
    if(url.endsWith("/channels"))return Response.json([]);
    throw Error("Unexpected "+url);
  });
  const template={format:"discord-assistant-template",version:1,source_guild_id:"200",name:"Fixture",roles:[{id:"200",name:"@everyone",permissions:"1024",color:0,position:0}],channels:[]};
  const journal=createJournal(template,"100","300",{reuse:true,skipMissingMembers:false,copyEveryone:true});
  await applyTemplate(api,journal,"300",signal(),()=>{},()=>{});
  assert.equal(writes,1);assert.equal(journal.pending,null);assert.equal(permissions,"1024");
});

test("Temel izin PATCH 200 makbuzunu doğrular; yanlış kimlik/izin ve 204 başarı sayılmaz", async () => {
  let calls = 0;
  const api = new DiscordClient("fixture", async (url, init) => {
    calls++; assert.ok(url.endsWith("/guilds/100/roles/100")); assert.equal(init.method, "PATCH");
    return Response.json({id:"100", permissions:JSON.parse(init.body).permissions});
  });
  assert.equal((await api.updateEveryone("100", "1024", signal())).permissions, "1024");
  assert.equal(calls, 1);
  for (const response of [Response.json({id:"101",permissions:"1024"}), Response.json({id:"100",permissions:"0"}), new Response(null,{status:204})]) {
    const api = new DiscordClient("fixture", async () => response);
    await assert.rejects(api.updateEveryone("100", "1024", signal()), /makbuzu/);
  }
});

test("Kullanıcı hesabı temizliği 20002 alternatifini kullanır ve mesaj değişmişse silmez", async () => {
  for (const changed of [false, true]) {
    const calls = [];
    const api = new DiscordClient("fixture", async (url, init) => {
      calls.push([url, init.method]);
      if (url.includes("?around=")) return Response.json([{...row, content:changed ? "edited" : row.content}]);
      if (init.method === "GET") return Response.json({code:20002},{status:403});
      return new Response(null,{status:204});
    });
    const result = await purge(api,"200",[row],signal(),()=>{});
    assert.equal(result.error, "");
    assert.equal(result.deleted.length, changed ? 0 : 1);
    assert.equal(result.changed.length, changed ? 1 : 0);
    assert.equal(calls.filter(([,m])=>m==="DELETE").length, changed ? 0 : 1);
  }
});

test("Genel 403 alternatife geçmez; yanlış kanal ve iptal yeni okuma/yazma başlatmaz", async () => {
  let around = 0;
  const api = {message:async()=>{throw new DiscordError("forbidden",403,50001);}, around:async()=>{around++;return[row];}};
  await assert.rejects(readMessage(api,"200","300"),/forbidden/); assert.equal(around,0);
  api.message=async()=>{throw new DiscordError("bot only",403,20002);};
  api.around=async()=>[{...row,channel_id:"999"}];
  await assert.rejects(readMessage(api,"200","300"),/kanal/);
  const stop = new AbortController();
  api.message=async()=>{stop.abort();throw new DiscordError("bot only",403,20002);};
  await assert.rejects(readMessage(api,"200","300",stop.signal),{name:"AbortError"}); assert.equal(around,0);
});

test("Süresi dolmuş ek kullanıcı hesabında around ile yenilenir, özgün işte kaydedilir", async () => {
  let job=makeBackup("400",{id:"100",name:"Fixture"},[{id:"200",name:"general"}],true);
  job.phase="attachments";job.channels[0].status="done";
  let asset={job:job.id,key:"attachments/200/500_a.txt",channel:"200",message:"300",id:"500",name:"a.txt",url:"https://cdn.discordapp.com/attachments/200/500/a.txt",size:3,status:"pending"};
  const fresh={...row,attachments:[{id:"500",url:asset.url+"?ex=a&is=b&hm=c"}]};
  const api=new DiscordClient("fixture",async url=>url.includes("?around=") ? Response.json([fresh]) : Response.json({code:20002},{status:403}));
  const store={get:async()=>structuredClone(job),update:async j=>(job=structuredClone(j)),assets:async()=>[asset],commitAsset:async(j,a)=>{asset=a;return job={...j,assetBytes:a.data.size};},commitPage:async()=>{throw Error("unexpected")}};
  let downloads=0;
  await runBackup(job.id,"400",store,api,async()=>++downloads===1?new Response(null,{status:403}):new Response("abc"),signal(),()=>{},async()=>{});
  assert.equal(downloads,2);assert.equal(asset.status,"saved");assert.equal(await asset.data.text(),"abc");assert.equal(job.phase,"done");
});

test("Yalnız başarısız ekler yeniden denenebilir; kalıcı atlamalar ve çevrimdışı kopyalar denenmez",async()=>{
  const job=makeBackup("400",{id:"100",name:"Fixture"},[{id:"200",name:"general"}],true);job.phase="done";job.channels[0].status="done";
  assert.equal(await storedBackupRetryable(job,{assets:async()=>[{status:"failed"}]}),true);
  assert.equal(await storedBackupRetryable(job,{assets:async()=>[{status:"skipped"}]}),false);
  assert.equal(await storedBackupRetryable({...job,imported:true},{assets:async()=>[{status:"failed"}]}),false);
  const store={assets:async()=>{throw Error("Must stream");},async *iterateAssets(){yield {status:"saved"};yield {status:"failed"};}};
  assert.equal(await storedBackupRetryable(job,store),true);
});
