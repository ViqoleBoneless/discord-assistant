import type {OperationJob} from "./OperationDialog";
import {useEffect, useState} from "react";
import {Search, Users, RefreshCw} from "lucide-react";
import type {DiscordClient, Channel} from "./discord";
import {privateChannels} from "./discovery";
import {Avatar} from "./Pickers";
import {searchMatch} from "./ui-utils";
import {InlineChannelBackup} from "./InlineChannelBackup";

export function DmBackups({client,actor,busy,onBackupJob}: {client:DiscordClient;actor:string;busy:boolean;onBackupJob?:(job:OperationJob)=>void}) {
  const [rows,setRows]=useState<Channel[]>([]),[query,setQuery]=useState(""),[status,setStatus]=useState(""),[loading,setLoading]=useState(false);
  const [revision,setRevision]=useState(0);
  useEffect(()=>{
    let live=true;setLoading(true);setStatus("");
    void privateChannels(client).then(rows=>{if(live)setRows(rows);}).catch(e=>{if(live)setStatus(String(e));}).finally(()=>{if(live)setLoading(false);});
    return ()=>{live=false;};
  },[client,revision]);
  const visible=rows.filter(c=>searchMatch(c.name+" "+c.id,query));
  return <section className="conversationStudio dmBackups">
    <div className="sectionTitle"><h2>DM yedekleri</h2><button className="textButton" disabled={busy||loading} onClick={()=>setRevision(n=>n+1)}><RefreshCw size={16}/>Konuşmaları oku</button></div>
    <label className="entitySearch"><Search size={16}/><input aria-label="Konuşma ara" placeholder="Kişi veya grup ara…" value={query} onChange={e=>setQuery(e.target.value)}/></label>
    <div className="conversationList">{visible.map(c=><div className="resourceRow conversationRow" key={c.id}>
      {c.type===1?<Avatar kind="user" item={c.recipients?.find(u=>u.id!==actor)||c.recipients?.[0]||{id:c.id,username:c.name}}/>:<span className="entityAvatar" aria-hidden="true"><Users size={20}/></span>}
      <div className="conversationIdentity"><strong title={c.name} translate="no">{c.name}</strong><small title={c.id}>{c.type===3?"Grup konuşması":"Özel mesaj"}<span> · {c.id}</span></small></div>
      <InlineChannelBackup client={client} actor={actor} channel={c} busy={busy} onJob={onBackupJob} label="DM’yi yedekle"/>
    </div>)}</div>
    {!visible.length&&<div className="empty" role="status"><strong>{loading?"Konuşmalar yükleniyor…":rows.length?"Aramana uygun konuşma yok":"Açık DM bulunamadı"}</strong><p>{rows.length?"Farklı bir kişi adı veya kimlik dene.":"Discord'da konuşmayı açıp listeyi yenileyebilirsin."}</p>{query&&<button type="button" className="textButton" onClick={()=>setQuery("")}>Aramayı temizle</button>}</div>}
    {status && <p className="workspaceStatus" role="status">{status}</p>}
  </section>;
}
