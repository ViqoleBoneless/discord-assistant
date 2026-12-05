import {invoke,isTauri} from "@tauri-apps/api/core";
import type {BackupAsset,BackupJob,BackupPage} from "./backups.ts";
import type {BackupFilter,BackupSearch,ReaderStore} from "./backup-reader.ts";
let available:Promise<boolean>|undefined;
export function diskAvailable(){return available??=isTauri()?invoke<{version:number}>("archive_capabilities").then(r=>r.version===1).catch(()=>false):Promise.resolve(false);}
export const indexCommand=<T>(action:string,payload:Record<string,unknown>)=>invoke<T>("archive_index",{action,payload});
export async function configureBackup(job:BackupJob){if(await diskAvailable()){const status=await invoke<{settings:{max_file_bytes:number;max_bytes:number}}>("archive_storage",{action:"status",payload:{}});job.fileLimit=status.settings.max_file_bytes;job.totalFileLimit=status.settings.max_bytes;}return job;}
export async function ensureIndex(job:BackupJob,store:ReaderStore,signal?:AbortSignal,progress:(n:number)=>void=()=>{}){
 if(await indexCommand<boolean>("ready",{job:job.id,revision:job.revision}))return;
 const generation=crypto.randomUUID();let count=0;
 await indexCommand("begin",{job:job.id,revision:job.revision,generation});
 try{for await(const page of store.iteratePages(job.id)){signal?.throwIfAborted();await indexCommand("feed",{generation,channel:page.channel,index:page.index,messages:page.messages});progress(count+=page.messages.length);}
  signal?.throwIfAborted();const fresh=await store.get(job.id);if(fresh.revision!==job.revision)throw Error("Yedek indeksleme sırasında değişti.");
  await indexCommand("finish",{generation,metadata:job});
 }catch(error){await indexCommand("cancel",{generation}).catch(()=>{});throw error;}
}
export async function indexedSearch(sources:BackupJob[],store:ReaderStore,filter:BackupFilter,offset:number,limit:number,signal?:AbortSignal,progress?:(n:number)=>void):Promise<BackupSearch|null>{
 if(!await diskAvailable())return null;
 const current:BackupJob[]=[];for(const source of sources){signal?.throwIfAborted();const fresh=await store.get(source.id);await ensureIndex(fresh,store,signal,progress);current.push(fresh);}
 const result=await indexCommand<BackupSearch>("search",{jobs:current.map(s=>s.id),filter,offset,limit});signal?.throwIfAborted();for(const source of current)if((await store.get(source.id)).revision!==source.revision)throw Error("Yedek arama sırasında değişti. Yeniden ara.");return result;
}
export async function diskDownload(asset:BackupAsset,signal:AbortSignal){
 const request=crypto.randomUUID(),cancel=()=>{void invoke("archive_cancel",{request}).catch(()=>{});};signal.throwIfAborted();signal.addEventListener("abort",cancel,{once:true});
 try{return await invoke<{diskHash:string;size:number}>("archive_media_download",{input:{job:asset.job,key:asset.key,url:asset.url,size:asset.size,request,metadata:{...asset,data:undefined}}});}
 finally{signal.removeEventListener("abort",cancel);}
}
export async function putBlob(asset:BackupAsset,signal?:AbortSignal){
 if(asset.diskHash)return asset.diskHash;if(!asset.data)throw Error("Ek dosya verisi eksik.");
 const ticket=await invoke<string>("archive_upload",{action:"begin",payload:{job:asset.job,key:asset.key,size:asset.data.size}});
 try{for(let offset=0;offset<asset.data.size;offset+=256*1024){signal?.throwIfAborted();const bytes=Array.from(new Uint8Array(await asset.data.slice(offset,offset+256*1024).arrayBuffer()));await invoke("archive_upload",{action:"chunk",payload:{ticket,bytes}});}
  return (await invoke<{diskHash:string}>("archive_upload",{action:"finish",payload:{ticket,metadata:{...asset,data:undefined,status:"saved"}}})).diskHash;
 }catch(error){await invoke("archive_upload",{action:"cancel",payload:{ticket}}).catch(()=>{});throw error;}
}
export async function readDiskBlob(asset:BackupAsset,limit=8*1024*1024){
 if(asset.data)return asset.data;if(!asset.diskHash||asset.size>limit)throw Error("Bu büyük eki akışlı ZIP ile dışa aktar.");
 const chunks:Uint8Array<ArrayBuffer>[]=[];for(let offset=0;offset<asset.size;offset+=1024*1024){const bytes=await invoke<number[]>("archive_media_read",{hash:asset.diskHash,offset,length:Math.min(1024*1024,asset.size-offset)});if(!bytes.length)throw Error("Yerel ek dosya eksik.");chunks.push(new Uint8Array(bytes));}return new Blob(chunks);
}
export async function* nativePages(job:string):AsyncGenerator<BackupPage>{for(let offset=0;;offset+=25){const pages=await indexCommand<BackupPage[]>("pages",{job,offset});if(!pages.length)return;yield* pages;}}
