import {useEffect,useState} from "react";
import {invoke,isTauri} from "@tauri-apps/api/core";
import {downloadJson} from "./discord";
import {taskControls} from "./task-control";
import {PanelState} from "./PanelState";
import {CheckCircle2} from "lucide-react";
type Diagnostics = { version: string; os: string; archive?: { database: string } };
export function Maintenance(){
 const[hash,setHash]=useState(""),[publisher,setPublisher]=useState(""),[development,setDevelopment]=useState(false),[versions,setVersions]=useState<any[]>([]),[report,setReport]=useState<Diagnostics|null>(null),[status,setStatus]=useState(""),[busy,setBusy]=useState(false);
 const [diagnostics, setDiagnostics] = useState<"idle" | "loading" | "error">("idle");
 useEffect(()=>{if(isTauri())void invoke<any[]>("studio_maintenance",{action:"list",payload:{}}).then(setVersions).catch(()=>{});},[]);
 async function run(action:string,payload:object={}){if(taskControls.snapshot().length){setStatus("Önce etkin işleri tamamla veya durdur.");return;}setBusy(true);try{const r=await invoke<any>("studio_maintenance",{action,payload});if(Array.isArray(r))setVersions(r);setStatus(r?.message|| (r?"Denetim tamamlandı.":"Dosya seçimi iptal edildi."));}catch(e){setStatus(String(e));}finally{setBusy(false);}}
 async function prepareDiagnostics() {
   setBusy(true);
   setReport(null);
   setDiagnostics("loading");
   try {
     setReport(await invoke<Diagnostics>("studio_maintenance", { action: "diagnostics", payload: {} }));
     setDiagnostics("idle");
   } catch {
     setDiagnostics("error");
   } finally {
     setBusy(false);
   }
 }
 if(!isTauri())return null;
 return <><section className="settingsSection diagnostics">
   <h2>Tanılama paketi</h2>
   <p className="resourceHint">Sürüm, işletim sistemi ve arşiv veritabanı kontrolünü önizle, ardından JSON olarak kaydet. Hesap bilgisi, token, webhook adresi, mesaj ve kişisel dosya yolu içermez.</p>
   {diagnostics === "idle" && !report && <button className="secondary" disabled={busy} onClick={() => void prepareDiagnostics()}>Tanılamayı hazırla</button>}
   {diagnostics === "loading" && <PanelState kind="loading" title="Tanılama hazırlanıyor…" />}
   {diagnostics === "error" && <PanelState kind="error" title="Tanılama hazırlanamadı."
     action={<button className="textButton" disabled={busy} onClick={() => void prepareDiagnostics()}>Tekrar dene</button>} />}
   {report && <>
     <PanelState kind={report.archive?.database === "ok" ? "empty" : "error"} icon={CheckCircle2}
       title={report.archive?.database === "ok" ? "Arşiv veritabanı kontrol edildi. Sorun bulunamadı." : "Arşiv veritabanı kontrolü başarılı olmadı."}
       text={report.archive?.database === "ok" ? undefined : "Kontrol sonucunu teknik ayrıntılarda inceleyebilirsin."}
       action={<button className="secondary" onClick={() => void downloadJson("DiscordAsistan-tanilama.json", report)}>Raporu kaydet</button>} />
     <details className="diagnosticsDetails"><summary>Teknik ayrıntılar</summary>
       <pre className="jsonSource" translate="no">{JSON.stringify(report, null, 2)}</pre>
     </details>
     <button className="textButton" disabled={busy} onClick={() => void prepareDiagnostics()}>Tanılamayı yenile</button>
   </>}
 </section>
 <section className="settingsSection"><h2>Sürüm doğrulama ve geri dönüş</h2><p className="resourceHint">Yayın kaynağından aldığın EXE'yi SHA-256 ve isteğe bağlı yayıncı sertifikasıyla doğrula. Yeni sürüm ayrı bir kopya olarak hazırlanır; önceki EXE korunur.</p><label className="hookInput">Beklenen SHA-256<input value={hash} spellCheck={false} onChange={e=>setHash(e.target.value.trim())}/></label><label className="hookInput">Beklenen yayıncı sertifikası parmak izi<input value={publisher} spellCheck={false} onChange={e=>setPublisher(e.target.value)}/></label><label className="checkLabel"><input type="checkbox" checked={development} onChange={e=>setDevelopment(e.target.checked)}/>Yayıncı imzası aramadan, güvendiğim kaynağın SHA-256 özetiyle geliştirme sürümünü doğrula</label><button className="textButton" disabled={busy||!/^[a-f0-9]{64}$/i.test(hash)||(!publisher&&!development)} onClick={()=>void run("prepare",{sha256:hash,publisher,allowUnsigned:development})}>EXE seç ve doğrula</button>{versions.map(v=><div className="resourceRow" key={v.sha256}><div><strong>{v.kind==="previous"?"Önceki sürüm":"Hazırlanan sürüm"} {v.version||""}</strong><small style={{overflowWrap:"anywhere"}}>{v.sha256}</small></div><button className="textButton" disabled={busy} onClick={()=>void run("launch",{sha256:v.sha256})}>{v.kind==="previous"?"Önceki sürümü aç":"Doğrulanan sürümü aç"}</button></div>)}<p role="status">{status}</p></section></>;
}
