import {isConfirmation} from "./confirmation";
import { UserText } from "./UserText";
import { useEffect, useMemo, useRef, useState } from "react";
import { Trash2, Download, Square, X } from "lucide-react";
import { taskControls, navigateTask, type TaskRoute } from "./task-control";
import { downloadJson, type DiscordClient, type Message } from "./discord";
import {
  matches,
  filterError,
  purge,
  purgeMany,
  type Filters,
  type PurgeResult,
} from "./purge";
export type CleanJob = {
  route?: TaskRoute;
  key: string;
  at: number;
  channel: string;
  total: number;
  result: PurgeResult;
  running: boolean;
};
type Props = {
  initiallyOpen?: boolean;
  route?: TaskRoute;
  client: DiscordClient;
  channel: { id: string; name: string };
  channels?: { id: string; name: string }[];
  userId: string;
  messages: Message[];
  onBusy: (b: boolean) => void;
  onRemoved: (ids: string[]) => void;
  onJob: (j: CleanJob) => void;
};
export function MessageCleaner({
  initiallyOpen = false,
  client,
  channel,
  channels,
  userId,
  messages,
  onBusy,
  onRemoved,
  onJob,
  route = { page: "Discord", view: "Sunucular" },
}: Props) {
  const [filters, setFilters] = useState<Filters>({
    author: userId,
    keyword: "",
    from: "",
    to: "",
    kind: "all",
    includePinned: false,
  });
  const [delay, setDelay] = useState(1);
  const [plan, setPlan] = useState<Message[]>([]);
  const [confirm, setConfirm] = useState("");
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<PurgeResult | null>(null);
  const [shown, setShown] = useState(initiallyOpen);
  const modal = useRef<HTMLDialogElement>(null);
  const active = useRef<AbortController | null>(null);
  const consumed = useRef(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      active.current?.abort();
    };
  }, []);
  const candidates = useMemo(() => {
    const seen = new Set<string>();
    return messages.filter(m => {if (seen.has(m.id) || !matches(m, filters)) return false; seen.add(m.id); return true;});
  }, [messages, filters]);
  const problem = filterError(filters);
  function change(part: Partial<Filters>) {
    setFilters({ ...filters, ...part });
    setResult(null);
  }
  function review() {
    if (active.current || problem || !candidates.length) return;
    setPlan(structuredClone(candidates));
    setConfirm("");
    consumed.current = false;
    setResult(null);
    modal.current?.showModal();
  }
  async function start() {
    if (consumed.current || active.current || !isConfirmation(confirm, "SİL") || !plan.length)
      return;
    consumed.current = true;
    const control = new AbortController();
    active.current = control;
    setRunning(true);
    onBusy(true);
    const key = crypto.randomUUID();
    const at = Date.now();
    const release = taskControls.begin({
      key: "clean:" + key,
      title: "Mesaj temizleyici",
      detail: channel.name + " · " + plan.length + " mesaj",
      route,
      stop: () => control.abort(),
      show: () => modal.current?.showModal(),
    });
    const notify = (r: PurgeResult, running: boolean) =>
      onJob({
        key,
        at,
        channel: channel.name,
        total: plan.length,
        result: r,
        running,
        route,
      });
    notify(
      {
        deleted: [],
        missing: [],
        changed: [],
        remaining: plan.length,
        error: "",
        stopped: false,
      },
      true,
    );
    try {
      const execute = channels
        ? (
            api: DiscordClient,
            _channel: string,
            ...args: Parameters<typeof purge> extends [
              unknown,
              unknown,
              ...infer R,
            ]
              ? R
              : never
          ) =>
            purgeMany(
              api,
              channels.map((c) => c.id),
              ...args,
            )
        : purge;
      const final = await execute(
        client,
        channel.id,
        plan,
        control.signal,
        (r) => {
          if (mounted.current) {
            setResult(r);
            notify(r, true);
          }
        },
        delay * 1000,
      );
      if (mounted.current) {
        setResult(final);
        onRemoved([...final.deleted, ...final.missing]);
        notify(final, false);
      }
    } finally {
      release();
      active.current = null;
      if (mounted.current) {
        setRunning(false);
        onBusy(false);
      }
    }
  }
  return (
    <section className="cleaner">
      <button
        className="textButton"
        aria-expanded={shown}
        onClick={() => setShown(!shown)}
      >
        <Trash2 size={16} />
        Mesaj temizleyici
      </button>
      {shown && (
        <>
          <p className="resourceHint">
            Kapsam bu kanalda yüklenen {messages.length} mesajdır. Başlangıçta
            yalnızca kendi mesajların seçilir.
          </p>
          <fieldset disabled={running} className="cleanerFilters">
            <label className="hookInput">
              Silme aralığı · saniye
              <input
                type="number"
                min={0.3}
                max={60}
                step={0.1}
                value={delay}
                onChange={(e) => setDelay(Number(e.target.value))}
              />
            </label>
            <label className="hookInput">
              Gönderen kimliği
              <input
                aria-label="Temizleyici gönderen kimliği"
                value={filters.author}
                onChange={(e) => change({ author: e.target.value })}
                placeholder="Boş bırakırsan tüm gönderenler"
              />
            </label>
            <label className="hookInput">
              İçerikte ara
              <input
                value={filters.keyword}
                onChange={(e) => change({ keyword: e.target.value })}
              />
            </label>
            <label className="hookInput">
              Başlangıç (UTC)
              <input
                type="date"
                value={filters.from}
                onChange={(e) => change({ from: e.target.value })}
              />
            </label>
            <label className="hookInput">
              Bitiş (UTC)
              <input
                type="date"
                value={filters.to}
                onChange={(e) => change({ to: e.target.value })}
              />
            </label>
            <label className="hookInput">
              İçerik türü
              <select
                value={filters.kind}
                onChange={(e) =>
                  change({ kind: e.target.value as Filters["kind"] })
                }
              >
                <option value="all">Tümü</option>
                <option value="text">Yalnız metin</option>
                <option value="links">Bağlantı içeren</option>
                <option value="attachments">Dosya eki içeren</option>
              </select>
            </label>
            <label className="checkLabel">
              <input
                type="checkbox"
                checked={filters.includePinned}
                onChange={(e) => change({ includePinned: e.target.checked })}
              />
              Sabitlenmiş mesajları dahil et
            </label>
          </fieldset>
          {!filters.author && (
            <p className="resourceHint">
              Diğer üyelerin mesajlarını silmek için Discord’da Mesajları Yönet
              izni gerekir.
            </p>
          )}
          <div className="fieldTools">
            <strong>{problem || candidates.length + " mesaj eşleşiyor"}</strong>
            <button
              className="primary"
              disabled={running || !!problem || !candidates.length}
              onClick={review}
            >
              Silmeyi incele
            </button>
          </div>
          {result && (
            <p role="status" className="resourceHint">
              {summary(result)}
            </p>
          )}
        </>
      )}
      <dialog
        ref={modal}
        className="deliveryDialog cleanerDialog"
        aria-labelledby={"cleanTitle-" + channel.id}
        onCancel={(e) => {
          if (active.current) e.preventDefault();
        }}
      >
        <div className="deliveryHead">
          <h2 id={"cleanTitle-" + channel.id}>Mesaj silmeyi onayla</h2>
          <button
            disabled={running}
            aria-label="Temizleme penceresini kapat"
            onClick={() => modal.current?.close()}
          >
            <X size={18} />
          </button>
        </div>
        <div className="deliveryBody">
          <p>
            <strong># <UserText>{channel.name}</UserText></strong> kanalında {plan.length} mesaj
            seçildi.
          </p>
          <p className="resourceHint">
            Silinen mesajlar Discord’dan geri alınamaz. Önce JSON yedeğini
            indirebilirsin.
          </p>
          <button
            className="textButton"
            onClick={() =>
              downloadJson("silme-oncesi_" + channel.name + ".json", plan)
            }
          >
            <Download size={16} />
            Seçimin yedeğini indir
          </button>
          <div className="cleanPreview">
            {plan.slice(0, 50).map((m) => (
              <article className="message" key={m.id}>
                <strong><UserText>{m.author.global_name || m.author.username}</UserText></strong>
                <time>{m.timestamp.slice(0, 10)}</time>
                <p><UserText fallback={"Metin içermeyen mesaj"}>{m.content}</UserText></p>
              </article>
            ))}
          </div>
          {plan.length > 50 && (
            <p className="resourceHint">
              İlk 50 mesaj gösteriliyor. Yedek tüm seçimi içerir.
            </p>
          )}
          {!result && !running && (
            <label className="hookInput">
              Onaylamak için SİL yaz
              <input
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
                autoComplete="off"
              />
            </label>
          )}
          <p className="resourceHint" role="status">
            {running
              ? "Silme sürüyor. " + (result ? summary(result) : "")
              : result
                ? summary(result)
                : ""}
          </p>
        </div>
        <div className="deliveryFoot">
          {running && (
            <button
              className="textButton"
              onClick={() => {
                modal.current?.close();
                navigateTask({ page: "İşlem merkezi" });
              }}
            >
              İşlem merkezinde izle
            </button>
          )}
          {running ? (
            <button className="primary" onClick={() => active.current?.abort()}>
              <Square size={16} />
              Durdur
            </button>
          ) : (
            <>
              <button
                className="textButton"
                onClick={() => modal.current?.close()}
              >
                {result ? "Kapat" : "Vazgeç"}
              </button>
              {!result && (
                <button
                  className="primary"
                  disabled={!isConfirmation(confirm, "SİL")}
                  onClick={start}
                >
                  <Trash2 size={16} />
                  Mesajları sil
                </button>
              )}
            </>
          )}
        </div>
      </dialog>
    </section>
  );
}
export function summary(r: PurgeResult) {
  return (
    r.deleted.length +
    " silindi, " +
    r.missing.length +
    " zaten yok, " +
    r.changed.length +
    " değiştiği için atlandı, " +
    r.remaining +
    " işlenmedi." +
    (r.stopped ? " Durduruldu." : "") +
    (r.error ? " " + r.error : "")
  );
}
