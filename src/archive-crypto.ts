import {invoke,isTauri} from "@tauri-apps/api/core";
const CHUNK=1024*1024,enc=new TextEncoder(),dec=new TextDecoder();
const bytes=(a:Uint8Array)=>new Uint8Array(a);
const hex=(a:Uint8Array)=>Array.from(a,b=>b.toString(16).padStart(2,"0")).join("");
const unhex=(s:string)=>new Uint8Array(s.match(/../g)!.map(s=>parseInt(s,16)));
export type StreamWriter={write(bytes:Uint8Array):Promise<void>;close():Promise<void>;abort():Promise<void>};
export async function saveWriter(name:string):Promise<StreamWriter|null>{
 if(!isTauri())throw Error("Akışlı şifreleme için Windows uygulamasını kullan.");
 const ticket=await invoke<string|null>("export_begin",{name:name.replace(/[\\/:*?"<>|\x00-\x1f]/g,"_")});if(!ticket)return null;
 return {async write(data){for(let start=0;start<data.length;start+=256*1024)await invoke("export_chunk",{ticket,bytes:Array.from(data.subarray(start,start+256*1024))});},close:()=>invoke("export_finish",{ticket}),abort:()=>invoke("export_cancel",{ticket})};
}
async function key(password:string,salt:Uint8Array,usage:KeyUsage){const material=await crypto.subtle.importKey("raw",enc.encode(password),"PBKDF2",false,["deriveKey"]);return crypto.subtle.deriveKey({name:"PBKDF2",salt:bytes(salt),iterations:600000,hash:"SHA-256"},material,{name:"AES-GCM",length:256},false,[usage]);}
function nonce(prefix:Uint8Array,index:number){const iv=new Uint8Array(12);iv.set(prefix);new DataView(iv.buffer).setUint32(8,index);return iv;}
function frameSize(n:number){const a=new Uint8Array(4);new DataView(a.buffer).setUint32(0,n);return a;}
export async function encryptArchive(file:File,password:string,writer:StreamWriter,signal?:AbortSignal,progress:(percent:number)=>void=()=>{}){
 try{if(password.length<12)throw Error("Arşiv parolası en az 12 karakter olmalı.");if(file.size>1024**4)throw Error("Arşiv 1 TB sınırını aşıyor.");const salt=crypto.getRandomValues(new Uint8Array(16)),prefix=crypto.getRandomValues(new Uint8Array(8));
  const header=enc.encode(JSON.stringify({format:"discordasistan-encrypted",version:1,name:file.name,size:file.size,chunk:CHUNK,salt:hex(salt),nonce:hex(prefix),iterations:600000}));const digest=await crypto.subtle.digest("SHA-256",header);const secret=await key(password,salt,"encrypt");
  await writer.write(enc.encode("DASENC1\n"));await writer.write(frameSize(header.length));await writer.write(header);
  const count=Math.max(1,Math.ceil(file.size/CHUNK));for(let index=0;index<count;index++){signal?.throwIfAborted();const input=await file.slice(index*CHUNK,(index+1)*CHUNK).arrayBuffer();const aad=new Uint8Array(36);aad.set(new Uint8Array(digest));aad.set(frameSize(index),32);const encrypted=new Uint8Array(await crypto.subtle.encrypt({name:"AES-GCM",iv:nonce(prefix,index),additionalData:aad,tagLength:128},secret,input));await writer.write(frameSize(encrypted.length));await writer.write(encrypted);progress(Math.round((index+1)/count*100));}await writer.close();
 }catch(error){await writer.abort().catch(()=>{});throw error;}
}
export async function encryptedHeader(file:File){if(dec.decode(await file.slice(0,8).arrayBuffer())!=="DASENC1\n")throw Error("Studio şifreli arşivi bekleniyor.");const n=new DataView(await file.slice(8,12).arrayBuffer()).getUint32(0);if(n>4096||n<2||12+n>file.size)throw Error("Şifreli arşiv başlığı geçersiz.");const raw=new Uint8Array(await file.slice(12,12+n).arrayBuffer());const h=JSON.parse(dec.decode(raw));if(h.format!=="discordasistan-encrypted"||h.version!==1||h.chunk!==CHUNK||h.iterations!==600000||typeof h.name!=="string"||h.name.length>300||!Number.isSafeInteger(h.size)||h.size<0||h.size>1024**4||typeof h.salt!=="string"||!/^[a-f0-9]{32}$/.test(h.salt)||typeof h.nonce!=="string"||!/^[a-f0-9]{16}$/.test(h.nonce))throw Error("Şifreli arşiv ayarları geçersiz.");return{h,raw,offset:12+n};}
export async function decryptArchive(file:File,password:string,writer:StreamWriter,signal?:AbortSignal,progress:(percent:number)=>void=()=>{}){
 try{const{h,raw,offset:start}=await encryptedHeader(file);const digest=await crypto.subtle.digest("SHA-256",bytes(raw));const secret=await key(password,unhex(h.salt),"decrypt");let offset=start,total=0;const count=Math.max(1,Math.ceil(h.size/CHUNK));
  for(let index=0;index<count;index++){signal?.throwIfAborted();if(offset+4>file.size)throw Error("Şifreli arşiv eksik.");const length=new DataView(await file.slice(offset,offset+4).arrayBuffer()).getUint32(0);offset+=4;const expected=Math.min(CHUNK,h.size-index*CHUNK)+16;if(length!==expected||offset+length>file.size)throw Error("Şifreli arşiv parçası eksik veya değişmiş.");const input=await file.slice(offset,offset+length).arrayBuffer();offset+=length;const aad=new Uint8Array(36);aad.set(new Uint8Array(digest));aad.set(frameSize(index),32);let data:ArrayBuffer;try{data=await crypto.subtle.decrypt({name:"AES-GCM",iv:nonce(unhex(h.nonce),index),additionalData:aad,tagLength:128},secret,input);}catch{throw Error("Parola yanlış veya arşiv bütünlüğü bozuk; çıktı kaydedilmedi.");}await writer.write(new Uint8Array(data));total+=data.byteLength;progress(Math.round((index+1)/count*100));}
  if(offset!==file.size||total!==h.size)throw Error("Şifreli arşiv uzunluğu uyuşmuyor.");await writer.close();
 }catch(error){await writer.abort().catch(()=>{});throw error;}
}
