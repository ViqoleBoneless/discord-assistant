import {useEffect,useRef,useState} from "react";
import {invoke} from "@tauri-apps/api/core";
import {backupStore} from "./backup-store";
import {diskAvailable,ensureIndex,putBlob} from "./archive-native";
import {exportLibrary} from "./library-export";
import {encryptArchive,decryptArchive,encryptedHeader,saveWriter} from "./archive-crypto";
import {taskControls} from "./task-control";
import {PanelState} from "./PanelState";
import type {BackupJob} from "./backups";

export function ArchiveTools({jobs,onRefresh,busy=false}:{jobs:BackupJob[];onRefresh:()=>void;busy?:boolean}){
 const[enabled,setEnabled]=useState(false),[working,setWorking]=useState(false),[status,setStatus]=useState(""),[health,setHealth]=useState<any>(null),[password,setPassword]=useState("");
 const [canStop,setCanStop]=useState(true);
 const control=useRef<AbortController|null>(null),encryptInput=useRef<HTMLInputElement>(null),decryptInput=useRef<HTMLInputElement>(null);
 useEffect(()=>{void diskAvailable().then(setEnabled);return()=>control.current?.abort();},[]);
 async function run(title:string,action:(signal:AbortSignal)=>Promise<void>,stoppable=true){if(busy||control.current)return;const c=new AbortController();control.current=c;setCanStop(stoppable);setWorking(true);setStatus("");const release=taskControls.begin({key:crypto.randomUUID(),title,detail:jobs.length+" yedek",route:{page:"Yedek kasası"},stop:stoppable?()=>c.abort():undefined});try{await action(c.signal);}catch(e){setStatus(c.signal.aborted?"Durduruldu; özgün kayıtlar korundu.":String(e));}finally{release();control.current=null;setWorking(false);}}
 async function cryptoFile(file:File|undefined,decrypt:boolean){if(!file)return;const secret=password;setPassword("");await run(decrypt?"Arşiv şifresini aç":"Arşivi şifrele",async signal=>{const name=decrypt?(await encryptedHeader(file)).h.name:file.name+".darchive";const writer=await saveWriter(name);if(!writer){setStatus("Kayıt iptal edildi.");return;}await(decrypt?decryptArchive:encryptArchive)(file,secret,writer,signal,n=>setStatus(n+"% tamamlandı"));setStatus("Dosya kaydedildi. Parola saklanmadı.");});}
 if(!enabled)return null;const disabled=busy||working;
 return <section className="settingsSection archiveTools" aria-label="Arşiv bakımı"><h3>Arşiv sağlığı ve taşınabilirlik</h3><div className="fieldTools">
  <button className="textButton" disabled={disabled||!jobs.length} onClick={()=>void run("Yedek sağlığını doğrula",async signal=>{let failed=0,skipped=0,pending=0,channels=0;const expected:{job:string;key:string;hash:string;size:number}[]=[];const issues:string[]=[];for(const job of jobs){await ensureIndex(job,backupStore,signal,n=>setStatus(n+" mesaj doğrulanıyor…"));channels+=job.channels.filter(c=>c.status!=="done").length;for await(const a of backupStore.iterateAssets!(job.id)){signal.throwIfAborted();if(a.status==="failed")failed++;if(a.status==="skipped")skipped++;if(a.status==="pending")pending++;if(a.status==="saved"){if(a.diskHash||a.data)expected.push({job:a.job,key:a.key,hash:await putBlob(a,signal),size:a.size});else issues.push("Kaydedildi işaretli ekin dosya verisi eksik: "+a.name);}}issues.push(...(job.discoveryIssues||[]));if(job.volume){const present=jobs.filter(j=>j.volume?.source===job.volume!.source&&j.volume.revision===job.volume!.revision).length;if(present<job.volume.total)issues.push("Eksik cilt: "+present+" / "+job.volume.total);}}
   const request=crypto.randomUUID(),cancel=()=>void invoke("archive_cancel",{request});signal.addEventListener("abort",cancel,{once:true});try{const native=await invoke<any>("archive_health",{jobs:jobs.map(j=>j.id),expected,request});setHealth({...native,failed,skipped,pending,channels,issues});setStatus("Sağlık taraması tamamlandı.");}finally{signal.removeEventListener("abort",cancel);}})}>Sağlığı doğrula</button>
  <button className="textButton" disabled={disabled||!jobs.length} onClick={()=>void run("Kütüphaneyi dışa aktar",async signal=>{await exportLibrary(jobs,"DiscordAsistan-kutuphane.zip",signal,setStatus);})}>Kapsamı tek ZIP'e aktar</button>
  <button className="textButton" disabled={disabled} onClick={()=>void run("Kütüphane ZIP'ini içe aktar",async()=>{const result=await invoke<{jobs:BackupJob[]}|null>("archive_zip",{action:"import",payload:{}});if(!result)return;for(const job of result.jobs)await backupStore.create(job);onRefresh();setStatus(result.jobs.length+" yedek özgün kayıtların üzerine yazılmadan içe aktarıldı.");},false)}>Kütüphane ZIP'ini içe aktar</button>
  <button className="textButton" disabled={disabled} onClick={()=>void run("ZIP kurtarma provası",async()=>{const report=await invoke<any>("archive_zip",{action:"verify",payload:{}});if(report)setStatus(report.files+" dosyanın CRC ve SHA-256 özeti doğrulandı. "+(report.restorable?"Geçici indekse geri yükleme provası tamamlandı; özgün kayıtlar değiştirilmedi.":"Kütüphane manifesti bulunamadı."));},false)}>ZIP kurtarma provası</button>
  {working&&canStop&&<button className="textButton" onClick={()=>control.current?.abort()}>Durdur</button>}
 </div>
 {health&&<div role="status"><p>{health.checkedFiles} ortak dosya doğrulandı · {health.failed} başarısız · {health.skipped} atlanan · {health.pending} bekleyen · {health.channels} tamamlanmamış kanal</p><p>İndeks: {health.database} · {new Date(health.verifiedAt).toLocaleString("tr")}</p>{health.errors.map((e:any,i:number)=><p key={i}>{e.hash}: {e.error}</p>)}{health.issues.map((e:string,i:number)=><p key={i}>{e}</p>)}</div>}
 <details><summary>ZIP'i parolayla şifrele veya aç</summary><p className="resourceHint">Arşiv parçalar halinde AES-256-GCM ile korunur. Parola cihazda saklanmaz; kaybolursa arşiv açılamaz. Önce ZIP'ini dışa aktar, sonra şifrelenecek dosyayı seç.</p><label className="hookInput">Arşiv parolası<input type="password" autoComplete="new-password" value={password} disabled={disabled} onChange={e=>setPassword(e.target.value)}/></label><div className="fieldTools"><button className="textButton" disabled={disabled||password.length<12} onClick={()=>encryptInput.current?.click()}>ZIP'i şifrele</button><button className="textButton" disabled={disabled||!password} onClick={()=>decryptInput.current?.click()}>Şifreli arşivi aç</button></div><input type="file" accept=".zip" hidden ref={encryptInput} onChange={e=>{const file=e.target.files?.[0];e.target.value="";void cryptoFile(file,false);}}/><input type="file" accept=".darchive" hidden ref={decryptInput} onChange={e=>{const file=e.target.files?.[0];e.target.value="";void cryptoFile(file,true);}}/></details>
 <p className="workspaceStatus" role="status">{status}</p></section>;
}

