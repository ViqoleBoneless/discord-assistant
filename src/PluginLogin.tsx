import {useEffect,useRef,useState} from "react";
import { readSourceWorkspace } from "./source-workspace";
import {invoke} from "@tauri-apps/api/core";

export function PluginLogin({desktop,busy,onCredential}:{desktop:boolean;busy:boolean;onCredential:(token:string)=>Promise<void>}) {
  const [waiting,setWaiting]=useState(false),[message,setMessage]=useState("");
  type Source={variant:string;label:string;path:string;root:string;installed:boolean;valid:boolean;exists:boolean;ready:boolean;applied:string[]};
  const [sources,setSources]=useState<Source[]>([]);
  const [variant,setVariant]=useState("vencord");
  const [checking,setChecking]=useState(true),[refresh,setRefresh]=useState(0);
  const [installing,setInstalling]=useState(false);
  const [installPhase,setInstallPhase]=useState("");
  const installActive=useRef(false), installJob=useRef<string|null>(null), mounted=useRef(true);
  useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;if(installJob.current)void invoke("source_cancel",{id:installJob.current}).catch(()=>{});};},[]);
  const [clients,setClients]=useState<{id:string;installed:boolean;modification:string}[]>([]);
  const [client,setClient]=useState("stable"),[remaining,setRemaining]=useState(120);
  useEffect(()=>{if(!desktop)return;let live=true;void invoke<{id:string;installed:boolean;modification:string}[]>("source_clients").then(list=>{if(!live)return;const installed=list.filter(c=>c.installed);setClients(installed);setClient(old=>installed.some(c=>c.id===old)?old:installed[0]?.id||"stable");const selected=installed.find(c=>c.id===client)||installed[0];if(selected?.modification==="Equicord")setVariant("equicord");}).catch(e=>{if(live)setMessage(String(e));});return()=>{live=false;};},[desktop,refresh]);
  useEffect(()=>{if(!waiting)return;const end=Date.now()+120000;setRemaining(120);const tick=setInterval(()=>setRemaining(Math.max(0,Math.ceil((end-Date.now())/1000))),1000);return()=>clearInterval(tick);},[waiting]);
  useEffect(()=>{if(!desktop){setChecking(false);return;}let live=true;setChecking(true);void Promise.all(["vencord","equicord"].map(async v=>{const w=await readSourceWorkspace<{valid:boolean;exists:boolean;userplugins:string;root:string;login_plugin_installed:boolean;login_plugin_ready:boolean;applied_clients:string[]}>(v);return {variant:v,label:v==="vencord"?"Vencord":"Equicord",path:w.userplugins,root:w.root,installed:w.login_plugin_installed,valid:w.valid,exists:w.exists,ready:w.login_plugin_ready,applied:w.applied_clients||[]};})).then(list=>{if(live)setSources(list);}).catch(e=>{if(live){setSources([]);setMessage("Kurulum durumu okunamadı: "+String(e));}}).finally(()=>{if(live)setChecking(false);});return()=>{live=false;};},[desktop,refresh]);
  const selected=sources.find(s=>s.variant===variant);
  const ready=!!selected?.ready&&selected.applied.includes(client);
  async function install(){
    const source=sources.find(s=>s.variant===variant);
    if(!desktop||!source||busy||waiting||checking||installActive.current)return;
    if(source.exists&&!source.valid){setMessage("Masaüstündeki hedef klasör geçerli kaynak içermiyor. Klasörü yeniden adlandırıp tekrar dene; mevcut dosyalar silinmez.");return;}
    installActive.current=true;setInstalling(true);setInstallPhase("Hazırlanıyor…");
    setMessage("Kurulum hazırlanıyor. Dosya kilitlerini kaldırmak için seçili Discord ve aynı kaynağı kullanan açık sürümler derlemeden önce kapatılır; işlem sonunda yeniden açılır.");
    let finished=false;
    try {
      const plan=await invoke<{ticket:string}>("source_prepare",{request:{root:source.root,variant,channel:client,action:source.valid?"login_plugin":"setup",login_plugin:!source.valid,plugin:null,files:null,restore:null,batch:null}});
      if(!mounted.current)return;
      const id=await invoke<string>("source_execute",{ticket:plan.ticket});installJob.current=id;
      if(!mounted.current)await invoke("source_cancel",{id});
      for(;;){
        const result=await invoke<{state:string;phase:string;message:string}>("source_status",{id});
        if(mounted.current){setInstallPhase(result.phase);setMessage(result.state==="running"?result.phase:result.message);}
        if(result.state!=="running"){
          finished=true;
          if(result.state!=="succeeded")throw Error(result.message||"Eklenti kurulumu tamamlanamadı.");
          if(mounted.current)setRefresh(n=>n+1);
          break;
        }
        await new Promise(resolve=>setTimeout(resolve,400));
      }
    }catch(e){if(!finished&&installJob.current)await invoke("source_cancel",{id:installJob.current}).catch(()=>{});if(mounted.current)setMessage(typeof e==="string"?e:e instanceof Error?e.message:"Eklenti kurulamadı.");}
    finally{installJob.current=null;installActive.current=false;if(mounted.current){setInstalling(false);setInstallPhase("");}}
  }

  const nonce=useRef<string|null>(null),generation=useRef(0),timer=useRef<ReturnType<typeof setTimeout>|null>(null);
  const accept=useRef(onCredential);accept.current=onCredential;
  function stop(update=true){generation.current++;const old=nonce.current;nonce.current=null;if(timer.current)clearTimeout(timer.current);if(old)void invoke("plugin_login_stop",{nonce:old}).catch(()=>{});if(update)setWaiting(false);}
  useEffect(()=>()=>stop(false),[]);
  useEffect(()=>{if(busy){stop();setMessage("");}},[busy]);
  async function start(){
    if(busy||checking||!ready||nonce.current||installActive.current)return;
    const key=Array.from(crypto.getRandomValues(new Uint8Array(32)),v=>v.toString(16).padStart(2,"0")).join("");
    nonce.current=key;const attempt=++generation.current;setWaiting(true);setMessage("Discord açılıyor. Eklentinin göstereceği pencerede “Giriş yap” ile onayla.");
    try {
      await invoke("plugin_login_start",{nonce:key,client});
      if(attempt!==generation.current){await invoke("plugin_login_stop",{nonce:key});return;}
      const poll=async()=>{
        if(attempt!==generation.current)return;
        try {
          const result=await invoke<{waiting:boolean;token:string|null;declined?:boolean}>("plugin_login_poll",{nonce:key});
          if(attempt!==generation.current)return;
          if(result.token){nonce.current=null;setWaiting(false);setMessage("");await accept.current(result.token);return;}
          if(result.declined){stop();setMessage("Discord'da giriş isteği reddedildi. Hazır olduğunda yeniden bağlantı kurabilirsin.");return;}
          if(!result.waiting){stop();setMessage("Bağlantı süresi doldu. Yeniden başlatabilirsin.");return;}
          timer.current=setTimeout(()=>void poll(),500);
        }catch(e){if(attempt===generation.current){stop();setMessage(typeof e==="string"?e:"Eklenti bağlantısı okunamadı.");}}
      };void poll();
      try {await invoke("plugin_login_open_discord",{client});}
      catch {if(attempt===generation.current)setMessage("Discord otomatik açılamadı. Seçtiğin Discord sürümünü elle aç; eklentinin giriş penceresi görünecek.");}
    }catch(e){if(attempt===generation.current){stop();setMessage(typeof e==="string"?e:"Eklenti bağlantısı başlatılamadı.");}}
  }
  return <details className="pluginLogin"><summary>Equicord / Vencord eklentisiyle giriş</summary>
    <p>Token yapıştırmadan, Discord'daki mevcut oturumunu bu bilgisayara aktar.</p>
    {desktop&&<><label className="hookInput pluginClient">Açılacak Discord<select value={client} disabled={waiting||busy||installing||checking} onChange={e=>{setClient(e.target.value);const mod=clients.find(c=>c.id===e.target.value)?.modification;if(mod==="Equicord"||mod==="Vencord")setVariant(mod.toLowerCase());}}>{clients.length?clients.map(c=><option key={c.id} value={c.id}>Discord {c.id==="stable"?"Stable":c.id==="ptb"?"PTB":"Canary"}{c.modification&&c.modification!=="Tespit edilmedi"?" · "+c.modification:""}</option>):<option value="stable">Kurulu Discord bulunamadı</option>}</select></label><label className="hookInput">Kullanılacak özel kaynak<select value={variant} disabled={waiting||busy||installing||checking} onChange={e=>setVariant(e.target.value)}><option value="vencord">Vencord</option><option value="equicord">Equicord</option></select></label></>}
    <div className="fieldTools"><button type="button" className="primary" disabled={!desktop||busy||waiting||installing||checking||!selected||!clients.length} onClick={()=>void(ready?start():install())}>{installing?installPhase:checking?"Kurulum kontrol ediliyor…":waiting?"Discord'da onay bekleniyor…":ready?"Bağlantı kur":selected?.installed?"Eklentiyi Güncelle":"Eklentiyi Otomatik Kur"}</button>{waiting&&<button type="button" className="textButton" onClick={()=>{stop();setMessage("Bağlantı iptal edildi.");}}>Bağlantıyı iptal et</button>}{desktop&&<button type="button" className="textButton" disabled={busy||waiting||installing||checking} onClick={()=>setRefresh(n=>n+1)}>Kurulumu yeniden kontrol et</button>}</div>
    {desktop&&!checking&&!ready&&<p className="resourceHint">Güncel ve etkin giriş eklentisi seçili Discord’da doğrulanamadı. Eksik araçlar, özel {variant==="equicord"?"Equicord":"Vencord"} ve giriş eklentisi otomatik hazırlanır. Seçili Discord ve aynı özel kaynağı kullanan açık sürümler kurulum sırasında kapatılıp yeniden açılır.</p>}
    {waiting&&<p className="pluginCountdown">{Math.floor(remaining/60)}:{String(remaining%60).padStart(2,"0")} kaldı · Pencere görünmezse Discord'da DiscordAsistanLogin eklentisinin etkin ve güncel olduğunu kontrol et.</p>}
    {message&&<p className="pluginMessage" role="status">{message}</p>}
    {!desktop&&<p>Bağlantı için Studio EXE sürümünü aç.</p>}
    {installing&&installJob.current&&<button type="button" className="textButton" onClick={()=>{if(installJob.current)void invoke("source_cancel",{id:installJob.current}).catch(e=>setMessage(String(e)));}}>Kurulumu durdur</button>}
  </details>;
}
