import { useEffect, useRef, useState } from "react";
import { taskControls } from "./task-control";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { Radio, Play, Square, Download, Upload, Image } from "lucide-react";
import { downloadJson } from "./discord";
import {
  emptyPresence,
  gamePresencePayload,
  parsePresence,
  presencePayload,
  type PresenceDraft,
} from "./presence";
import "./presence.css";
import presets from "./presence-presets.json";
import { CustomStatus } from "./CustomStatus";
import { GamePresence, type GameSelection, type PublishedGame } from "./GamePresence";
import { UserText } from "./UserText";
import type { AiSession } from "./ai-actions";
import type { OperationJob } from "./OperationDialog";
const key = "discordasistan.presence.v1";
type PresenceStatus = { connected: boolean; application_id: string | null; game?: PublishedGame | null };
const activityLabels: Record<number, string> = { 0: "Oynuyor", 2: "Dinliyor", 3: "İzliyor", 5: "Yarışıyor" };

export function RichPresence({ session = null, blocked = false, visible = true, onBusy = () => {}, onJob = () => {} }: {
  session?: AiSession | null; blocked?: boolean; visible?: boolean; onBusy?: (busy: boolean) => void; onJob?: (job: OperationJob) => void;
}) {
  const [draft, setDraft] = useState<PresenceDraft>(() => {
    try {
      return parsePresence(localStorage.getItem(key) || "");
    } catch {
      return structuredClone(emptyPresence);
    }
  });
  const [status, setStatus] = useState("");
  const [connected, setConnected] = useState(false);
  const [liveId, setLiveId] = useState("");
  const [busy, setBusy] = useState(false);
  const [section, setSection] = useState<"activity" | "game">("activity");
  const [selection, setSelection] = useState("");
  const [game, setGame] = useState<PublishedGame | null>(null);
  const lock = useRef(false);
  const revision = useRef(0);
  const saveLatestDraft = useRef<(reportFailure: boolean) => void>(() => {});
  const file = useRef<HTMLInputElement>(null);
  const desktop = isTauri();
  useEffect(() => {
    let saved = false;
    function save(reportFailure: boolean) {
      clearTimeout(timer);
      if (saved) return;
      saved = true;
      try {
        localStorage.setItem(key, JSON.stringify({ format: "discordasistan-presence", version: 1, draft }));
      } catch {
        if (reportFailure) setStatus("Taslak bu cihazda kaydedilemedi.");
      }
    }
    const timer = setTimeout(() => save(true), 300);
    saveLatestDraft.current = save;
    return () => clearTimeout(timer);
  }, [draft]);
  useEffect(() => {
    const saveBeforeHide = () => saveLatestDraft.current(false);
    window.addEventListener("pagehide", saveBeforeHide);
    return () => {
      window.removeEventListener("pagehide", saveBeforeHide);
      saveBeforeHide();
    };
  }, []);
  useEffect(() => {
    if (!desktop || !visible || busy) return;
    let active = true, pending = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    async function refresh() {
      clearTimeout(timer);
      if (!active || document.hidden || pending || lock.current) return;
      const stamp = revision.current;
      pending = true;
      let keepChecking = connected;
      try {
        const state = await invoke<PresenceStatus>("presence_status");
        if (!active || stamp !== revision.current) return;
        keepChecking = state.connected;
        syncStatus(state);
        if (connected && !state.connected) setStatus("Discord bağlantısı kapandı. Yeniden yayınlamak için Discord’u aç.");
      } catch {
        // A temporary IPC failure leaves the last known state visible.
      } finally {
        pending = false;
        if (active && stamp === revision.current && !document.hidden && keepChecking) {
          timer = setTimeout(refresh, 5000);
        }
      }
    }
    void refresh();
    document.addEventListener("visibilitychange", refresh);
    return () => {
      active = false;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [desktop, visible, busy, connected]);

  function syncStatus({ connected, application_id, game: published }: PresenceStatus) {
    setConnected(connected);
    setLiveId(application_id ?? "");
    setGame(previous => {
      if (!connected) return null;
      if (published === undefined) return previous?.applicationId === application_id ? previous : null;
      if (previous && published?.startedAt === previous.startedAt && published.applicationId === previous.applicationId && published.name === previous.name) return previous;
      return published;
    });
  }
  function field<K extends keyof PresenceDraft>(
    name: K,
    value: PresenceDraft[K],
  ) {
    setDraft((old) => ({ ...old, [name]: value }));
  }
  async function action(clear = false, selection?: GameSelection) {
    if (lock.current || !desktop) return;
    const startedAt = Math.floor(Date.now() / 1000);
    let payload: ReturnType<typeof presencePayload> | undefined;
    if (!clear) {
      try {
        payload = selection ? gamePresencePayload(selection.applicationId, selection.name, startedAt) : presencePayload(draft);
      } catch (error) {
        setStatus(error instanceof Error ? error.message : String(error));
        return;
      }
    }
    lock.current = true;
    revision.current++;
    setBusy(true);
    setStatus(clear ? "Etkinlik kaldırılıyor…" : "Discord onayı bekleniyor…");
    const release = taskControls.begin({
      key: crypto.randomUUID(),
      title: "Rich Presence",
      detail: clear ? "Etkinlik kaldırılıyor" : "Discord onayı bekleniyor",
      route: { page: "Rich Presence" },
    });
    try {
      if (clear) {
        await invoke("presence_clear");
        syncStatus({ connected: false, application_id: null });
        setStatus("Etkinlik kaldırıldı, yerel bağlantı kapatıldı.");
      } else if (payload) {
        await invoke("presence_publish", selection ? { ...payload, asGame: true } : payload);
        setConnected(true);
        setLiveId(payload.applicationId);
        setGame(selection ? { ...selection, startedAt } : null);
        setStatus(selection ? "Oyun etkinliği Discord’da yayında." : "Discord etkinliği onayladı. Taslak değişikliklerini Güncelle ile yayınlayabilirsin.");
      }
    } catch (error) {
      setStatus(
        typeof error === "string"
          ? error
          : error instanceof Error
            ? error.message
            : "Discord bağlantısı tamamlanamadı.",
      );
      try {
        syncStatus(await invoke<PresenceStatus>("presence_status"));
      } catch {
        // Retain the current state until Discord can be checked again.
      }
    } finally {
      release();
      lock.current = false;
      setBusy(false);
    }
  }
  const textField = (
    name:
      | "details"
      | "state"
      | "large_image"
      | "large_text"
      | "small_image"
      | "small_text",
    label: string,
    placeholder = "",
  ) => (
    <label className="hookInput">
      {label}
      <input
        value={draft[name]}
        maxLength={128}
        disabled={busy}
        placeholder={placeholder}
        onChange={(e) => field(name, e.target.value)}
      />
    </label>
  );
  return (
    <>
      <div className="intro">
        <h1>Rich Presence</h1>
        <p>
          Discord profilinde bir etkinlik veya oyun süresi göster.
        </p>
      </div>
      <div className="hookTabs" role="group" aria-label="Rich Presence bölümleri">
        <button aria-pressed={section === "activity"} onClick={() => setSection("activity")}>Etkinlik</button>
        <button aria-pressed={section === "game"} onClick={() => setSection("game")}>Oyun</button>
      </div>
      <div hidden={section !== "activity"}>
        <div className="presenceLayout">
        <section className="presenceEditor">
          <div className="sectionTitle">
            <h2>Etkinlik ayrıntıları</h2>
            <span className={"presenceState" + (connected ? " online" : "")}>
              <i />
              {connected ? "Bağlı" : "Yayın kapalı"}
            </span>
          </div>
          <label className="hookInput">Hazır profil<select disabled={busy} value="" onChange={e=>{if(e.target.value === "") return;const selected=presets[Number(e.target.value)];if(selected)setDraft({...structuredClone(emptyPresence),...selected});}}><option value="">Bir profilden başla</option>{presets.map((p,i)=><option key={p.name} value={i} translate="no">{p.name}</option>)}</select></label>
          <div className="templateGrid"><label className="hookInput">Etkinlik adı<input value={draft.name||""} disabled={busy} maxLength={128} onChange={e=>field("name",e.target.value)}/></label><label className="hookInput">Etkinlik türü<select value={draft.activity_type??0} disabled={busy} onChange={e=>field("activity_type",Number(e.target.value))}><option value={0}>Oynuyor</option><option value={2}>Dinliyor</option><option value={3}>İzliyor</option><option value={5}>Yarışıyor</option></select></label></div>
          <label className="hookInput">
            Application ID
            <input
              value={draft.applicationId}
              inputMode="numeric"
              maxLength={20}
              disabled={busy}
              placeholder="Discord geliştirici uygulamanın kimliği"
              onChange={(e) => field("applicationId", e.target.value)}
            />
          </label>
          <p className="resourceHint">
            Etkinlik adı Application ID'ye ait uygulamadan gelir.{" "}
            <a
              href="https://discord.com/developers/applications"
              target="_blank"
              rel="noreferrer"
            >
              Developer Portal
            </a>{" "}
            üzerinden kimliği ve görsel anahtarlarını alabilirsin. Kullanıcı
            tokeni gerekmez.
          </p>
          {textField("details", "Birinci satır")}
          {textField("state", "İkinci satır")}
          <details className="presenceExtras">
            <summary>
              Görseller <span>Büyük ve küçük simge</span>
            </summary>
            <div className="presenceFields">
              {textField(
                "large_image",
                "Büyük görsel anahtarı",
                "ornek_gorsel",
              )}
              {textField("large_text", "Büyük görsel açıklaması")}
              {textField("small_image", "Küçük görsel anahtarı")}
              {textField("small_text", "Küçük görsel açıklaması")}
            </div>
          </details>
          <label className="presenceCheck">
            <input
              type="checkbox"
              checked={draft.elapsed}
              disabled={busy}
              onChange={(e) => field("elapsed", e.target.checked)}
            />{" "}
            Yayın başladığından beri geçen süreyi göster
          </label>
          <details className="presenceExtras">
            <summary>
              Bağlantı düğmeleri <span>En fazla iki HTTPS bağlantısı</span>
            </summary>
            {draft.buttons.map((button, index) => (
              <div className="presenceFields" key={index}>
                <label className="hookInput">
                  Düğme {index + 1} başlığı
                  <input
                    value={button.label}
                    maxLength={32}
                    disabled={busy}
                    onChange={(e) =>
                      field(
                        "buttons",
                        draft.buttons.map((b, i) =>
                          i === index ? { ...b, label: e.target.value } : b,
                        ),
                      )
                    }
                  />
                </label>
                <label className="hookInput">
                  HTTPS adresi
                  <input
                    value={button.url}
                    maxLength={512}
                    disabled={busy}
                    placeholder="https://"
                    onChange={(e) =>
                      field(
                        "buttons",
                        draft.buttons.map((b, i) =>
                          i === index ? { ...b, url: e.target.value } : b,
                        ),
                      )
                    }
                  />
                </label>
              </div>
            ))}
          </details>
          <div className="fieldTools">
            <button
              className="primary"
              disabled={busy || !desktop}
              onClick={() => action()}
            >
              <Play size={16} />
              {connected ? "Güncelle" : "Discord'da yayınla"}
            </button>
            <button
              className="textButton"
              disabled={busy || !connected || !desktop}
              onClick={() => action(true)}
            >
              <Square size={15} />
              Yayını kaldır
            </button>
          </div>
          {!desktop && (
            <p className="workspaceStatus">
              Yerel Discord bağlantısı için Studio EXE sürümünü aç. Burada
              şablon hazırlayıp indirebilirsin.
            </p>
          )}
          <details className="presenceAdvanced"><summary>Süre ve grup</summary><div className="templateGrid"><label className="hookInput">Başlangıç · Unix saniye<input type="number" min={0} disabled={busy} value={draft.start_timestamp??0} onChange={e=>field("start_timestamp",Number(e.target.value))}/></label><label className="hookInput">Bitiş · Unix saniye<input type="number" min={0} disabled={busy} value={draft.end_timestamp??0} onChange={e=>field("end_timestamp",Number(e.target.value))}/></label><label className="hookInput">Grup kimliği<input value={draft.party_id||""} disabled={busy} onChange={e=>field("party_id",e.target.value)}/></label><label className="hookInput">Gruptaki kişi<input type="number" min={0} disabled={busy} value={draft.party_current??0} onChange={e=>field("party_current",Number(e.target.value))}/></label><label className="hookInput">Grup kapasitesi<input type="number" min={0} max={1000} disabled={busy} value={draft.party_max??0} onChange={e=>field("party_max",Number(e.target.value))}/></label></div></details>
        </section>
        <aside className="presenceAside">
          <div className="presencePreview">
            <div className="presencePreviewLabel">
              <Radio size={15} /> {activityLabels[draft.activity_type ?? 0]}
            </div>
            <div className="presenceCard">
              <div className="presenceArtwork">
                <Image size={35} />
                {draft.small_image && <span>•</span>}
              </div>
              <div>
                <strong>{draft.name ? <UserText>{draft.name}</UserText> : "Uygulamanın adı"}</strong>
                <p>{draft.details || "Birinci satır"}</p>
                <p>{draft.state || "İkinci satır"}</p>
                {draft.elapsed && <small>00:00 geçti</small>}
              </div>
            </div>
            {draft.buttons
              .filter((b) => b.label)
              .map((b, i) => (
                <div className="presenceButtonPreview" key={i}>
                  {b.label}
                </div>
              ))}
          </div>
          <p className="resourceHint">
            Görseller Discord tarafından çözülür. Önizlemede yer tutucu
            gösterilir. Düğmeler kendi profilinde görünmeyebilir.
          </p>
          {game ? <p className="resourceHint">Yayındaki oyun: <UserText>{game.name}</UserText></p> : connected && (
            <p className="resourceHint">Yayındaki uygulama: {liveId}</p>
          )}
          <div className="presenceNote">
            <h3>Hazırla, sonra yayınla</h3>
            <p>
              Taslak bu cihazda saklanır. Uygulama açılınca otomatik yayın
              başlamaz. Studio kapanınca yerel bağlantı da kapanır.
            </p>
            <p>
              Discord masaüstü açık olmalı; etkinlik gizliliği ayarın
              görünürlüğü etkiler. Her güncelleme sayacı yeniden başlatır.
            </p>
          </div>
          <div className="fieldTools">
            <button
              className="textButton"
              disabled={busy}
              onClick={() =>
                downloadJson("etkinlik.studio.json", {
                  format: "discordasistan-presence",
                  version: 1,
                  draft,
                })
              }
            >
              <Download size={16} />
              Şablon indir
            </button>
            <button
              className="textButton"
              disabled={busy}
              onClick={() => file.current?.click()}
            >
              <Upload size={16} />
              Şablon aç
            </button>
          </div>
          <input
            hidden
            type="file"
            ref={file}
            accept=".json"
            onChange={async (e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (!f) return;
              try {
                if (f.size > 8192) throw Error("Dosya 8 KB sınırını aşıyor.");
                setDraft(parsePresence(await f.text()));
                setStatus("Şablon yüklendi. Yayınlamak için düğmeye bas.");
              } catch (error) {
                setStatus((error as Error).message);
              }
            }}
          />
        </aside>
        </div>
        <CustomStatus key={session?.actor || "local"} session={session} blocked={blocked || busy} onBusy={onBusy} onJob={onJob} />
      </div>
      <div hidden={section !== "game"}>
        <GamePresence selection={selection} setSelection={setSelection} game={game} visible={visible && section === "game"} busy={busy} desktop={desktop} connected={connected} onStart={game => void action(false, game)} onStop={() => void action(true)} />
      </div>
      {status && <p className="workspaceStatus" role="status">{status}</p>}
    </>
  );
}
