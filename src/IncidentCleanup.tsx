import { useEffect, useId, useRef, useState } from "react";
import { Search, Square, Trash2 } from "lucide-react";
import type { DiscordClient, Message } from "./discord";
import { imageAttachments, imagePreviewUrl, incidentRange, scanIncident, type IncidentMatch, type IncidentSearchStage } from "./incident-cleanup";
import { loadIncidentSample, matchIncidentSample, sameIncidentAttachments, type SampleMatch } from "./incident-sample";
import { readMessage } from "./message-reader";
import { summary, type CleanJob } from "./MessageCleaner";
import { purgeMany, type PurgeResult } from "./purge";
import { taskControls, type TaskRoute } from "./task-control";
import { UserText } from "./UserText";
import { toolDescriptions } from "./tool-directory";

const title = "Anti Beast";
const route: TaskRoute = { page: "Discord", view: title };
type Scan = Omit<Awaited<ReturnType<typeof scanIncident>>, "matches"> & { matches: SampleMatch[] };
const matchLabel = { exact: "Birebir eşleşme", similar: "Benzer görseller", unverified: "Görsel karşılaştırılamadı" } as const;
const stageLabel = {
  dm: "DM taranıyor", friend: "Arkadaş DM’i açılıyor", guild: "Sunucu aranıyor", index: "Discord arama dizini bekleniyor",
  lookup: "Liste yükleniyor", compare: "Görseller karşılaştırılıyor",
} as const;

function AttachmentPreviews({ message }: { message: Message }) {
  return <div className="fieldTools">
    {imageAttachments(message).map((file, index) => {
      const url = imagePreviewUrl(file.url);
      const name = typeof file.filename === "string" ? file.filename : "Görsel eki";
      return url ? <img key={index} src={url} alt={name} width={98} height={72} className="incidentImage" loading="lazy" referrerPolicy="no-referrer" /> : <UserText key={index}>{name}</UserText>;
    })}
  </div>;
}

