import {useEffect, useMemo, useRef, useState} from "react";
import {FolderInput} from "lucide-react";
import type {DiscordClient, Guild} from "./discord";
import type {Operation} from "./OperationDialog";
import {EmojiTransfer} from "./EmojiTransfer";
import {readEmojiFiles} from "./emoji-file-import";

const filesPerPage = 24;

export function EmojiFileImport({client,actor,guilds,busy,onOperation}: {client:DiscordClient;actor:string;guilds:Guild[];busy:boolean;onOperation:(operation:Operation)=>void}) {
  const [batch,setBatch]=useState<Awaited<ReturnType<typeof readEmojiFiles>>|null>(null);
  const [selected,setSelected]=useState(new Set<string>()),[loading,setLoading]=useState(false),[status,setStatus]=useState("");
  const [page,setPage]=useState(0),[previews,setPreviews]=useState<Record<string,string>>({});
  const file=useRef<HTMLInputElement>(null),folder=useRef<HTMLInputElement>(null),sequence=useRef(0);
  const pageCount = Math.ceil((batch?.items.length ?? 0) / filesPerPage);
  const visible = batch?.items.slice(page * filesPerPage, (page + 1) * filesPerPage) || [];
  useEffect(()=>()=>{sequence.current++;},[]);
  useEffect(()=>{const urls:Record<string,string>={};for(const item of visible)urls[item.id]=URL.createObjectURL(new Blob([new Uint8Array(item.bytes)],{type:item.mime}));setPreviews(urls);return()=>Object.values(urls).forEach(url=>URL.revokeObjectURL(url));},[batch,page]);
  const media=useMemo(()=>Object.fromEntries(batch?.items.map(item=>[item.id,{bytes:item.bytes,mime:item.mime}])||[]),[batch]);
  async function read(files:File[]){
    if(busy||loading||!files.length)return;const n=++sequence.current;setLoading(true);setStatus("Dosyalar okunuyor…");
    try{const result=await readEmojiFiles(files);if(n!==sequence.current)return;setBatch(result);setPage(0);setSelected(new Set(result.items.map(i=>i.id)));setStatus(result.items.length+" emoji hazır. "+(result.ignored.length?result.ignored.length+" dosya atlandı.":"Hedef sunucuyu seçip aktarımı incele."));}
    catch(error){if(n===sequence.current)setStatus(String(error));}finally{if(n===sequence.current)setLoading(false);}
  }
  return <section className="emojiFileImport">
    <h3>Dosyadan emoji ekle</h3><p className="resourceHint">ZIP, görsel dosyaları veya klasör seç. PNG, GIF, JPEG, WebP ve AVIF desteklenir. Dosya başına 256 KB; toplam 32 MB ve en fazla 500 emoji.</p>
    <div className="fieldTools"><button className="primary" disabled={busy||loading} onClick={()=>file.current?.click()}><FolderInput size={16}/>ZIP veya dosya seç</button><button className="textButton" disabled={busy||loading} onClick={()=>folder.current?.click()}>Klasör seç</button></div>
    <input ref={file} hidden multiple type="file" accept=".zip,.png,.gif,.jpg,.jpeg,.webp,.avif" aria-label="Emoji ZIP veya görsel dosyaları" onChange={e=>{const files=Array.from(e.target.files||[]);e.target.value="";void read(files);}}/>
    <input ref={element=>{folder.current=element;element?.setAttribute("webkitdirectory","");}} hidden multiple type="file" aria-label="Emoji klasörü" onChange={e=>{const files=Array.from(e.target.files||[]);e.target.value="";void read(files);}}/>
    <p className="workspaceStatus" role="status">{status}</p>
    {batch&&<>
      <div className="fieldTools"><button className="textButton" disabled={busy} onClick={()=>setSelected(new Set(batch.items.map(i=>i.id)))}>Tümünü seç</button><button className="textButton" disabled={busy} onClick={()=>setSelected(new Set())}>Seçimi temizle</button><span>{selected.size} / {batch.items.length} emoji seçili</span></div>
      <EmojiTransfer key={batch.source} client={client} actor={actor} source={batch.source} guilds={guilds} items={batch.items.filter(i=>selected.has(i.id)).map(({id,name,animated})=>({id,name,animated}))} media={media} storageKey="discordasistan.emoji.file-transfer.v1" busy={busy} onOperation={onOperation}/>
      {pageCount > 1 && (
        <div className="fieldTools emojiFilePager">
          <button className="textButton" disabled={busy || page === 0} onClick={() => setPage(page - 1)}>Önceki dosyalar</button>
          <span>Sayfa {page + 1} / {pageCount}</span>
          <button className="textButton" disabled={busy || page === pageCount - 1} onClick={() => setPage(page + 1)}>Sonraki dosyalar</button>
        </div>
      )}
      <div className="emojiGrid">{visible.map(item=><button className="emojiTile" key={item.id} disabled={busy} aria-pressed={selected.has(item.id)} onClick={()=>setSelected(old=>{const next=new Set(old);next.has(item.id)?next.delete(item.id):next.add(item.id);return next;})}><span className="emojiMedia">{previews[item.id]&&<img src={previews[item.id]} alt=""/>}</span><span><strong>:{item.name}:</strong><small>{item.filename} · {Math.ceil(item.bytes.length/1024)} KB</small></span></button>)}</div>
      {batch.ignored.length>0&&<details><summary>Atlanan dosyalar · {batch.ignored.length}</summary>{batch.ignored.map((message,index)=><p className="resourceHint" key={index}>{message}</p>)}</details>}
    </>}
  </section>;
}
