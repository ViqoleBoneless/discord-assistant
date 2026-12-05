import { useEffect, useRef, useState } from "react";
import { forEachConcurrent } from "./concurrent";
import { Download, Smile, Square, CheckSquare } from "lucide-react";
import { appFetch } from "./network";
import { EmojiTransfer } from "./EmojiTransfer";
import { taskControls } from "./task-control";
import type { DiscordClient, Guild } from "./discord";
import type { Operation } from "./OperationDialog";
import {
  buildEmojiArchive,
  downloadZip,
  loadEmojiMedia,
  type ArchiveEmoji,
} from "./emoji-archive";
export function EmojiArchive({
  emojis,
  guild,
  busy,
  onBusy,
  client,
  actor,
  guilds,
  onOperation,
}: {
  emojis: ArchiveEmoji[];
  guild: { id: string; name: string };
  busy: boolean;
  onBusy: (value: boolean) => void;
  client: DiscordClient;
  actor: string;
  guilds: Guild[];
  onOperation: (o: Operation) => void;
}) {
  const [selected, setSelected] = useState(
    () => new Set(emojis.map((e) => e.id)),
  );
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("");
  const [working, setWorking] = useState(false);
  const [previews, setPreviews] = useState<Record<string, string>>({});
  const [result, setResult] = useState<Awaited<
    ReturnType<typeof buildEmojiArchive>
  > | null>(null);
  useEffect(() => { setResult(null); }, [selected]);
  const controller = useRef<AbortController | null>(null);
  const [page, setPage] = useState(0);
  const [previewEnabled, setPreviewEnabled] = useState(true);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewStatus, setPreviewStatus] = useState("");
  const [previewErrors, setPreviewErrors] = useState<Record<string, string>>({});
  const [retry, setRetry] = useState(0);
  const previewController = useRef<AbortController | null>(null);
  useEffect(() => () => controller.current?.abort(), []);
  const filtered = emojis.filter((e) =>
    e.name.toLocaleLowerCase("tr").includes(query.toLocaleLowerCase("tr")),
  );
  const pages = Math.max(1, Math.ceil(filtered.length / 24));
  const currentPage = Math.min(page, pages - 1);
  const visible = filtered.slice(currentPage * 24, (currentPage + 1) * 24);
  // Each page owns its media URLs and cancellation. Preview reads never lock navigation.
  useEffect(() => {
    const abort = new AbortController();
    previewController.current = abort;
    const urls: string[] = [];
    setPreviews({});
    setPreviewErrors({});
    setPreviewStatus("");
    setPreviewLoading(previewEnabled && visible.length > 0);
    if (previewEnabled && visible.length) void (async () => {
      let done = 0, failed = 0;
      await forEachConcurrent(visible, 4, abort.signal, async emoji => {
        if (abort.signal.aborted) return;
        try {
          const bytes = await loadEmojiMedia(emoji, abort.signal, appFetch);
          abort.signal.throwIfAborted();
          const url = URL.createObjectURL(new Blob([new Uint8Array(bytes)], {
            type: emoji.animated ? "image/gif" : "image/png",
          }));
          urls.push(url);
          setPreviews(old => ({ ...old, [emoji.id]: url }));
        } catch (error) {
          if (abort.signal.aborted) return;
          failed++;
          setPreviewErrors(old => ({ ...old, [emoji.id]: error instanceof Error ? error.message : "Önizleme yüklenemedi." }));
        }
        done++;
        if (!abort.signal.aborted) setPreviewStatus(done + " / " + visible.length + " önizleme işlendi." + (failed ? " " + failed + " yüklenemedi; yeniden deneyebilirsin." : ""));
      });
      if (!abort.signal.aborted) setPreviewLoading(false);
    })();
    return () => {
      abort.abort();
      urls.forEach(url => URL.revokeObjectURL(url));
      if (previewController.current === abort) previewController.current = null;
    };
  }, [emojis, query, currentPage, previewEnabled, retry, client]);
  async function prepare() {
    if (busy || controller.current) return;
    const abort = new AbortController();
    controller.current = abort;
    setWorking(true);
    onBusy(true);
    setResult(null);
    setStatus("Medya indiriliyor…");
    const release = taskControls.begin({
      key: crypto.randomUUID(),
      title: "Emoji arşivi",
      detail: guild.name,
      route: { page: "Discord", view: "Emojiler" },
      stop: () => abort.abort(),
    });
    try {
      const archive = await buildEmojiArchive(
        emojis.filter((e) => selected.has(e.id)),
        guild,
        abort.signal,
        appFetch,
        (done, total) => setStatus(done + " / " + total + " emoji işlendi."),
      );
      setResult(archive);
      if (archive.saved > 0 && !abort.signal.aborted) {
        setStatus("ZIP kaydediliyor…");
        await downloadZip(archive.bytes, "emojis_" + guild.id + (archive.manifest.complete ? "" : "_eksik") + ".zip");
      }
      setStatus(
        archive.saved +
          " / " +
          archive.manifest.requested +
          " emoji arşivlendi. " +
          (archive.manifest.complete
            ? "Arşiv tamamlandı."
            : "Eksik arşiv: ayrıntılar manifest.json dosyasında."),
      );
    } catch (e) {
      setStatus(e instanceof Error ? e.message : String(e));
    } finally {
      release();
      controller.current = null;
      setWorking(false);
      onBusy(false);
    }
  }
  return (
    <div className="emojiArchive">
      <EmojiTransfer
        client={client}
        actor={actor}
        source={guild.id}
        guilds={guilds}
        items={emojis.filter((e) => selected.has(e.id))}
        busy={busy}
        onOperation={onOperation}
      />
      <div className="sectionTitle">
        <div>
          <h3>Emoji arşivi</h3>
          <p className="resourceHint">
            PNG ve animasyonlu GIF dosyaları, kimlikleri ve indirme raporuyla
            tek ZIP içinde.
          </p>
        </div>
        <Smile size={24} />
      </div>
      <div className="fieldTools">
        <button
          className="textButton"
          disabled={busy}
          onClick={() => setSelected(new Set(visible.map((e) => e.id)))}
        >
          Görünenleri seç
        </button>
        <button
          className="textButton"
          disabled={busy}
          onClick={() => setSelected(new Set())}
        >
          Seçimi temizle
        </button>
        <span className="resourceHint">
          {selected.size} seçili / {emojis.length} emoji
        </span>
        <button
          className="textButton"
          disabled={busy || previewLoading || !visible.length}
          onClick={() => { setPreviewLoading(true); setPreviewEnabled(true); setRetry(n => n + 1); }}
        >
          {previewEnabled ? "Önizlemeleri yeniden yükle" : "Önizlemeleri yükle"}
        </button>
      </div>
      <label className="hookInput">
        Emoji ara
        <input
          value={query}
          disabled={busy}
          onChange={(e) => { setQuery(e.target.value); setPage(0); }}
          placeholder="Ada göre ara…"
        />
      </label>
      <div className="fieldTools" aria-label="Emoji sayfaları">
        <button className="textButton" disabled={busy || currentPage === 0} onClick={() => setPage(currentPage - 1)}>Önceki emojiler</button>
        <span className="resourceHint">Sayfa {currentPage + 1} / {pages} · {filtered.length} emoji</span>
        <button className="textButton" disabled={busy || currentPage + 1 >= pages} onClick={() => setPage(currentPage + 1)}>Sonraki emojiler</button>
        {previewLoading && <button className="textButton" onClick={() => { previewController.current?.abort(); setPreviewLoading(false); setPreviewStatus("Önizleme yüklemesi durduruldu."); }}>Önizlemeyi durdur</button>}
      </div>
      <p className="resourceHint" role="status">{previewStatus}</p>
      <div className="emojiGrid" aria-busy={previewLoading}>
        {visible.map((emoji) => (
          <button
            className="emojiTile"
            key={emoji.id}
            disabled={busy}
            aria-pressed={selected.has(emoji.id)}
            onClick={() =>
              setSelected((old) => {
                const next = new Set(old);
                next.has(emoji.id) ? next.delete(emoji.id) : next.add(emoji.id);
                return next;
              })
            }
          >
            {selected.has(emoji.id) ? (
              <CheckSquare size={18} />
            ) : (
              <Square size={18} />
            )}
            <span className="emojiMedia" title={previewErrors[emoji.id]}>
              {previews[emoji.id] ? (
                <img src={previews[emoji.id]} alt="" />
              ) : (
                <Smile size={24} />
              )}
            </span>
            <span>
              <strong>:{emoji.name}:</strong>
              {previewErrors[emoji.id] && <small>Önizleme yüklenemedi</small>}
              <small>
                {emoji.animated ? "Animasyonlu GIF" : "PNG"} · {emoji.id}
              </small>
            </span>
          </button>
        ))}
      </div>
      {!visible.length && <p className="resourceHint">Eşleşen emoji yok.</p>}
      <div className="fieldTools">
        <button
          className="primary"
          disabled={busy || (!result && !selected.size)}
          onClick={() => result ? void downloadZip(result.bytes, "emojis_" + guild.id + (result.manifest.complete ? "" : "_eksik") + ".zip") : void prepare()}
        >
          <Download size={16} />
          {working ? "Arşiv hazırlanıyor…" : result ? (result.manifest.complete ? "ZIP indir" : "Eksik ZIP indir") : "Seçilenleri arşivle"}
        </button>
        {working && (
          <button
            className="textButton"
            onClick={() => controller.current?.abort()}
          >
            Durdur
          </button>
        )}
        {result && <button className="textButton" disabled={busy || !selected.size} onClick={() => void prepare()}>Arşivi yeniden hazırla</button>}
      </div>
      <p className="workspaceStatus" role="status">
        {status}
      </p>
      <p className="resourceHint">
        Önizlemeler 24 emoji içeren sayfalarda gösterilir. Sonraki sayfayla tüm emojilere ulaşabilirsin. ZIP için en fazla 500 emoji,
        dosya başına 2 MB, arşiv toplamı 32 MB. Durdurunca tamamlanan dosyaları
        indirebilirsin.
      </p>
    </div>
  );
}
