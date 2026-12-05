import { UserText } from "./UserText";
import type {OperationJob} from "./OperationDialog";
import { DmBackups } from "./DmBackups";
import { useRef, useState, useEffect } from "react";
import { Search, Download, Pause, RefreshCw, Users } from "lucide-react";
import {
  privateChannels,
  activeThreads,
  archivedThreads,
  normalizeChannels,
  scanHistory,
} from "./discovery";
import {
  id,
  downloadJson,
  type DiscordClient,
  type Guild,
  type Channel,
  type Message,
} from "./discord";
import { MessageCleaner, type CleanJob } from "./MessageCleaner";
import { taskControls } from "./task-control";
import { Avatar, SelectionToolbar } from "./Pickers";
import { searchMatch } from "./ui-utils";
export function Conversations(props: Parameters<typeof ThreadConversations>[0]) {
  if (!props.threadsGuild) return <DmBackups client={props.client} actor={props.actor} busy={props.busy} onBackupJob={props.onBackupJob}/>;
  return <ThreadConversations {...props}/>;
}
function ThreadConversations({
  client,
  actor,
  threadsGuild,
  busy,
  onBusy,
  onJob,
  onArchive,
}: {
  client: DiscordClient;
  onBackupJob?: (job: OperationJob) => void;
  actor: string;
  guilds: Guild[];
  threadsGuild?: Guild;
  busy: boolean;
  onBusy: (b: boolean) => void;
  onJob: (j: CleanJob) => void;
  onArchive: (name: string, rows: Message[]) => Promise<void>;
}) {
  const guild = threadsGuild?.id || "";
  const [scope, setScope] = useState(threadsGuild ? "active" : "dm"),
    [parents, setParents] = useState<Channel[]>([]),
    [parent, setParent] = useState(""),
    [rows, setRows] = useState<Channel[]>([]),
    [selected, setSelected] = useState<Channel | null>(null),
    [messages, setMessages] = useState<Message[]>([]),
    [query, setQuery] = useState(""),
    [status, setStatus] = useState(""),
    [manual, setManual] = useState("");
  const stop = useRef<AbortController | null>(null),
    lock = useRef(false);
  const [limit, setLimit] = useState(200);
  const [selection, setSelection] = useState(new Set<string>()),
    [multi, setMulti] = useState<Channel[]>([]),
    [scanLimit, setScanLimit] = useState(1000);
  useEffect(() => () => stop.current?.abort(), []);
  async function task(fn: (signal: AbortSignal) => Promise<void>) {
    if (busy || lock.current) return;
    lock.current = true;
    const control = new AbortController();
    stop.current = control;
    onBusy(true);
    const release = taskControls.begin({
      key: crypto.randomUUID(),
      title: "Konuşma keşfi / geçmiş taraması",
      detail: "Yüklenen kayıtlar bu oturumda korunur.",
      route: { page: "Discord", view: "Konuşmalar", conversation: threadsGuild ? "threads" : "dm" },
      stop: () => control.abort(),
    });
    setStatus("");
    try {
      await fn(control.signal);
    } catch (e) {
      setStatus(
        control.signal.aborted
          ? "Durduruldu. Yüklenen kayıtlar korunuyor."
          : e instanceof Error
            ? e.message
            : String(e),
      );
    } finally {
      release();
      stop.current = null;
      lock.current = false;
      onBusy(false);
    }
  }
  async function load(signal: AbortSignal) {
    setSelection(new Set());
    setMulti([]);
    setQuery("");
    setSelected(null);
    setMessages([]);
    setRows([]);
    let result: Channel[];
    if (scope === "dm") result = await privateChannels(client);
    else if (scope === "active") result = await activeThreads(client, guild);
    else {
      if (!parent) throw Error("Üst kanal seç.");
      result = await archivedThreads(
          client,
          parent,
          guild,
          scope === "private" ? "private" : "public",
          signal,
          (n) => { if (!signal.aborted) setStatus(n + " konu bulundu."); },
        );
    }
    signal.throwIfAborted();
    setRows(result);
  }
  useEffect(() => {
    if (scope === "dm" || scope === "active" || parent) void task(load);
  }, [client, scope, guild, parent]);
  useEffect(() => {
    if (!["public", "private"].includes(scope) || !guild) return;
    let live = true;
    void client
      .get<unknown>("/guilds/" + guild + "/channels")
      .then((raw) => {
        if (live)
          setParents(
            normalizeChannels(raw).filter((c) =>
              [0, 5, 15, 16].includes(c.type),
            ),
          );
      })
      .catch((e) => {
        if (live) setStatus(String(e));
      });
    return () => {
      live = false;
    };
  }, [client, scope, guild]);
  async function readMany() {
    if (!Number.isInteger(scanLimit) || scanLimit < 100 || scanLimit > 100000) {
      setStatus("Kanal başına 100–100.000 mesaj seç.");
      return;
    }
    const targets = rows.filter((c) => selection.has(c.id));
    await task(async (signal) => {
      const all: Message[] = [];
      for (const c of targets) {
        signal.throwIfAborted();
        let before = "";
        while (all.filter((m) => m.channel_id === c.id).length < scanLimit) {
          signal.throwIfAborted();
          const page = await client.messages(c.id, before);
          signal.throwIfAborted();
          if (!page.length) break;
          const count = all.filter((m) => m.channel_id === c.id).length;
          all.push(
            ...page
              .slice(0, scanLimit - count)
              .map((m) => ({ ...m, channel_id: c.id })),
          );
          if (
            new TextEncoder().encode(JSON.stringify(all)).length >
            16 * 1024 * 1024
          )
            throw Error(
              "Seçim 16 MB görünüm sınırını aştı; daha küçük kapsam seç veya Yedekler bölümünü kullan.",
            );
          setStatus(c.name + " · " + all.length + " mesaj okundu");
          const next = page.at(-1)!.id;
          if (before && BigInt(next) >= BigInt(before))
            throw Error("Mesaj sayfalaması ilerlemiyor.");
          before = next;
          if (page.length < 100) break;
        }
      }
      setMulti(targets);
      setSelected({
        id: "multi",
        name: targets.length + " konuşmada toplu temizlik",
        type: 1,
      });
      setMessages(all);
      setStatus(
        "Seçili kanallar okundu. Filtreleri ve silinecek mesajları incele.",
      );
    });
  }
  async function read(channel: Channel, all = false) {
    await task(async (signal) => {
      const same = selected?.id === channel.id,
        existing = same ? messages : [];
      setSelected(channel);
      if (!same) {
        setMessages([]);
        setQuery("");
        setLimit(200);
      }
      if (all) {
        const result = await scanHistory(
          client,
          channel.id,
          signal,
          (page) => {
            if (signal.aborted) return;
            setMessages((old) => {
              const ids = new Set(old.map((m) => m.id));
              return [...old, ...page.filter((m) => !ids.has(m.id))];
            });
          },
          existing.at(-1)?.id || "",
          new TextEncoder().encode(JSON.stringify(existing)).length,
        );
        setStatus(
          result.complete
            ? "Erişilebilir geçmiş tarandı."
            : "Durduruldu; yüklenen mesajlar korunuyor.",
        );
      } else {
        const page = await client.messages(channel.id);
        signal.throwIfAborted();
        setMessages(page);
        setStatus(page.length + " mesaj yüklendi.");
      }
    });
  }
  return (
    <section className="conversationStudio">
      <div className="sectionTitle">
        <h2>{threadsGuild ? "Sunucu konuları" : "Özel mesajlar"}</h2>
        <button
          className="textButton"
          disabled={busy || (scope !== "dm" && !guild)}
          onClick={() => task(load)}
        >
          <RefreshCw size={16} />
          Konuşmaları oku
        </button>
      </div>
      {threadsGuild && <div className="archiveFilters">
        <label className="hookInput">
          Konu türü
          <select
            value={scope}
            disabled={busy}
            onChange={(e) => {
              setScope(e.target.value);
              setSelection(new Set());
              setParent("");
              setQuery("");
              setRows([]);
              setSelected(null);
              setMessages([]);
            }}
          >
            <option value="active">Aktif konular</option>
            <option value="public">Arşivlenmiş herkese açık konular</option>
            <option value="private">Arşivlenmiş özel konular</option>
          </select>
        </label>
        {["public", "private"].includes(scope) && (
          <label className="hookInput">
            Üst kanal
            <select
              value={parent}
              disabled={busy}
              onChange={(e) => setParent(e.target.value)}
            >
              <option value="">Üst kanal seç</option>
              {parents.map((c) => (
                <option key={c.id} value={c.id}>
                  <UserText>{c.name}</UserText>
                </option>
              ))}
            </select>
          </label>
        )}
      </div>}
      {["public", "private"].includes(scope) && (
        <button
          className="textButton"
          disabled={busy || !guild}
          onClick={() =>
            task(async (signal) => {
              const list = normalizeChannels(
                await client.get("/guilds/" + guild + "/channels"),
              );
              signal.throwIfAborted();
              setParents(list.filter((c) => [0, 5, 15, 16].includes(c.type)));
            })
          }
        >
          Üst kanalları oku
        </button>
      )}
      <details className="conversationAdvanced">
        <summary>Kimlikle konuşma aç</summary>
      <div className="fieldTools">
        <label className="hookInput">
          Kanal / konu kimliği
          <input
            disabled={busy}
            value={manual}
            onChange={(e) => setManual(e.target.value)}
          />
        </label>
        <button
          className="textButton"
          disabled={busy || !manual}
          onClick={() =>
            task(async (signal) => {
              const list = normalizeChannels([
                await client.get("/channels/" + id(manual)),
              ]);
              signal.throwIfAborted();
              if (![0, 1, 2, 3, 5, 10, 11, 12, 13].includes(list[0].type))
                throw Error("Bu kanal doğrudan mesaj okuması desteklemiyor.");
              setRows(list);
              setSelection(new Set());
              setMulti([]);
              setQuery("");
              setSelected(null);
              setMessages([]);
            })
          }
        >
          Kimlikle aç
        </button>
      </div>
      </details>
      {selected ? (
        <>
          <div className="sectionTitle">
            <h3><UserText>{selected.name}</UserText></h3>
            <button
              className="textButton"
              disabled={busy}
              onClick={() => {
                setSelected(null);
                setMessages([]);
                setQuery("");
              }}
            >
              Listeye dön
            </button>
          </div>
          <div className="fieldTools">
            <button
              className="primary"
              disabled={busy}
              onClick={() => read(selected, true)}
              hidden={selected.id === "multi"}
            >
              Geçmişi tara / devam et
            </button>
            <button
              className="textButton"
              disabled={busy || !messages.length}
              onClick={() =>
                downloadJson("backup_" + selected.id + ".json", messages)
              }
            >
              <Download size={16} />
              JSON indir
            </button>
            <button
              className="textButton"
              disabled={busy || !messages.length}
              onClick={() =>
                task(async () => {
                  await onArchive("backup_" + selected.id + ".json", messages);
                  setStatus("Metin kütüphanesine kaydedildi.");
                })
              }
            >
              Kütüphaneye kaydet
            </button>
          </div>
          <p className="resourceHint">
            {messages.length} mesaj. Tarama 16 MB görünüm sınırına kadar geçmişi
            okur; daha büyük ve kalıcı yedek için Yedekler bölümünü kullan.
            Konu/DM kimliği: {selected.id}
          </p>
          <MessageCleaner
            route={{ page: "Discord", view: "Konuşmalar", conversation: threadsGuild ? "threads" : "dm" }}
            client={client}
            channel={selected}
            channels={selected.id === "multi" ? multi : undefined}
            userId={actor}
            messages={messages}
            onBusy={onBusy}
            onRemoved={(ids) =>
              setMessages((old) => old.filter((m) => !ids.includes(m.id)))
            }
            onJob={onJob}
          />
          <label className="search">
            <Search size={16} />
            <input
              aria-label="Konuşma mesajlarında ara"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Yüklenen geçmişte ara…"
            />
          </label>
          {messages
            .filter((m) =>
              (m.content + " " + m.author.username)
                .toLocaleLowerCase("tr")
                .includes(query.toLocaleLowerCase("tr")),
            )
            .slice(0, limit)
            .map((m) => (
              <article className="message" key={m.id}>
                <strong><UserText>{m.author.global_name || m.author.username}</UserText></strong>
                <time>{m.timestamp}</time>
                <p>
                  <UserText fallback={"Metin içermeyen veya API'nin metni boş döndürdüğü mesaj"}>{m.content}</UserText>
                </p>
              </article>
            ))}
          {messages.length > limit && (
            <button
              className="textButton"
              onClick={() => setLimit((n) => n + 200)}
            >
              Daha fazla mesaj göster
            </button>
          )}
        </>
      ) : (
        <>
          <label className="entitySearch">
            <Search size={16} />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Konuşma / kanal ara"
              aria-label="Konuşma ara"
            />
          </label>
          <SelectionToolbar
            selected={selection}
            ids={rows
              .filter((c) => searchMatch(c.name + " " + c.id, query))
              .map((c) => c.id)}
            onChange={setSelection}
            disabled={busy}
          />
          <div className="fieldTools">
            <label className="hookInput">
              Kanal başına okunacak mesaj
              <input
                type="number"
                min={100}
                max={100000}
                step={100}
                disabled={busy}
                value={scanLimit}
                onChange={(e) => setScanLimit(Number(e.target.value))}
              />
            </label>
            <button
              className="primary"
              disabled={busy || !selection.size}
              onClick={() => void readMany()}
            >
              Seçili konuşmalarda temizliği hazırla
            </button>
          </div>
          {rows
            .filter((c) => searchMatch(c.name + " " + c.id, query))
            .map((c) => (
              <div className="resourceRow" key={c.id}>
                <input
                  aria-label={c.name + " konuşmasını seç"}
                  type="checkbox"
                  disabled={busy}
                  checked={selection.has(c.id)}
                  onChange={() =>
                    setSelection((old) => {
                      const n = new Set(old);
                      n.has(c.id) ? n.delete(c.id) : n.add(c.id);
                      return n;
                    })
                  }
                />
                {c.type === 1 ? (
                  <Avatar kind="user" item={c.recipients?.find(u => u.id !== actor) || c.recipients?.[0] || {id: c.id, username: c.name}} />
                ) : c.type === 3 ? (
                  <span className="entityAvatar" aria-hidden="true"><Users size={20} /></span>
                ) : null}
                <div>
                  <strong><UserText>{c.name}</UserText></strong>
                  <small>
                    {c.id} · {({0:"Metin kanalı",1:"Özel mesaj",2:"Ses kanalı",3:"Grup konuşması",4:"Kategori",5:"Duyuru kanalı",10:"Duyuru konusu",11:"Konu",12:"Özel konu",13:"Sahne kanalı",15:"Forum",16:"Medya kanalı"} as Record<number,string>)[c.type] || "Konuşma"}
                  </small>
                </div>
                <button
                  className="textButton"
                  disabled={busy}
                  onClick={() => read(c)}
                >
                  Mesajları aç
                </button>
              </div>
            ))}
          {!rows.length && (
            <p className="resourceHint">
              {busy ? "Konuşmalar yükleniyor…" : threadsGuild
                ? "Bu konu türünde henüz sonuç yok. Listeyi yenileyebilir veya başka bir konu türü seçebilirsin."
                : "Özel konuşma bulunamadı. Listeyi yenileyebilirsin; bot hesapları özel konuşma listesini okuyamayabilir."}
            </p>
          )}
        </>
      )}
      {stop.current && (
        <button className="textButton" onClick={() => stop.current?.abort()}>
          <Pause size={16} />
          Taramayı durdur
        </button>
      )}
      <p className="workspaceStatus" role="status">
        {status}
      </p>
    </section>
  );
}
