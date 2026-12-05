import { UserText } from "./UserText";
import {useState,useEffect,useRef} from "react";
import {Link,Copy,Download,Code2} from "lucide-react";
import {downloadJson,type DiscordClient,type Message} from "./discord";
import {readLinkedMessage,extractCard,messageLink} from "./content-tools";
export function EmbedExtractor({client,busy}:{client:DiscordClient;busy:boolean;onBusy:(b:boolean)=>void}) {
const [url,setUrl]=useState(""),[message,setMessage]=useState<Message|null>(null),[error,setError]=useState(""),[tab,setTab]=useState("Kart"),[copied,setCopied]=useState(false);
const [loading,setLoading]=useState(false);
const seq=useRef(0), timer=useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
async function load(raw = url) {
  clearTimeout(timer.current);
  if (!raw.trim()) return;
  const n=++seq.current;
  setLoading(true); setError(""); setMessage(null); setCopied(false);
  try {
    const result=await readLinkedMessage(client,raw);
    if(n===seq.current) setMessage(result.message);
  } catch(e) {
    if(n===seq.current) setError((e instanceof Error ? e.message : String(e)) + " Bağlantıyı ve kanala erişimini kontrol edip tekrar deneyebilirsin.");
  } finally {
    if(n===seq.current) setLoading(false);
  }
}
useEffect(()=>{
  setLoading(false); setMessage(null); setError(""); setCopied(false);
  try { messageLink(url); timer.current=setTimeout(()=>void load(url),500); } catch { /* Eksik bağlantı yazılırken istek başlatma. */ }
  return()=>{ clearTimeout(timer.current); seq.current++; };
},[url,client]);
const card=message?extractCard(message):null;const output=tab==="Orijinal"?message:tab==="Bileşenler"?card?.components:card;
return <section className="embedExtractor"><div className="managerTop"><div><h2>Embed çıkarıcı</h2><p>Mesaj bağlantısını yapıştır. Klasik embedleri ve Components V2 kartlarını biçimleri korunarak al.</p></div><Code2 size={37}/></div><div className="embedReadControls"><label className="entitySearch"><Link size={18}/><input value={url} onChange={e=>setUrl(e.target.value)} placeholder="https://discord.com/channels/…" aria-label="Embed için mesaj bağlantısı"/></label><button className="textButton" disabled={busy||loading||!url.trim()} onClick={()=>void load()}>{loading ? "Okunuyor…" : "Mesajı Oku"}</button></div>{error&&<p role="alert" className="workspaceStatus">{error}</p>}{card?<><div className="managerTabs">{["Kart","Bileşenler","Orijinal"].map(t=><button aria-pressed={t===tab} key={t} onClick={()=>setTab(t)}>{t}</button>)}</div><div className="extractedCard"><p><UserText>{card.content}</UserText></p>{(card.embeds as any[]).map((e,i)=><article key={i} style={{borderLeftColor:e.color?"#"+Number(e.color).toString(16).padStart(6,"0"):"#be7952"}}><small><UserText>{e.author?.name}</UserText></small><h3><UserText>{e.title}</UserText></h3><p><UserText>{e.description}</UserText></p>{e.fields?.map((f:any,j:number)=><div key={j}><b><UserText>{f.name}</UserText></b><p><UserText>{f.value}</UserText></p></div>)}<small><UserText>{e.footer?.text}</UserText></small></article>)}{!!(card.components as any[]).length&&<p className="resourceHint">Components V2 içeriği mevcut. Bileşenler sekmesinden JSON olarak alabilirsin.</p>}</div><div className="fieldTools"><button className="primary" onClick={async()=>{try{await navigator.clipboard.writeText(JSON.stringify(output,null,2));setCopied(true);}catch{setError("Kopyalama izni yok; JSON dosyasını indirebilirsin.");}}}><Copy size={16}/>{copied?"Kopyalandı":"JSON'u kopyala"}</button><button className="textButton" onClick={()=>downloadJson("discord-kart.json",output)}><Download size={16}/>JSON indir</button></div><pre className="contentJson">{JSON.stringify(output,null,2)}</pre></>:<div className="empty"><Link/><p>Bir mesaj bağlantısı eklediğinde içeriği otomatik okunur.</p></div>}</section>;
}
