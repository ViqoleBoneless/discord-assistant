import {ComponentEditor} from "./ComponentEditor";
import {useEffect,useRef,useState} from "react";
import {invoke,isTauri} from "@tauri-apps/api/core";
import {targetFrom} from "./delivery";
import {validate,editableWebhookMessage,type Draft} from "./webhook";
import {validateComponents} from "./webhook-components";
import {putBlob,indexCommand} from "./archive-native";
import {OperationDialog,type Operation} from "./OperationDialog";
import {taskControls} from "./task-control";
export function WebhookAdvanced({draft,mode="classic",onModeChange,onBusyChange}:{draft:Draft;mode?:"classic"|"v2";onModeChange?:(mode:"classic"|"v2")=>void;onBusyChange?:(busy:boolean)=>void}){
 const [componentPending,setComponentPending]=useState(false);
 const v2=mode==="v2",setV2=(value:boolean)=>onModeChange?.(value?"v2":"classic");
 const[address,setAddress]=useState(""),[message,setMessage]=useState(""),[raw,setRaw]=useState(()=>{try{const saved=localStorage.getItem('discordasistan.webhook.components.v1');if(saved){validateComponents(JSON.parse(saved));return saved;}}catch{}return '[{"type":10,"content":"Yeni duyuru"}]';}),[classic,setClassic]=useState<Draft|null>(null),[files,setFiles]=useState<File[]>([]),[retained,setRetained]=useState<{id:string;filename:string}[]>([]),[status,setStatus]=useState(""),[busy,setBusy]=useState(false),[operation,setOperation]=useState<Operation|null>(null),[until,setUntil]=useState(0);const input=useRef<HTMLInputElement>(null),v2Message=useRef("");
 useEffect(()=>{onBusyChange?.(busy||componentPending);},[busy,componentPending,onBusyChange]);
 useEffect(()=>{try{validateComponents(JSON.parse(raw));localStorage.setItem('discordasistan.webhook.components.v1',raw);}catch{}},[raw]);
 async function fetchMessage(){setBusy(true);const release=taskControls.begin({key:crypto.randomUUID(),title:"Webhook mesajını getir",detail:"Mesaj "+message,route:{page:"Webhook Studio"}});try{const target=targetFrom(address);if(!/^[1-9]\d{0,19}$/.test(message))throw Error("Mesaj kimliğini gir.");const r=await invoke<any>("webhook_exchange",{address:target.url,method:"GET",message,payload:{},files:[]});if(r.status===429){setUntil(Date.now()+Number(r.retryAfter||1)*1000);throw Error("Hız sınırı; "+r.retryAfter+" saniye bekle.");}if(r.status!==200||r.message?.webhook_id!==target.id||r.message?.id!==message)throw Error("Webhook mesajı doğrulanamadı (HTTP "+r.status+").");const m=r.message;if(m.flags&32768)validateComponents(m.components);v2Message.current=m.flags&32768?m.id:"";setRetained((m.attachments||[]).map((a:any)=>({id:a.id,filename:a.filename})));setV2(!!(m.flags&32768));if(m.flags&32768)setRaw(JSON.stringify(m.components,null,2));else setClassic(editableWebhookMessage(m));setStatus("Mesaj getirildi; değişiklikler gönderilene kadar Discord'da uygulanmaz.");}catch(e){setStatus(String(e));}finally{release();setBusy(false);}}
 function prepare(edit:boolean){try{if(componentPending)throw Error("JSON değişikliklerini uygula veya geri al.");if(Date.now()<until)throw Error("Webhook hız sınırının dolmasını bekle.");const target=targetFrom(address),id=edit?message:"";if(edit&&!/^[1-9]\d{0,19}$/.test(id))throw Error("Düzenlenecek mesaj kimliğini gir.");if(edit&&id===v2Message.current&&!v2)throw Error("Components V2 bayrağı kaldırılamaz; mesajı V2 olarak düzenle.");if(files.length+(edit?retained.length:0)>10||files.reduce((n,f)=>n+f.size,0)>25*1024*1024)throw Error("En çok 10 dosya ve toplam 25 MiB ek seç.");let payload:any;if(v2){if(files.length||retained.length)throw Error("Components V2 gönderiminde ek dosyaları kaldır; görsellerde HTTPS adresi kullan.");payload={flags:32768,components:validateComponents(JSON.parse(raw)),...(edit?{content:null,embeds:null,attachments:[]}:{} )};}else{payload=structuredClone(classic||draft);validate(payload,{attachments:!!(files.length||(edit&&retained.length))});if(edit)payload.attachments=retained;}
 const snapshot=files.slice();setOperation({title:edit?"Webhook mesajını düzenle":"Dosyalı / bileşenli webhook gönder",detail:"Webhook "+target.id+(id?" · Mesaj "+id:"")+" · "+(v2?"Components V2":snapshot.length+" yeni dosya · "+JSON.stringify(payload).slice(0,300))+". Etiket bildirimleri kapalı. "+(edit?retained.length+" mevcut ek korunacak.":""),run:async()=>{const job=crypto.randomUUID();try{const uploaded=[];for(let i=0;i<snapshot.length;i++){const f=snapshot[i],hash=await putBlob({job,key:"attachments/1/"+i+"_file",channel:"1",message:"1",id:String(i+1),name:f.name,size:f.size,url:"",status:"saved",data:f} as any);uploaded.push({hash,name:f.name});}const r=await invoke<any>("webhook_exchange",{address:target.url,method:edit?"PATCH":"POST",message:id,payload,files:uploaded});if(r.status===429){setUntil(Date.now()+Number(r.retryAfter||1)*1000);throw Error("Hız sınırı; "+r.retryAfter+" saniye bekle. İstek yeniden gönderilmedi.");}if(r.status>=500)throw Error("Sonuç belirsiz; kanalı kontrol et. Otomatik tekrar yapılmadı.");if(r.status!==200||!r.message?.id||edit&&r.message.id!==id)throw Error("Gönderim doğrulanamadı (HTTP "+r.status+").");setMessage(r.message.id);v2Message.current=v2?r.message.id:"";return "Mesaj doğrulandı: "+r.message.id;}finally{await indexCommand("remove",{job}).catch(()=>{});}}});}catch(e){setStatus(String(e));}}
 if(!isTauri())return v2?<><ComponentEditor raw={raw} onChange={setRaw} disabled={false}/><p className="resourceHint">Gönderim ve mesaj düzenleme Windows EXE sürümünde kullanılabilir.</p></>:null;
 return (
   <details key={mode} open={v2 || undefined} className="settingsSection webhookAdvanced">
     <summary>{v2 ? "Components V2 tasarımı ve gönderim" : "Dosyalar ve mesaj düzenleme"}</summary>
     <p className="resourceHint">
       Klasik gönderimde yukarıdaki taslak kullanılır. V2'de metin, galeri, bölüm, kapsayıcı ve bağlantı düğmeleri desteklenir. Webhook adresi yalnızca bu ekran açıkken bellekte tutulur.
     </p>
     {v2 && <ComponentEditor raw={raw} onChange={setRaw} disabled={busy} onPending={setComponentPending} />}
     <label className="hookInput">
       Webhook adresi
       <input type="password" autoComplete="off" value={address} disabled={busy} onChange={(e) => {
         setAddress(e.target.value);
         v2Message.current = "";
         setClassic(null);
         setRetained([]);
       }} />
     </label>
     <label className="hookInput">
       Mesaj kimliği
       <input value={message} disabled={busy} onChange={(e) => setMessage(e.target.value.trim())} />
     </label>
     <div className="fieldTools">
       <button className="textButton" disabled={busy || componentPending || !address || !message} onClick={() => void fetchMessage()}>Mesajı getir</button>
       {!v2 && <>
         <button className="textButton" disabled={busy} onClick={() => {
           setClassic(null);
           setRetained([]);
         }}>Yukarıdaki taslağı kullan</button>
         <button className="textButton" disabled={busy} onClick={() => input.current?.click()}>Ek dosya seç</button>
       </>}
     </div>
     {!v2 && <>
       {classic && <label className="hookInput">
         Getirilen mesajın içeriği
         <textarea value={classic.content || ""} disabled={busy} onChange={(e) => setClassic({ ...classic, content: e.target.value })} />
       </label>}
       <input ref={input} hidden type="file" multiple onChange={(e) => {
         setFiles(Array.from(e.target.files || []));
         e.target.value = "";
       }} />
     </>}
     {files.map((f, i) => <p key={i}>
       {f.name} · {(f.size / 1024 / 1024).toFixed(1)} MiB{" "}
       <button className="textButton" disabled={busy} onClick={() => setFiles(files.filter((_, j) => j !== i))}>Kaldır</button>
     </p>)}
     {retained.map((f) => <p key={f.id}>
       {f.filename} · mevcut ek{" "}
       <button className="textButton" disabled={busy} onClick={() => setRetained(retained.filter((a) => a.id !== f.id))}>Gönderimden kaldır</button>
     </p>)}
     <div className="fieldTools">
       <button className="textButton" disabled={busy || componentPending || !address} onClick={() => prepare(false)}>Yeni gönderimi incele</button>
       <button className="textButton" disabled={busy || componentPending || !address || !message} onClick={() => prepare(true)}>Düzenlemeyi incele</button>
     </div>
     <p role="status">{status}</p>
     <OperationDialog operation={operation} onClose={() => setOperation(null)} onBusy={setBusy} onJob={(j) => setStatus(j.message)} route={{ page: "Webhook Studio" }} />
   </details>
 );
}
