import {invoke} from "@tauri-apps/api/core";
import {backupStore} from "./backup-store.ts";
import {diskAvailable,putBlob,ensureIndex} from "./archive-native.ts";
import type {BackupAsset,BackupJob} from "./backups.ts";
import {transcriptDay,transcriptMessage,transcriptCss,transcriptData,transcriptRuntime,transcriptIndex,type TranscriptPageInfo} from "./transcript-viewer.ts";
import {transcriptAvatars} from "./transcript-avatars.ts";
import {taskControls} from "./task-control.ts";
export async function exportLibrary(sources:BackupJob[],name:string,signal?:AbortSignal,progress:(text:string)=>void=()=>{}):Promise<boolean>{
 if(!await diskAvailable())return false;
 if(!sources.length)throw Error("Dışa aktarılacak yedek yok.");
 const controller=new AbortController(),stop=()=>controller.abort();signal?.throwIfAborted();signal?.addEventListener("abort",stop,{once:true});
 const release=taskControls.begin({key:crypto.randomUUID(),title:"Akışlı arşiv ZIP'i",detail:sources.length+" kayıt",route:{page:"Yedek kasası"},stop});
 try {const roots=[...new Set(sources.map(j=>j.incremental?.root||j.id))].sort();const locked=async(n:number):Promise<boolean>=>{if(n===roots.length)return writeLibrary(sources,name,controller.signal,progress);return navigator.locks.request("discordasistan-backup-series-"+roots[n],{ifAvailable:true},lock=>{if(!lock)throw Error("Yedek serisi başka bir işlemde açık.");return locked(n+1);});};return await locked(0);}finally{release();signal?.removeEventListener("abort",stop);}
}
async function writeLibrary(sources:BackupJob[],name:string,signal?:AbortSignal,progress:(text:string)=>void=()=>{}):Promise<boolean>{
 const ticket=await invoke<string|null>("archive_zip",{action:"begin",payload:{name}});if(!ticket)return true;
 const entry=async(path:string,text?:string,hash?:string)=>{signal?.throwIfAborted();await invoke("archive_zip",{action:"entry",payload:{ticket,path,text,hash}});};
 const avatars = transcriptAvatars(async (path, bytes) => {
  signal?.throwIfAborted();
  await invoke("archive_zip", {action:"entry", payload:{ticket,path,bytes:Array.from(bytes)}});
 }, signal);
 try{
  const manifest:{format:string;version:number;jobs:{job:BackupJob;assets:BackupAsset[];pages:{channel:string;index:number;path:string}[]}[]}={format:"discordasistan-library",version:1,jobs:[]};
  const catalog:(TranscriptPageInfo&{first:string})[]=[],channels=new Map<string,{id:string;name:string;messages:number}>(),written=new Set<string>();let messages=0;
  await entry("viewer/style.css",transcriptCss);await entry("viewer/app.js",transcriptRuntime);
  for(const source of sources){signal?.throwIfAborted();const job=await backupStore.get(source.id);await ensureIndex(job,backupStore,signal,n=>progress(n+" mesaj indeksleniyor…"));
   const assets:BackupAsset[]=[];for await(const asset of backupStore.iterateAssets!(job.id)){const a={...asset,data:undefined};if(asset.status==="saved"){a.diskHash=await putBlob(asset,signal);if(!written.has(a.diskHash)){await entry("media/"+a.diskHash,undefined,a.diskHash);written.add(a.diskHash);}}assets.push(a);}
   const assetsByMessage = new Map<string, BackupAsset[]>();
   for (const asset of assets) {
    const key = asset.channel + ":" + asset.message;
    const files = assetsByMessage.get(key) || [];
    files.push(asset.diskHash ? {...asset, key: "media/" + asset.diskHash} : asset);
    assetsByMessage.set(key, files);
   }
   const pages:{channel:string;index:number;path:string}[]=[];
   for await(const page of backupStore.iteratePages(job.id)){signal?.throwIfAborted();const path=`snapshots/${job.id}/messages/${page.channel}/page-${String(page.index+1).padStart(6,"0")}`;
    await entry(path+".json",JSON.stringify(page.messages));pages.push({channel:page.channel,index:page.index,path:path+".json"});
    const ordered = [...page.messages].sort((a,b) => BigInt(a.id) < BigInt(b.id) ? -1 : BigInt(a.id) > BigInt(b.id) ? 1 : 0);
    await avatars.prepare(ordered);
    const assetsFor = (message: { id: string }) => assetsByMessage.get(page.channel + ":" + message.id) || [];
    const rows = ordered.map(m => ({
     id: m.id, channel: page.channel, author: m.author.global_name || m.author.username, authorId: m.author.id,
     date: m.timestamp, day: transcriptDay(m.timestamp), text: m.content || "",
     attachments: Array.isArray(m.attachments) ? m.attachments.length : 0,
     embeds: Array.isArray(m.embeds) ? m.embeds.length : 0,
     html: transcriptMessage(m, assetsFor(m), avatars.path(m.author)),
    }));
    const dataPath=path+".js";await entry(dataPath,"window.transcriptPage("+transcriptData(rows)+");");catalog.push({path:dataPath,channel:page.channel,count:rows.length,first:rows[0]?.id||"0"});
    messages+=page.messages.length;progress(messages.toLocaleString("tr")+" mesaj ZIP'e yazıldı…");
   }
   for(const c of job.channels){const old=channels.get(c.id);channels.set(c.id,{id:c.id,name:c.name,messages:(old?.messages||0)+c.messages});}
   if((await backupStore.get(job.id)).revision!==job.revision)throw Error("Yedek dışa aktarma sırasında değişti; ZIP tamamlanmadı.");
   manifest.jobs.push({job,assets,pages});
  }
  catalog.sort((a,b)=>a.channel.localeCompare(b.channel)||(BigInt(a.first)<BigInt(b.first)?-1:BigInt(a.first)>BigInt(b.first)?1:a.path.localeCompare(b.path)));
  await entry("viewer/catalog.js","window.transcriptCatalog="+transcriptData({channels:[...channels.values()],pages:catalog})+";");
  const first=sources[0];const summary={...first,guild:{...first.guild,name:sources.length===1?first.guild.name:"Arşiv kütüphanesi · "+sources.length+" kayıt"},channels:[...channels.values()].map(c=>({...first.channels[0],...c}))};
  await entry("index.html",transcriptIndex(summary,manifest.jobs.every(s=>s.job.phase==="done"&&s.assets.every(a=>!s.job.attachments||a.status==="saved"))));
  await entry("manifest.json",JSON.stringify(manifest));signal?.throwIfAborted();
  await invoke("archive_zip",{action:"finish",payload:{ticket}});progress("ZIP ve SHA-256 bütünlük kontrolü tamamlandı.");return true;
 }catch(error){await invoke("archive_zip",{action:"cancel",payload:{ticket}}).catch(()=>{});throw error;}
}
