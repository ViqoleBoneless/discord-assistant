import {useEffect,useState} from "react";
import {isTauri} from "@tauri-apps/api/core";
import {ClientMaintenance} from "./ClientMaintenance";
import {SourceBuild} from "./SourceBuild";
import {OperationDialog,type Operation,type OperationJob} from "./OperationDialog";
import "./vencord.css";

export function VencordStudio({onJob,setupRequest=0}:{onJob:(job:OperationJob)=>void;setupRequest?:number}) {
  const [section,setSection]=useState("Kurulum ve bakım");
  const [busy,setBusy]=useState(false);
  const [operation,setOperation]=useState<Operation|null>(null);
  useEffect(() => {
    if (setupRequest && !busy) setSection("Kurulum ve bakım");
  }, [setupRequest]);
  return <>
    <div className="intro"><h1>Vencord Studio</h1><p>Vencord / Equicord kurulumunu hazırla, özel eklentilerini derle ve Discord’a uygula.</p></div>
    <div className="hookTabs" aria-label="Vencord bölümleri">
      {["Kurulum ve bakım","Özel derleme"].map(name=><button key={name} aria-pressed={section===name} disabled={busy} onClick={()=>setSection(name)}>{name}</button>)}
    </div>
    <SourceBuild workflow={section==="Kurulum ve bakım"?"setup":"manage"} parentBusy={busy} onBusy={setBusy} onJob={onJob}/>
    {section==="Kurulum ve bakım"&&<ClientMaintenance busy={busy} onOperation={setOperation}/>}
    {!isTauri()&&<p className="workspaceStatus">Kurulum yönetimi için Studio EXE sürümünü aç.</p>}
    <OperationDialog route={{page:"Vencord Studio"}} operation={operation} onClose={()=>setOperation(null)} onBusy={setBusy} onJob={onJob}/>
  </>;
}
