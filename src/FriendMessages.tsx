import type {DmTarget} from "./dm-target";
import { useEffect, useRef, useState } from "react";
import type { DiscordClient, Channel, Message } from "./discord";
import { privateChannels, scanHistory } from "./discovery";
import { MessageCleaner, type CleanJob } from "./MessageCleaner";
import { taskControls } from "./task-control";

export function FriendMessages({client, actor, friends, busy, onBusy, onJob, onClose, initialChannels}: {
  client: DiscordClient; actor: string; friends: DmTarget[]; initialChannels?: Channel[]; busy: boolean;
  onBusy: (busy: boolean) => void; onJob: (job: CleanJob) => void; onClose: () => void;
}) {
  const [channels, setChannels] = useState<Channel[]>([]);
  const [messages, setMessages] = useState<Message[]>([]);
  const [status, setStatus] = useState("");
  const [loading, setLoading] = useState(true);
  const [scanned, setScanned] = useState(false);
  const control = useRef<AbortController | null>(null);
  const cursors = useRef(new Map<string, {before: string; bytes: number; complete: boolean}>());
  useEffect(() => {
    let live = true;
    void (initialChannels ? Promise.resolve(initialChannels) : privateChannels(client)).then(rows => {
      if (!live) return;
      const targets = new Set(friends.map(f => f.id));
      const found = rows.filter(c => c.type === 1 && c.recipients?.some(u => targets.has(u.id)));
      setChannels(found);
      if (found.length < friends.length) setStatus((friends.length - found.length) + " kişiyle açık DM bulunamadı. Eksik konuşmaları Discord'da açıp kişi seçimine geri dönerek yeniden dene.");
    }).catch(error => { if (live) setStatus(String(error)); })
      .finally(() => { if (live) setLoading(false); });
    return () => { live = false; control.current?.abort(); };
  }, [client, friends, initialChannels]);
  async function read() {
    if (busy || control.current || !channels.length) return;
    const stop = new AbortController(); control.current = stop;
    onBusy(true); setStatus("Mesajlar okunuyor…");
    const release = taskControls.begin({key: crypto.randomUUID(), title: "DM temizliği için geçmiş okuma", detail: friends.length + " kişi",
      route: {page:"Discord",view:"Arkadaşlar"}, stop: () => stop.abort()});
    try {
      for (const channel of channels) {
        stop.signal.throwIfAborted();
        const cursor = cursors.current.get(channel.id) || {before: "", bytes: 0, complete: false};
        if (cursor.complete) continue;
        const result = await scanHistory(client, channel.id, stop.signal, page => {
          const own = page.filter(m => m.author.id === actor).map(m => ({...m, channel_id: channel.id}));
          if ([...cursors.current.values()].reduce((total, value) => total + value.bytes, 0) + new TextEncoder().encode(JSON.stringify(page)).length > 16 * 1024 * 1024) throw Error("Bu görünüm 16 MB sınırına ulaştı. Yüklenen mesajları temizledikten sonra yeniden kişi seçebilirsin.");
          cursor.before = page.reduce((old, message) => !old || BigInt(message.id) < BigInt(old) ? message.id : old, cursor.before);
          cursor.bytes += new TextEncoder().encode(JSON.stringify(page)).length;
          cursors.current.set(channel.id, cursor);
          setMessages(old => [...old, ...own]);
        }, cursor.before, cursor.bytes);
        cursor.complete = result.complete;
        cursors.current.set(channel.id, cursor);
      }
      setStatus("Geçmiş okundu. Yüklenen kendi mesajlarını filtreleyip silme önizlemesini incele. " + channels.length + "/" + friends.length + " konuşma bulundu.");
    } catch (error) { setStatus(stop.signal.aborted ? "Okuma durduruldu; yüklenen mesajlar korunuyor." : String(error)); }
    finally { setScanned(true); release(); control.current = null; onBusy(false); }
  }
  const title = friends.length === 1 ? friends[0].user.global_name || friends[0].user.username : friends.length + " kişi";
  return <section className="friendMessages" aria-label="DM Temizleyici">
    <div className="sectionTitle"><h2>{title} · Dm Temizleyici</h2>
      <button className="textButton" disabled={busy} onClick={onClose}>Kişi seçimine dön</button></div>
    {initialChannels&&friends.length===1&&<p className="resourceHint">Discord kullanıcı ID’si: {friends[0].id}</p>}
    <p className="resourceHint">{friends.map(f => f.user.global_name || f.user.username).join(", ")} · Yalnız kendi mesajların okunup silme önizlemesine alınır.</p>
    <div className="fieldTools"><button className="primary" disabled={busy || loading || !channels.length} onClick={() => void read()}>{scanned ? "Geçmişi okumaya devam et" : "Geçmişi oku"}</button>
      {control.current && <button className="textButton" onClick={() => control.current?.abort()}>Okumayı durdur</button>}
      <span>{messages.length} kendi mesajın yüklendi</span></div>
    {scanned && channels.length > 0 && <MessageCleaner initiallyOpen client={client} channel={{id:"multi",name:title + " · DM"}} channels={channels} userId={actor} messages={messages} onBusy={onBusy} onJob={onJob}
      route={{page:"Discord",view:"Arkadaşlar"}} onRemoved={ids=>setMessages(old=>old.filter(m=>!ids.includes(m.id)))}/>}
    <p className="workspaceStatus" role="status">{status}</p>
  </section>;
}
