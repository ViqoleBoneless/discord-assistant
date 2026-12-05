import { UserText } from "./UserText";
import { useEffect, useRef, useState } from "react";
import { Download, Music, Square } from "lucide-react";
import { zipSync, strToU8 } from "fflate";
import { type DiscordClient, type Guild, id } from "./discord";
import { GuildPicker, SelectionToolbar } from "./Pickers";
import { searchMatch } from "./ui-utils";
import { mediaUrl, mediaFormat, type MediaItem } from "./media";
import { appFetch } from "./network";
import { downloadZip } from "./emoji-archive";
import { taskControls } from "./task-control";
import {SoundboardStudio} from './SoundboardStudio';
import type {Operation} from './OperationDialog';
type MediaProps={client:DiscordClient;guilds:Guild[];busy:boolean;onBusy:(b:boolean)=>void;actor:string;onOperation:(operation:Operation)=>void};
export function MediaStudio(props:MediaProps){
  const [tab,setTab]=useState<'archive'|'sounds'>('archive');
  return <section><div className="managerTabs" aria-label="Sunucu medyası bölümü"><button disabled={props.busy} aria-pressed={tab==='archive'} onClick={()=>setTab('archive')}>Medya arşivi</button><button disabled={props.busy} aria-pressed={tab==='sounds'} onClick={()=>setTab('sounds')}>Soundboard yöneticisi</button></div>{tab==='archive'?<MediaArchive {...props}/>:<SoundboardStudio {...props}/>}</section>;
}
function MediaArchive({
  client,
  guilds,
  busy,
  onBusy,
}: {
  client: DiscordClient;
  guilds: Guild[];
  busy: boolean;
  onBusy: (b: boolean) => void;
}) {
  const [guild, setGuild] = useState(guilds[0]?.id || ""),
    [rows, setRows] = useState<MediaItem[]>([]),
    [selected, setSelected] = useState(new Set<string>()),
    [query, setQuery] = useState(""),
    [status, setStatus] = useState("");
  const stop = useRef<AbortController | null>(null);
  const [result, setResult] = useState<Uint8Array | null>(null);
  useEffect(() => {
    let live = true;
    if (!guild) return;
    setRows([]);
    setResult(null);
    setSelected(new Set());
    onBusy(true);
    void (async () => {
      const out: MediaItem[] = [];
      const errors: string[] = [];
      for (const kind of ["sticker", "sound"] as const) {
        try {
          const raw = await client.get<any>(
            "/guilds/" +
              guild +
              (kind === "sticker" ? "/stickers" : "/soundboard-sounds"),
          );
          const list = kind === "sticker" ? raw : raw.items;
          if (!Array.isArray(list) || list.length > 1000)
            throw Error("Medya listesi sınırı geçersiz.");
          for (const m of list) {
            const item: MediaItem = {
              id: id(kind === "sticker" ? m.id : m.sound_id),
              name: String(m.name).slice(0, 100),
              kind,
              format: m.format_type,
            };
            mediaUrl(item);
            out.push(item);
          }
        } catch (e) {
          errors.push(
            (kind === "sticker" ? "Çıkartmalar" : "Sesler") + ": " + String(e),
          );
        }
      }
      if (live) {
        setRows(out);
        setSelected(new Set(out.map((m) => m.id)));
        setStatus(errors.join(" · ") || out.length + " medya hazır.");
      }
    })().finally(() => {
      onBusy(false);
    });
    return () => {
      live = false;
      stop.current?.abort();
    };
  }, [client, guild]);
  async function prepare() {
    if (busy) return;
    const control = new AbortController();
    stop.current = control;
    onBusy(true);
    setResult(null);
    const release = taskControls.begin({
      key: crypto.randomUUID(),
      title: "Sunucu medyası arşivi",
      detail: guild,
      route: { page: "Discord", view: "Sunucu medyası" },
      stop: () => control.abort(),
    });
    const files: Record<string, Uint8Array> = {},
      report: { id: string; file?: string; error?: string }[] = [];
    let total = 0;
    try {
      for (const item of rows.filter((m) => selected.has(m.id))) {
        if (control.signal.aborted) break;
        try {
          const response = await appFetch(mediaUrl(item), {
            signal: control.signal,
            credentials: "omit",
            redirect: "error",
          });
          if (!response.ok) throw Error("HTTP " + response.status);
          const reader = response.body?.getReader();
          if (!reader) throw Error("Medya boş.");
          const parts: Uint8Array[] = [];
          let size = 0;
          try {
            for (;;) {
              control.signal.throwIfAborted();
              const { done, value } = await reader.read();
              if (done) break;
              size += value.length;
              if (size > 2 * 1024 * 1024 || total + size > 32 * 1024 * 1024)
                throw Error("Medya arşivinin boyut sınırı aşıldı.");
              parts.push(value);
            }
          } finally {
            await reader.cancel().catch(() => {});
            reader.releaseLock();
          }
          const bytes = new Uint8Array(size);
          let offset = 0;
          parts.forEach((p) => {
            bytes.set(p, offset);
            offset += p.length;
          });
          const ext = mediaFormat(item, bytes);
          const file =
            item.kind +
            "/" +
            (item.name.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 64) ||
              "media") +
            "_" +
            item.id +
            "." +
            ext;
          files[file] = bytes;
          total += bytes.length;
          report.push({ id: item.id, file });
        } catch (e) {
          if (control.signal.aborted) break;
          report.push({ id: item.id, error: String(e) });
        }
        setStatus(report.length + " medya işlendi.");
      }
      files["rapor.json"] = strToU8(
        JSON.stringify(
          {
            guild,
            stopped: control.signal.aborted,
            selected: selected.size,
            results: report,
          },
          null,
          2,
        ),
      );
      setResult(zipSync(files));
      setStatus(
        report.filter((r) => r.file).length +
          " / " +
          selected.size +
          " medya arşivlendi." +
          (control.signal.aborted ? " Durduruldu; kısmi arşiv." : ""),
      );
    } finally {
      release();
      stop.current = null;
      onBusy(false);
    }
  }
  const visible = rows.filter((m) => searchMatch(m.name + " " + m.id, query));
  return (
    <section>
      <div className="managerTop">
        <div>
          <span className="managerEyebrow">TOPLULUĞUN SESİ</span>
          <h2>Sunucu medyası</h2>
          <p>
            Çıkartmaları ve soundboard seslerini özgün dosyalarıyla arşivle.
          </p>
        </div>
        <GuildPicker
          guilds={guilds}
          value={guild}
          onChange={setGuild}
          disabled={busy}
        />
      </div>
      <label className="entitySearch">
        <input
          aria-label="Medya ara"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Ad veya kimlik ara"
        />
      </label>
      <SelectionToolbar
        ids={visible.map((m) => m.id)}
        selected={selected}
        onChange={setSelected}
        disabled={busy}
      />
      <div className="mediaGrid">
        {visible.map((m) => (
          <label className="mediaCard" key={m.id}>
            <input
              type="checkbox"
              disabled={busy}
              checked={selected.has(m.id)}
              onChange={() =>
                setSelected((old) => {
                  const n = new Set(old);
                  n.has(m.id) ? n.delete(m.id) : n.add(m.id);
                  return n;
                })
              }
            />
            {m.kind === "sticker" && m.format !== 3 ? (
              <img
                src={mediaUrl(m)}
                loading="lazy"
                referrerPolicy="no-referrer"
                alt=""
              />
            ) : (
              <Music size={30} />
            )}
            <strong><UserText>{m.name}</UserText></strong>
            <small>
              {m.kind === "sound"
                ? "Soundboard"
                : m.format === 3
                  ? "Lottie çıkartma"
                  : "Çıkartma"}{" "}
              · {m.id}
            </small>
          </label>
        ))}
      </div>
      <div className="fieldTools">
        <button
          className="primary"
          disabled={busy || !selected.size}
          onClick={() => void prepare()}
        >
          <Download size={16} />
          Arşivi hazırla
        </button>
        {stop.current && (
          <button className="textButton" onClick={() => stop.current?.abort()}>
            <Square size={14} />
            Durdur
          </button>
        )}
        {result && (
          <button
            className="textButton"
            onClick={() => downloadZip(result, "sunucu-medyasi.zip")}
          >
            ZIP indir
          </button>
        )}
      </div>
      <p className="workspaceStatus" role="status">
        {status}
      </p>
    </section>
  );
}
