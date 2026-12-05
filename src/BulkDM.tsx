import {isConfirmation} from "./confirmation";
import { UserText } from "./UserText";
import { useEffect, useRef, useState } from "react";
import { taskControls, navigateTask } from "./task-control";
import { Send, Download, Pause } from "lucide-react";
import {
  DiscordClient,
  downloadJson,
  type Relationship,
  type Guild,
} from "./discord";
import { dmKey, makeDM, parseDM, runDM, type DMPlan } from "./dm";
import type { OperationJob } from "./OperationDialog";
import { guildRecipients } from "./recipients";
import { Avatar, GuildPicker, SelectionToolbar } from "./Pickers";
import { searchMatch } from "./ui-utils";
export function BulkDM({
  client,
  actor,
  guilds,
  busy,
  onBusy,
  onJob,
}: {
  client: DiscordClient;
  actor: string;
  guilds: Guild[];
  busy: boolean;
  onBusy: (b: boolean) => void;
  onJob: (j: OperationJob) => void;
}) {
  const [source, setSource] = useState("friends"),
    [guild, setGuild] = useState(guilds[0]?.id || ""),
    [directoryMode, setDirectoryMode] = useState<
      "online" | "friends" | "directory"
    >("online"),
    [coverage, setCoverage] = useState("");
  const [friends, setFriends] = useState<Relationship[]>([]),
    [selected, setSelected] = useState(new Set<string>()),
    [content, setContent] = useState(""),
    [query, setQuery] = useState(""),
    [notice, setNotice] = useState("");
  const [delay, setDelay] = useState(3),
    [botToken, setBotToken] = useState("");
  const directoryClient = useRef<DiscordClient | null>(null);
  const [plan, setPlan] = useState<DMPlan | null>(() => {
    try {
      return parseDM(localStorage.getItem(dmKey));
    } catch {
      return null;
    }
  });
  const [preview, setPreview] = useState<DMPlan | null>(null),
    [confirm, setConfirm] = useState(""),
    [running, setRunning] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null),
    active = useRef(false),
    controller = useRef<AbortController | null>(null);
  useEffect(() => {
    if (preview) {
      setConfirm("");
      dialog.current?.showModal();
    } else dialog.current?.close();
  }, [!!preview]);
  useEffect(() => () => controller.current?.abort(), []);
  function persist(value: DMPlan) {
    localStorage.setItem(dmKey, JSON.stringify(value));
    setPlan(value);
  }
  async function load() {
    if (busy) return;
    setNotice("");
    setCoverage("");
    setFriends([]);
    setSelected(new Set());
    const mode = source === "guild" ? directoryMode : "friends";
    if (source === "guild" && !guild) {
      setCoverage("Bir sunucu seç.");
      return;
    }
    const control = new AbortController();
    controller.current = control;
    const release = taskControls.begin({
      key: crypto.randomUUID(),
      title: "DM alıcılarını yükle",
      detail: "Seçili üye kaynağı",
      route: { page: "Discord", view: "Toplu DM" },
      stop: () => control.abort(),
    });
    onBusy(true);
    try {
      if (source === "guild") {
        const api =
          mode === "directory" && botToken.trim()
            ? new DiscordClient(
                botToken.trim().startsWith("Bot ")
                  ? botToken
                  : "Bot " + botToken,
              )
            : client;
        if (api !== client) directoryClient.current = api;
        const result = mode === "online"
          ? await client.onlineMembers(actor, guild, control.signal)
          : await guildRecipients(
          api,
          guild,
          mode,
          control.signal,
        );
        control.signal.throwIfAborted();
        setFriends(result.rows.filter((r) => r.id !== actor));
        setCoverage(result.coverage);
      } else {
        const rows = await client.get<Relationship[]>(
          "/users/@me/relationships",
        );
        if (!Array.isArray(rows)) throw Error("Arkadaş listesi okunamadı.");
        setFriends(rows.filter((r) => r.type === 1 && r.id === r.user?.id));
        setCoverage("Arkadaşların");
      }
    } catch (e) {
      setNotice(control.signal.aborted ? "Üye listesi yükleme durduruldu." : e instanceof Error ? e.message : String(e));
    } finally {
      release();
      directoryClient.current?.close();
      directoryClient.current = null;
      controller.current = null;
      onBusy(false);
    }
  }
  useEffect(() => {
    setFriends([]);
    setSelected(new Set());
    void load();
  }, [client, source, guild, directoryMode]);
  const visibleFriends = friends.filter((r) =>
    searchMatch((r.user.global_name || r.user.username) + " " + r.id, query),
  );
  async function send() {
    if (!preview || active.current || !isConfirmation(confirm, "GÖNDER")) return;
    active.current = true;
    setRunning(true);
    onBusy(true);
    setNotice("");
    const snapshot = preview,
      stop = new AbortController();
    controller.current = stop;
    const release = taskControls.begin({
      key: "dm-" + snapshot.key,
      title: "Toplu DM",
      detail: snapshot.targets.length + " alıcı",
      route: { page: "Discord", view: "Toplu DM" },
      stop: () => stop.abort(),
      show: () => dialog.current?.showModal(),
    });
    try {
      if (!navigator.locks)
        throw Error("Bu ortam güvenli gönderim kilidini desteklemiyor.");
      await navigator.locks.request(
        "discordasistan-dm",
        { ifAvailable: true },
        async (lock) => {
          if (!lock) throw Error("Başka bir pencerede DM gönderimi var.");
          const stored = parseDM(localStorage.getItem(dmKey));
          if (stored && stored.key !== snapshot.key)
            throw Error("Başka bir DM kaydı var. Önce onu kapat.");
          if (stored && JSON.stringify(stored) !== JSON.stringify(snapshot))
            throw Error("DM kaydı değişti. Önizlemeyi yeniden aç.");
          const result = await runDM(
            snapshot,
            actor,
            client,
            persist,
            stop.signal,
            (p) => setPreview(p),
          );
          const sent = result.targets.filter((t) => t.state === "sent").length;
          const text =
            sent +
            "/" +
            result.targets.length +
            " gönderim doğrulandı." +
            (stop.signal.aborted ? " Durduruldu." : " Sonuçları incele.");
          setNotice(text);
          onJob({
            key: "dm-" + result.key,
            at: result.at,
            title: "Toplu DM",
            detail: result.targets.length + " alıcı",
            outcome: sent === result.targets.length ? "completed" : "failed",
            message: text,
          });
        },
      );
    } catch (e) {
      setNotice((e as Error).message);
      try {
        setPlan(parseDM(localStorage.getItem(dmKey)));
      } catch {}
    } finally {
      release();
      controller.current = null;
      active.current = false;
      setRunning(false);
      onBusy(false);
    }
  }
  const label = {
    pending: "Bekliyor",
    opening: "DM açılıyor",
    sending: "Gönderiliyor",
    sent: "Gönderildi",
    failed: "Reddedildi",
    unknown: "Belirsiz",
  };
  return (
    <section className="dmStudio">
      <div className="sectionTitle">
        <div>
          <h2>Toplu DM</h2>
          <p className="resourceHint">
            Alıcıları seç, mesajını yaz ve önizle.
          </p>
        </div>
        <button className="textButton" disabled={busy} onClick={load}>
          Listeyi yenile
        </button>
      </div>
      <p className="resourceHint">
        Seçili alıcıların tamamı önizlemede gösterilir. Gönderimler arasında
        seçtiğin aralık beklenir; hız sınırı veya hata kuyruğu durdurur. Etiket
        bildirimleri kapalıdır.
      </p>
      {!plan && (
        <>
          <div className="managerTabs">
            <button
              disabled={busy}
              aria-pressed={source === "friends"}
              onClick={() => setSource("friends")}
            >
              Arkadaşlarım
            </button>
            <button
              disabled={busy}
              aria-pressed={source === "guild"}
              onClick={() => { if (source !== "guild") setDirectoryMode("online"); setSource("guild"); }}
            >
              Sunucu üyeleri
            </button>
          </div>
          {source === "guild" && (
            <div className="templateGrid">
              <GuildPicker
                guilds={guilds}
                value={guild}
                onChange={setGuild}
                disabled={busy}
              />
              <label className="hookInput">
                Üye kaynağı
                <select
                  disabled={busy}
                  value={directoryMode}
                  onChange={(e) =>
                    setDirectoryMode(e.target.value as typeof directoryMode)
                  }
                >
                  <option value="online">Şu anda çevrim içi olanlar</option>
                  <option value="friends">Bu sunucudaki arkadaşlarım</option>
                  <option value="directory">
                    Tam üye dizini · API erişimi gerekir
                  </option>
                </select>
              </label>
            </div>
          )}
          <p className="resourceHint">{coverage}</p>
        </>
      )}
      {!plan ? (
        <div className="dmComposeLayout">
          <div className="dmRecipientsPane">
            <label className="hookInput">
              Alıcı ara
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                disabled={busy}
              />
            </label>
            <SelectionToolbar
              selected={selected}
              ids={visibleFriends.map((r) => r.id)}
              onChange={setSelected}
              disabled={busy}
            />
            {source === "guild" && directoryMode === "directory" && (
              <details className="templateEditor">
                <summary>İsteğe bağlı bot üye dizini</summary>
                <label className="hookInput">
                  Yalnız üye listesini okumak için bot tokeni
                  <input
                    type="password"
                    autoComplete="off"
                    disabled={busy}
                    value={botToken}
                    onChange={(e) => setBotToken(e.target.value)}
                    placeholder="Bu oturumda tutulur; mesajlar giriş yaptığın hesapla gönderilir"
                  />
                </label>
                <button
                  className="textButton"
                  disabled={busy || !botToken.trim()}
                  onClick={() => void load()}
                >
                  Bot dizinini oku
                </button>
                <p className="resourceHint">
                  Botun sunucuda olması ve üye dizinine erişebilmesi gerekir.
                  Anahtar kaydedilmez.
                </p>
              </details>
            )}
            <div className="dmRecipients">
              {visibleFriends.map((r) => (
                <label key={r.id} className="entityRow">
                  <input
                    type="checkbox"
                    disabled={busy}
                    checked={selected.has(r.id)}
                    onChange={() =>
                      setSelected((old) => {
                        const next = new Set(old);
                        next.has(r.id) ? next.delete(r.id) : next.add(r.id);
                        return next;
                      })
                    }
                  />
                  <Avatar item={r.user} kind="user" />
                  <span>
                    <UserText>{r.user.global_name || r.user.username}</UserText>
                    <small>{r.id}</small>
                  </span>
                </label>
              ))}
            </div>
          </div>
          <div className="dmMessagePane">
            <label className="hookInput">
              Mesaj
              <textarea
                rows={6}
                value={content}
                maxLength={2000}
                disabled={busy}
                onChange={(e) => setContent(e.target.value)}
              />
            </label>
            <p className="resourceHint">
              {selected.size} alıcı · {content.length}/2000 karakter
            </p>
            <label className="hookInput">
              Gönderim aralığı · saniye
              <input
                type="number"
                min={1}
                max={60}
                disabled={busy}
                value={delay}
                onChange={(e) => setDelay(Number(e.target.value))}
              />
            </label>
            <button
              className="primary"
              disabled={busy || !selected.size || !content.trim()}
              onClick={() => {
                try {
                  setPreview(
                    makeDM(
                      actor,
                      content,
                      friends
                        .filter((r) => selected.has(r.id))
                        .map((r) => ({
                          id: r.id,
                          name: r.user.global_name || r.user.username,
                        })),
                      source === "guild" ? guild : undefined,
                      delay * 1000,
                    ),
                  );
                } catch (e) {
                  setNotice((e as Error).message);
                }
              }}
            >
              <Send size={16} />
              Gönderimi incele
            </button>
          </div>
        </div>
      ) : (
        <div className="dmReceipt">
          <h3>Kayıtlı gönderim</h3>
          <p className="resourceHint">
            Mesaj, alıcılar ve sonuçlar bu cihazda tutulur. Anahtar kaydedilmez.
            Kesilen gönderimler otomatik başlamaz.
          </p>
          <p className="dmText">{plan.content}</p>
          {plan.targets.map((t) => (
            <div className="resourceRow" key={t.id}>
              <div>
                <strong><UserText>{t.name}</UserText></strong>
                <small>{t.error || t.message || t.id}</small>
              </div>
              <span>{label[t.state]}</span>
            </div>
          ))}
          <div className="fieldTools">
            <button
              className="textButton"
              onClick={() => downloadJson("dm-makbuzu.json", plan)}
            >
              <Download size={16} />
              Makbuz indir
            </button>
            <button
              className="primary"
              disabled={
                busy ||
                plan.actor !== actor ||
                plan.targets.some((t) => t.state === "unknown") ||
                !plan.targets.some((t) => t.state === "pending")
              }
              onClick={() => setPreview(structuredClone(plan))}
            >
              Kalanları incele
            </button>
            <button
              className="textButton"
              disabled={busy}
              onClick={() => {
                setPreview(null);
                dialog.current?.close();
                if (
                  window.confirm(
                    "Mesaj ve makbuz bu cihazdan silinsin mi? Önce makbuzu indirebilirsin. Bu işlem gönderilen DM'leri silmez.",
                  )
                ) {
                  localStorage.removeItem(dmKey);
                  setPlan(null);
                }
              }}
            >
              Kaydı kapat
            </button>
          </div>
        </div>
      )}
      <p role="status" className="workspaceStatus">
        {notice}
      </p>
      <dialog
        ref={dialog}
        className="deliveryDialog"
        onCancel={(e) => {
          if (active.current) e.preventDefault();
          else setPreview(null);
        }}
        aria-labelledby="dmTitle"
      >
        <div className="deliveryHead">
          <h2 id="dmTitle">DM gönderimini incele</h2>
        </div>
        <div className="deliveryBody">
          <p className="dmText">{preview?.content}</p>
          <p className="resourceHint">
            Aralık: {(preview?.delayMs ?? 3000) / 1000} saniye ·{" "}
            {preview?.targets.length} alıcı
          </p>
          {preview?.targets.map((t) => (
            <div className="resourceRow" key={t.id}>
              <div>
                <strong><UserText>{t.name}</UserText></strong>
                <small>{t.id}</small>
              </div>
              <span>{label[t.state]}</span>
            </div>
          ))}
          {!running && (
            <label className="hookInput">
              Devam etmek için GÖNDER yaz
              <input
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
              />
            </label>
          )}
          <p role="status" className="workspaceStatus">
            {notice}
          </p>
        </div>
        <div className="deliveryFoot">
          {running && (
            <button
              className="textButton"
              onClick={() => {
                dialog.current?.close();
                navigateTask({ page: "İşlem merkezi" });
              }}
            >
              İşlem merkezinde izle
            </button>
          )}
          {running ? (
            <button
              className="textButton"
              onClick={() => controller.current?.abort()}
            >
              <Pause size={16} />
              Durdur
            </button>
          ) : (
            <button className="textButton" onClick={() => setPreview(null)}>
              Kapat
            </button>
          )}
          <button
            className="primary"
            disabled={
              running ||
              !isConfirmation(confirm, "GÖNDER") ||
              preview?.targets.some((t) => t.state === "unknown") ||
              !preview?.targets.some((t) => t.state === "pending")
            }
            onClick={send}
          >
            Seçilenlere gönder
          </button>
        </div>
      </dialog>
    </section>
  );
}