type StorageStatus={root:string;settings:{max_file_bytes:number;max_bytes:number;retention_days:number};bytes:number;files:number;savedBytes:number;freeBytes:number|null};
function storageFields(settings: StorageStatus["settings"]) {
  return [String(settings.max_file_bytes / 1024 ** 2), String(settings.max_bytes / 1024 ** 3), String(settings.retention_days)] as const;
}

export function ArchiveStorage() {
  const [available, setAvailable] = useState(false);
  const [info, setInfo] = useState<StorageStatus | null>(null);
  const [draft, setDraft] = useState<readonly string[]>([]);
  const [status, setStatus] = useState("");
  const [failure, setFailure] = useState("");
  const [working, setWorking] = useState<"status" | "configure" | "move" | "cleanup" | null>("status");
  const savedFields = info ? storageFields(info.settings) : [];
  const changed = draft.some((value, index) => value !== savedFields[index]);
  const values = draft.map(Number);
  const valid = draft.length === 3 && draft.every((value, index) =>
    value !== "" && Number.isInteger(values[index]) && values[index] >= [8, 1, 0][index] && values[index] <= [2048, 1024, 36500][index]);

  async function refresh(resetDraft: boolean) {
    const data = await invoke<StorageStatus>("archive_storage", { action: "status", payload: {} });
    setInfo(data);
    if (resetDraft) setDraft(storageFields(data.settings));
  }

  async function loadStorage() {
    setWorking("status");
    setFailure("");
    try {
      await refresh(true);
    } catch {
      setFailure("Yedek deposu bilgileri okunamadı.");
    } finally {
      setWorking(null);
    }
  }

  useEffect(() => {
    void diskAvailable().then(enabled => {
      setAvailable(enabled);
      if (enabled) void loadStorage();
    });
  }, []);

  async function run(action: "configure" | "move" | "cleanup") {
    if (working || (action === "configure" && (!changed || !valid))) return;
    if (taskControls.snapshot().length) {
      setFailure("Önce etkin işleri tamamla veya durdur.");
      setStatus("");
      return;
    }
    setWorking(action);
    setFailure("");
    setStatus("");
    try {
      const payload = action === "configure" ? {
        maxFileMiB: values[0], maxGiB: values[1], retentionDays: values[2],
      } : {};
      const result = await invoke<{ message?: string; freedBytes?: number } | null>("archive_storage", { action, payload });
      if (action === "move" && !result) {
        setStatus("Klasör seçimi iptal edildi.");
        return;
      }
      if (action === "configure") {
        const settings = { max_file_bytes: values[0] * 1024 ** 2, max_bytes: values[1] * 1024 ** 3, retention_days: values[2] };
        setInfo(current => current && { ...current, settings });
        setDraft(storageFields(settings));
        setStatus("Depo ayarları güncellendi.");
        return;
      }
      if (action === "cleanup") {
        const freedMiB = ((result?.freedBytes ?? 0) / 1024 ** 2).toFixed(1);
        setStatus(freedMiB + " MB kullanılmayan dosya temizlendi.");
      } else {
        setStatus(result?.message || "Seçilen klasör zaten etkin.");
      }
      try {
        await refresh(false);
      } catch {
        setFailure("İşlem tamamlandı. Depo bilgileri yenilenemedi.");
      }
    } catch (error) {
      setFailure(String(error));
    } finally {
      setWorking(null);
    }
  }

  if (!available) return null;
  return (
    <section className="settingsSection">
      <h2>Yedek deposu</h2>
      {!info && (working ? <PanelState kind="loading" title="Depo bilgileri okunuyor…" /> :
        <PanelState kind="error" title={failure}
          action={<button className="textButton" onClick={() => void loadStorage()}>Tekrar dene</button>} />)}
      {info && <>
        <p className="resourceHint" translate="no">{info.root}</p>
        <p>{(info.bytes / 1024 ** 3).toFixed(2)} GB · {info.files} ortak dosya · {(info.savedBytes / 1024 ** 2).toFixed(1)} MB tekrar önlendi
          {info.freeBytes !== null ? " · " + (info.freeBytes / 1024 ** 3).toFixed(1) + " GB boş alan" : ""}
        </p>
        <div className="archiveStorageGrid">
          {[
            { label: "Dosya başına MiB", min: 8, max: 2048 },
            { label: "Toplam depo GiB", min: 1, max: 1024 },
            { label: "Otomatik saklama, gün (0: süresiz)", min: 0, max: 36500 },
          ].map(({ label, min, max }, index) => <label key={label} className="hookInput">
            {label}
            <input type="number" min={min} max={max} step={1} value={draft[index] ?? ""} disabled={!!working}
              onChange={event => setDraft(draft.map((value, field) => field === index ? event.target.value : value))} />
          </label>)}
        </div>
        <p className="resourceHint">Saklama etkinse tamamlanmış eski seriler uygulama açıkken otomatik silinir. Yeni bir parçası saklama süresi içindeyse serinin tamamı korunur. Başka yedekte kullanılan ortak dosyalar silinmez.</p>
        <button className={changed ? "primary" : "secondary"} disabled={!!working || !changed || !valid} onClick={() => void run("configure")}>
          {working === "configure" ? "Kaydediliyor…" : "Değişiklikleri kaydet"}
        </button>
        {changed && !valid && <p className="resourceHint">Her alan için belirtilen aralıkta bir tam sayı gir.</p>}
        <div className="storageMaintenance">
          <h3>Depo bakımı</h3>
          <p className="resourceHint">Klasör değişiminde önce dosyalar doğrulanır; eski depo kurtarma kopyası olarak kalır. Diskteki ekler hesap kasasından bağımsızdır; taşımak için şifreli arşiv kullanabilirsin.</p>
          <div className="storageActions">
            <button className="secondary" disabled={!!working} onClick={() => void run("move")}>Depoyu başka klasöre kopyala ve kullan</button>
            <button className="textButton" disabled={!!working} onClick={() => void run("cleanup")}>Kullanılmayan ortak dosyaları temizle</button>
          </div>
        </div>
        {status && <p className="workspaceStatus" role="status">{status}</p>}
        {failure && <PanelState kind="error" title={failure} />}
      </>}
    </section>
  );
}

