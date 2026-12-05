import { UserText } from "./UserText";
import { useRef, useState, useEffect } from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { BarChart3, Download, Square } from "lucide-react";
import { backupStore } from "./backup-store";
import { type BackupJob } from "./backups";
import { downloadJson, type Message } from "./discord";
import { taskControls } from "./task-control";
type Row = {
  author: string;
  name: string;
  content: string;
  date: string;
  attachments: number;
  embeds: number;
};
type Report = {
  messages: number;
  characters: number;
  words: number;
  attachments: number;
  embeds: number;
  links: number;
  invalid_dates: number;
  first: string | null;
  last: string | null;
  authors: Record<
    string,
    { name: string; messages: number; characters: number }
  >;
  days: Record<string, number>;
  hours: number[];
  terms: Record<string, number>;
  limited_terms: boolean;
};
export function ArchiveAnalytics({
  source,
  sources,
  messages,
  name = "Sohbet",
  busy = false,
  onBusy = () => {},
}: {
  source?: BackupJob;
  sources?: BackupJob[];
  messages?: Message[];
  name?: string;
  busy?: boolean;
  onBusy?: (value: boolean) => void;
}) {
  const [report, setReport] = useState<Report | null>(null),
    [status, setStatus] = useState(""),
    [working, setWorking] = useState(false);
  const stop = useRef<AbortController | null>(null);
  useEffect(() => () => stop.current?.abort(), []);
  async function analyze() {
    if (busy || stop.current) return;
    const controller = new AbortController();
    stop.current = controller;
    setWorking(true);
    onBusy(true);
    setReport(null);
    const id = crypto.randomUUID(),
      release = taskControls.begin({
        key: id,
        title: "Sohbet analizi",
        detail: source?.guild.name || name,
        route: { page: source ? "Yedek kasası" : "Arşivler" },
        stop: () => controller.abort(),
      });
    let index = 0;
    const feed = async (page: Message[]) => {
      for (let start = 0; start < page.length; start += 1000) {
        controller.signal.throwIfAborted();
        const rows: Row[] = page.slice(start, start + 1000).map((m) => ({
          author: m.author.id,
          name: m.author.global_name || m.author.username,
          content: m.content || "",
          date: m.timestamp || "",
          attachments: Array.isArray(m.attachments) ? m.attachments.length : 0,
          embeds: Array.isArray(m.embeds) ? m.embeds.length : 0,
        }));
        const count = await invoke<number>("analytics_feed", {
          id,
          index: index++,
          rows,
        });
        setStatus(count.toLocaleString("tr") + " mesaj incelendi…");
      }
    };
    try {
      await invoke("analytics_start", { id });
      if (source) {
        const snapshots: BackupJob[] = [];
        for (const current of sources?.length ? sources : [source]) {
          controller.signal.throwIfAborted();
          if (!navigator.locks) throw Error("Analiz için yedek kilidi gerekli.");
          await navigator.locks.request(
            "discordasistan-backup-" + current.id,
            { ifAvailable: true },
            async (lock) => {
              if (!lock)
                throw Error("Bu yedekte işlem sürüyor; bitmesini bekle.");
              const snapshot = await backupStore.get(current.id);
              snapshots.push(snapshot);
              let readCount = 0;
              for await (const page of backupStore.iteratePages(current.id)) {
                await feed(page.messages);
                readCount += page.messages.length;
              }
              if (
                readCount !==
                snapshot.channels.reduce((n, c) => n + c.messages, 0)
              )
                throw Error(
                  "Yedek sayfaları eksik; analiz tam rapor olarak sunulmadı.",
                );
              const fresh = await backupStore.get(current.id);
              if (
                fresh.revision !== snapshot.revision ||
                fresh.textBytes !== snapshot.textBytes
              )
                throw Error("Yedek analiz sırasında değişti; yeniden incele.");
            },
          );
        }
        for (const snapshot of snapshots) {
          const fresh = await backupStore.get(snapshot.id);
          if (fresh.revision !== snapshot.revision) throw Error("Yedek analiz sırasında değişti; yeniden incele.");
        }
      } else await feed(messages || []);
      controller.signal.throwIfAborted();
      const r = await invoke<Report>("analytics_finish", { id });
      setReport(r);
      setStatus(
        "Yerel analiz tamamlandı." +
          (source?.volume && (sources?.length || 1) < source.volume.total ? " Eksik ciltler kapsam dışındadır." : "") +
          (source && source.phase !== "done"
            ? " Kaynak yedek kısmi; yalnız kaydedilen mesajlar incelendi."
            : ""),
      );
    } catch (e) {
      setStatus(controller.signal.aborted ? "Analiz durduruldu." : String(e));
    } finally {
      await invoke("analytics_cancel", { id }).catch(() => {});
      release();
      stop.current = null;
      setWorking(false);
      onBusy(false);
    }
  }
  const authors = report
    ? Object.entries(report.authors)
        .sort(([, a], [, b]) => b.messages - a.messages)
        .slice(0, 10)
    : [];
  const terms = report
    ? Object.entries(report.terms)
        .sort(([, a], [, b]) => b - a)
        .slice(0, 20)
    : [];
  return (
    <details className="archiveAnalytics">
      <summary>
        <BarChart3 size={17} />
        Sohbet analizi
      </summary>
      <p className="resourceHint">
        Mesaj sıklığı, katılımcılar, kelimeler ve ek dosyalar. Analiz Rust ile
        bu cihazda yapılır.
      </p>
      <div className="fieldTools">
        <button
          className="textButton"
          disabled={busy || working || !isTauri()}
          onClick={() => void analyze()}
        >
          Analizi oluştur
        </button>
        {working && (
          <button className="textButton" onClick={() => stop.current?.abort()}>
            <Square size={14} />
            Durdur
          </button>
        )}
        {report && (
          <button
            className="textButton"
            onClick={() =>
              downloadJson("sohbet-analizi.json", {
                source: source?.id || name,
                sourcePartial: source ? (sources?.length ? sources : [source]).some(s=>s.phase!=="done" || !!s.volume && (sources?.length || 1)<s.volume.total) : true,
                sources: sources?.map(s=>s.id),
                ...report,
              })
            }
          >
            <Download size={14} />
            Raporu indir
          </button>
        )}
      </div>
      <p role="status" className="workspaceStatus">
        {status}
      </p>
      {report && (
        <>
          <div className="managerMetrics">
            <span>
              <b>{report.messages.toLocaleString("tr")}</b> mesaj
            </span>
            <span>
              <b>{Object.keys(report.authors).length}</b> katılımcı
            </span>
            <span>
              <b>{report.words.toLocaleString("tr")}</b> kelime
            </span>
            <span>
              <b>{report.attachments}</b> ek
            </span>
            <span>
              <b>{report.links}</b> bağlantı
            </span>
          </div>
          <p className="resourceHint">
            {report.first?.slice(0, 10) || "—"} —{" "}
            {report.last?.slice(0, 10) || "—"} ·{" "}
            {Object.keys(report.days).length} aktif gün · {report.invalid_dates}{" "}
            okunamayan tarih
          </p>
          <h4>Saatlere göre etkinlik · UTC</h4>
          <div className="analyticsBars">
            {report.hours.map((n, h) => (
              <div key={h} title={`${h}:00 · ${n} mesaj`}>
                <i
                  style={{
                    height:
                      Math.max(2, (n / Math.max(1, ...report.hours)) * 90) +
                      "px",
                  }}
                />
                <small>{h}</small>
              </div>
            ))}
          </div>
          <div className="templateGrid">
            <div>
              <h4>En çok yazanlar</h4>
              {authors.map(([id, a]) => (
                <div className="resourceRow" key={id}>
                  <strong><UserText>{a.name}</UserText></strong>
                  <span>{a.messages} mesaj</span>
                </div>
              ))}
            </div>
            <div>
              <h4>Sık kullanılan kelimeler</h4>
              <div className="analyticsTerms">
                {terms.map(([term, n]) => (
                  <span key={term}>
                    {term} <b>{n}</b>
                  </span>
                ))}
              </div>
              {report.limited_terms && (
                <p className="resourceHint">
                  Kelime sözlüğü 50.000 farklı kelime ile sınırlandı.
                </p>
              )}
            </div>
          </div>
        </>
      )}
    </details>
  );
}
