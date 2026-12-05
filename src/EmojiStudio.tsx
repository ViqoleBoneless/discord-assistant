import { EmojiFileImport } from "./EmojiFileImport";
import { useEffect, useRef, useState } from "react";
import type { DiscordClient, Guild } from "./discord";
import type { Operation } from "./OperationDialog";
import type { ArchiveEmoji } from "./emoji-archive";
import { EmojiArchive } from "./EmojiArchive";
import { GuildPicker } from "./Pickers";
import { readLinkedMessage, extractEmojis } from "./content-tools";

type SourceResult = { items: ArchiveEmoji[]; id: string; name: string };
export function EmojiStudio({client, actor, guilds, busy, onBusy, onOperation, active = true}: {
  client: DiscordClient; actor: string; guilds: Guild[]; busy: boolean; active?: boolean;
  onBusy: (b: boolean) => void; onOperation: (o: Operation) => void;
}) {
  const [source, setSource] = useState("Sunucudan");
  const [guild, setGuild] = useState(guilds[0]?.id || "");
  const [url, setUrl] = useState("");
  const [cache, setCache] = useState<Record<string, SourceResult>>({});
  const [status, setStatus] = useState("");
  const [loading, setLoading] = useState(false);
  const seq = useRef(0);
  const owner = useRef(client);
  const key = source === "Sunucudan" ? "guild:" + guild : "message:" + url.trim();
  const result = owner.current === client ? cache[key] : undefined;
  useEffect(() => {
    owner.current = client;
    setCache({});
    setStatus("");
    setLoading(false);
    return () => { seq.current++; };
  }, [client]);
  useEffect(() => { if (!active) { seq.current++; setLoading(false); setStatus(""); } }, [active]);
  function change(action: () => void) {
    seq.current++;
    setLoading(false);
    setStatus("");
    action();
  }
  async function load() {
    if (busy || loading || (source === "Sunucudan" && !guild)) return;
    const n = ++seq.current;
    setLoading(true);
    setStatus("Emoji listesi okunuyor…");
    try {
      let data: SourceResult;
      if (source === "Sunucudan") {
        const items = await client.get<ArchiveEmoji[]>("/guilds/" + guild + "/emojis");
        data = { items, id: guild, name: guilds.find(g => g.id === guild)?.name || "Sunucu" };
      } else {
        const linked = await readLinkedMessage(client, url);
        data = { items: extractEmojis(linked.message), id: linked.target.guild === "@me" ? linked.target.channel : linked.target.guild, name: "Mesaj emojileri" };
      }
      if (n !== seq.current) return;
      setCache(old => ({ ...old, [key]: data }));
      setStatus(data.items.length ? data.items.length + " emoji bulundu." : "Bu kaynakta özel emoji bulunamadı.");
    } catch (e) {
      if (n === seq.current) setStatus(e instanceof Error ? e.message : String(e));
    } finally {
      if (n === seq.current) setLoading(false);
    }
  }
  return <section className="emojiStudio">
    <div className="managerTabs" aria-label="Emoji kaynağı">
      {["Sunucudan", "Mesajdan", "Dosyadan"].map(t => <button key={t} aria-pressed={t === source} disabled={busy} onClick={() => change(() => setSource(t))}>{t}</button>)}
    </div>
    {source === "Dosyadan" ? <EmojiFileImport client={client} actor={actor} guilds={guilds} busy={busy} onOperation={onOperation}/> : <>
    {source === "Sunucudan"
      ? <GuildPicker guilds={guilds} value={guild} onChange={value => change(() => setGuild(value))} disabled={busy} />
      : <label className="entitySearch">Mesaj bağlantısı<input value={url} disabled={busy} onChange={e => change(() => setUrl(e.target.value))} placeholder="https://discord.com/channels/…" aria-label="Emoji için mesaj bağlantısı" /></label>}
    <div className="fieldTools">
      <button className="primary" disabled={busy || loading || !(source === "Sunucudan" ? guild : url.trim())} onClick={() => void load()}>{loading ? "Liste okunuyor…" : result ? "Listeyi yenile" : "Emojileri getir"}</button>
      {loading && <button className="textButton" onClick={() => change(() => {})}>Beklemeyi durdur</button>}
    </div>
    <p className="resourceHint">Kaynağı seçip emojileri getir. Kaynak değiştirmek yeniden yükleme başlatmaz; okunan listeler bu oturumda korunur.</p>
    <p className="workspaceStatus" role="status">{status}</p>
    {active && result && <EmojiArchive key={key + ":" + result.items.map(i => i.id + (i.animated ? "a" : "")).join(",")} emojis={result.items} guild={{id: result.id, name: result.name}} client={client} actor={actor} guilds={guilds} busy={busy} onBusy={onBusy} onOperation={onOperation} />}
    </>}
  </section>;
}