export async function maintainRetention(){
 if(taskControls.snapshot().length||!await diskAvailable()||!navigator.locks)return;
 await navigator.locks.request("studio-retention",{ifAvailable:true},async lock=>{if(!lock)return;const info=await invoke<StorageStatus>("archive_storage",{action:"status",payload:{}});if(!info.settings.retention_days)return;const cutoff=Date.now()-info.settings.retention_days*86400000,all=await backupStore.listAll(),groups=new Map<string,BackupJob[]>();for(const job of all){const root=job.incremental?.root||job.id;groups.set(root,[...(groups.get(root)||[]),job]);}
 for(const[root,jobs]of groups){if(taskControls.snapshot().length)return;if(jobs.some(j=>j.created>=cutoff||j.phase!=="done"||j.channels.some(c=>c.status!=="done")))continue;await navigator.locks.request("discordasistan-backup-series-"+root,{ifAvailable:true},async lock=>{if(!lock)return;const lockAll=async(n:number):Promise<void>=>{if(n<jobs.length){await navigator.locks.request("discordasistan-backup-"+jobs[n].id,{ifAvailable:true},async l=>{if(l)await lockAll(n+1);});return;}const current=await backupStore.listAll();const group=current.filter(j=>(j.incremental?.root||j.id)===root);if(taskControls.snapshot().length||group.length!==jobs.length||group.some(j=>!jobs.some(old=>old.id===j.id&&old.revision===j.revision)))return;for(const job of [...jobs].sort((a,b)=>b.created-a.created))await backupStore.remove(job.id);};await lockAll(0);});}await invoke("archive_storage",{action:"cleanup",payload:{}});
 });
}