export function AntiBeast({ client, actor, busy, onBusy, onJob, onRemoved }: {
  client: DiscordClient;
  actor: string;
  busy: boolean;
  onBusy: (value: boolean) => void;
  onJob: (job: CleanJob) => void;
  onRemoved: (ids: string[]) => void;
}) {
  const heading = useId();
  const active = useRef<AbortController | null>(null);
  const [link, setLink] = useState("");
  const [sample, setSample] = useState<Awaited<ReturnType<typeof loadIncidentSample>> | null>(null);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [scan, setScan] = useState<Scan | null>(null);
  const [selection, setSelection] = useState(new Set<string>());
  const [limit, setLimit] = useState(50);
  const [review, setReview] = useState<IncidentMatch[] | null>(null);
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState<{ stage: IncidentSearchStage | "compare"; location: string } | null>(null);
  const [status, setStatus] = useState("");
  const range = incidentRange(from, to);
  const candidates = scan?.matches ?? [];
  const exact = candidates.filter(row => row.similarity === "exact");

  useEffect(() => () => active.current?.abort(), [client]);

  function reportSearch(stage: IncidentSearchStage, location: string) {
    setProgress({ stage, location });
  }

  function reportComparison(location: string) {
    setProgress({ stage: "compare", location });
  }

  function resetScan() {
    setScan(null);
    setSelection(new Set());
    setReview(null);
    setStatus("");
  }

  async function run(detail: string, work: (signal: AbortSignal) => Promise<void>) {
    if (busy || active.current) return;
    const control = new AbortController();
    active.current = control;
    setStatus("");
    setProgress(null);
    setRunning(true);
    onBusy(true);
    const release = taskControls.begin({ key: crypto.randomUUID(), title, detail, route, stop: () => control.abort() });
    try {
      await work(control.signal);
    } catch (error) {
      setStatus(control.signal.aborted ? "İşlem durduruldu." : error instanceof Error ? error.message : String(error));
    } finally {
      release();
      active.current = null;
      onBusy(false);
      setRunning(false);
      setProgress(null);
    }
  }

  function loadSample() {
    if (!link.trim()) return;
    void run("Örnek mesaj okunuyor", async signal => {
      resetScan();
      setSample(null);
      setFrom("");
      setTo("");
      reportSearch("lookup", "Örnek mesaj ve görseller");
      const example = await loadIncidentSample(client, actor, link, signal);
      setSample(example);
      setFrom(example.from);
      setTo(example.to);
    });
  }

  function search() {
    if (!range || !sample) return;
    const source = sample.source;
    void run("DM’ler ve sunucular aranıyor", async (signal) => {
      resetScan();
      const result = await scanIncident(client, actor, range, signal, reportSearch);
      if (!result.matches.some(row => row.message.id === source.message.id)) {
        const sentAt = Date.parse(source.message.timestamp);
        if (sentAt >= range.start && sentAt < range.end) {
          reportSearch("lookup", source.location);
          try {
            const current = await readMessage(client, source.channel, source.message.id, signal);
            if (current) result.matches.push({ ...source, message: { ...current, channel_id: source.channel } });
          } catch (error) {
            signal.throwIfAborted();
            result.issues.push(`${source.location} · ${error instanceof Error ? error.message : String(error)}`);
          }
        }
      }
      const matches = await matchIncidentSample(source, result.matches, range, signal, reportComparison, sample.fingerprint);
      setScan({ ...result, matches });
      setSelection(new Set(matches.filter(row => row.similarity === "exact").map(({ message }) => message.id)));
      setLimit(50);
    });
  }

  function remove() {
    if (!review?.length) return;
    const plan = review.map(({ message }) => message);
    if (plan.some(message => message.author.id !== actor)) return;
    const channels = [...new Set(review.map(({ channel }) => channel))];
    void run(`${plan.length} mesaj`, async (signal) => {
      const key = crypto.randomUUID();
      const at = Date.now();
      const report = (result: PurgeResult, running: boolean) => {
        onJob({ key, at, channel: title, total: plan.length, result, running, route });
        setStatus(summary(result));
      };
      report({ deleted: [], missing: [], changed: [], remaining: plan.length, error: "", stopped: false }, true);
      const result = await purgeMany(client, channels, plan, signal, progress => report(progress, true), 1000, sameIncidentAttachments);
      report(result, false);
      const removed = [...result.deleted, ...result.missing];
      const processed = new Set([...removed, ...result.changed]);
      onRemoved(removed);
      setScan(previous => previous && { ...previous, matches: previous.matches.filter(({ message }) => !processed.has(message.id)) });
      setSelection(previous => new Set([...previous].filter(id => !processed.has(id))));
      setReview(null);
    });
  }

  return <section aria-labelledby={heading}>
    <div className="intro">
      <h1 id={heading}>{title}</h1>
      <p>{toolDescriptions[title]}</p>
    </div>
    <div className="resourcePanel">
        <form className="incidentSampleForm" onSubmit={event => { event.preventDefault(); loadSample(); }}>
          <label className="hookInput">Örnek mesaj bağlantısı
            <input type="url" required value={link} disabled={busy || running || !!review} placeholder="https://discord.com/channels/…" onChange={event => {
              setLink(event.target.value);
              setSample(null);
              setFrom("");
              setTo("");
              resetScan();
            }} />
          </label>
          <button type="submit" className="textButton" disabled={busy || running || !!review || !link.trim()}>Örneği yükle</button>
        </form>
        {sample && <details className="incidentSamplePreview">
          <summary>Örnek mesaj · {new Date(sample.source.message.timestamp).toLocaleString()}</summary>
          {sample.source.message.content && <p><UserText>{sample.source.message.content}</UserText></p>}
          <AttachmentPreviews message={sample.source.message} />
        </details>}
        <fieldset disabled={busy || running || !!review} className="cleanerFilters incidentRange">
          <label className="hookInput">Başlangıç (yerel saat)
            <input type="datetime-local" required value={from} onChange={event => { setFrom(event.target.value); resetScan(); }} />
          </label>
          <label className="hookInput">Bitiş (yerel saat)
            <input type="datetime-local" required value={to} onChange={event => { setTo(event.target.value); resetScan(); }} />
          </label>
          <button className="primary" type="button" onClick={search} disabled={!sample || !range}><Search size={16} />Eşleşmeleri bul</button>
        </fieldset>
        <p className="resourceHint">Bitiş dakikası dahildir. Yalnızca hesabının gönderdiği mesajlar karşılaştırılır. Birebir eşleşmeler seçili gelir.</p>
        <p className="resourceHint">Tarama, DM listesinde görünmeyen arkadaş konuşmalarını da açar.</p>
        {from && to && !range && <p role="alert">Geçerli bir başlangıç ve bitiş zamanı seç.</p>}
        {progress && <p role="status"><span>{stageLabel[progress.stage]}</span> · <UserText>{progress.location}</UserText></p>}
        {status && <p role="status">{status}</p>}
        {scan && <>
          <p><span>{scan.searchedGuilds} sunucu arandı</span> · <span>{scan.scanned} DM tarandı</span> · {candidates.length} mesaj bulundu · {selection.size} seçili</p>
          {scan.issues.length > 0 && <details>
            <summary>Tamamlanamayan {scan.issues.length} arama</summary>
            <ul>{scan.issues.map((issue, index) => <li key={index}><UserText>{issue}</UserText></li>)}</ul>
          </details>}
          {review ? <p role="alert"><strong>{review.length} mesaj Discord’dan kalıcı olarak silinecek.</strong></p> : <>
            {candidates.length > 0 && <button type="button" className="textButton" disabled={busy || (!selection.size && !exact.length)} onClick={() => {
              setSelection(selection.size ? new Set() : new Set(exact.map(({ message }) => message.id)));
            }}>{selection.size ? "Seçimi temizle" : "Birebir eşleşmeleri seç"}</button>}
            <div className="cleanPreview incidentResults">
              {candidates.slice(0, limit).map(({ message, location, similarity }) => <article className="message" key={message.id}>
                <label className="checkLabel">
                  <input type="checkbox" checked={selection.has(message.id)} disabled={busy} onChange={event => {
                    const checked = event.target.checked;
                    setSelection(previous => {
                      const next = new Set(previous);
                      if (checked) next.add(message.id);
                      else next.delete(message.id);
                      return next;
                    });
                  }} />
                  <UserText>{location}</UserText> · {new Date(message.timestamp).toLocaleString()}
                </label>
                <small>{matchLabel[similarity]}</small>
                {message.content && <p><UserText>{message.content}</UserText></p>}
                <AttachmentPreviews message={message} />
              </article>)}
            </div>
            {candidates.length > limit && <button className="textButton" type="button" onClick={() => setLimit(limit + 50)}>Daha fazla mesaj göster</button>}
          </>}
        </>}
      {(running || review || candidates.length > 0) && <div className="fieldTools incidentActions">
        {running ? <button type="button" className="textButton" onClick={() => active.current?.abort()}><Square size={16} />Durdur</button> : review ? <>
          <button type="button" className="textButton" onClick={() => setReview(null)}>Vazgeç</button>
          <button type="button" className="primary" disabled={busy} onClick={remove}><Trash2 size={16} />Silmeyi onayla</button>
        </> : <button type="button" className="primary" disabled={busy || !selection.size} onClick={() => {
          setReview(candidates.filter(({ message }) => selection.has(message.id)));
          setStatus("");
        }}>Silmeyi incele</button>}
      </div>}
    </div>
  </section>;
}
