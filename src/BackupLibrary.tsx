import {getLocale} from "./i18n/language";
import { UserText } from "./UserText";
import {invoke} from "@tauri-apps/api/core";
import {taskControls} from "./task-control";
import { saveBlob } from "./file-save";
import {ArchiveTools} from "./ArchiveTools";
import {exportLibrary} from "./library-export";
import {ArchiveAnalytics} from "./ArchiveAnalytics";
import {PanelState} from "./PanelState";
import { useEffect, useState, useDeferredValue, useRef } from "react";
import { relatedBackups, searchBackup, type BackupSearch } from "./backup-reader";
import { pageAssets } from "./backups";
import { importBackupZip } from "./backup-import";
import { BackupVolumes } from "./BackupVolumes";
import {
  Archive,
  ArrowLeft,
  Download,
  RefreshCw,
  Search,
  FileArchive,
  ChevronLeft,
  ChevronRight,
} from "lucide-react";
import { backupStore } from "./backup-store";
import { exportBackup } from "./backup-export";
import { downloadZip } from "./emoji-archive";
import { downloadJson } from "./discord";
import type { BackupJob, BackupPage, BackupAsset } from "./backups";
export function BackupLibrary({ embedded = false, initialBackup }: { embedded?: boolean; initialBackup?: string }) {
  const input = useRef<HTMLInputElement>(null);
  const [jobs, setJobs] = useState<BackupJob[]>([]);
  const [listState, setListState] = useState<"loading" | "ready" | "error">("loading");
  const [openState, setOpenState] = useState<{ id: string; state: "loading" | "error" } | null>(null);
  const [job, setJob] = useState<BackupJob | null>(null);
  const [volumeSource, setVolumeSource] = useState<BackupJob | null>(null);
  const [sources, setSources] = useState<BackupJob[]>([]);
  const [result, setResult] = useState<BackupSearch>({hits: [], total: 0, scanned: 0, authors: []});
  const [searching, setSearching] = useState(false);
  const [searchFailed, setSearchFailed] = useState(false);
  const [searchAttempt, setSearchAttempt] = useState(0);
  const [pages, setPages] = useState<BackupPage[]>([]);
  const [assets, setAssets] = useState<BackupAsset[]>([]);
  const [channel, setChannel] = useState("");
  const [query, setQuery] = useState("");
  const [author, setAuthor] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [offset, setOffset] = useState(0);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const deferred = useDeferredValue(query.toLocaleLowerCase("tr"));
  async function refresh() {
    setListState("loading");
    try {
      setJobs(await backupStore.listAll());
      setListState("ready");
    } catch {
      setListState("error");
    }
  }
  useEffect(() => {
    void refresh();
  }, []);
  useEffect(() => {
    if (initialBackup) void open(initialBackup);
  }, [initialBackup]);
  async function open(id: string) {
    if (busy) return;
    setVolumeSource(null);
    setBusy(true);
    setStatus("");
    setOpenState({ id, state: "loading" });
    try {
      const snapshot = await backupStore.get(id);
      const all = await backupStore.listAll();
      const grouped = relatedBackups(snapshot, all);
      setSources(grouped);
      setJob(snapshot);
      setPages([]);
      setAssets([]);
      setChannel("");
      setQuery("");
      setAuthor("");
      setFrom("");
      setTo("");
      setOffset(0);
      setOpenState(null);
    } catch {
      setOpenState({ id, state: "error" });
    } finally {
      setBusy(false);
    }
  }
  async function exportZip(selected: BackupJob) {
    if (busy) return;
    setBusy(true);
    try{const all=await backupStore.listAll();if(await exportLibrary(relatedBackups(selected,all),"backup_"+selected.guild.id+".zip",undefined,setStatus))return;}catch(e){setStatus(String(e));return;}finally{setBusy(false);}
    if (
      selected.textBytes > 64 * 1024 * 1024 ||
      selected.assetBytes > 64 * 1024 * 1024
    ) {
      setVolumeSource(selected);
      return;
    }
    setBusy(true);
    setStatus("ZIP hazırlanıyor…");
    try {
      if (!navigator.locks)
        throw Error("Bu ortam Web Locks desteği gerektiriyor.");
      await navigator.locks.request(
        "discordasistan-backup-" + selected.id,
        { ifAvailable: true },
        async (lock) => {
          if (!lock)
            throw Error(
              "Yedek şu anda işleniyor. Durdurduktan sonra dışa aktar.",
            );
          const result = await exportBackup(
            await backupStore.get(selected.id),
            await backupStore.pages(selected.id),
            await backupStore.assets(selected.id),
          );
          const saved = await downloadZip(
            result.bytes,
            "backup_" +
              selected.guild.id +
              "_" +
              selected.id.slice(0, 8) +
              (result.complete ? "" : "_eksik") +
              ".zip",
          );
          if (!saved) { setStatus("Kayıt tamamlanmadı."); return; }
          setStatus(
            result.complete
              ? "ZIP hazır."
              : "Eksik ZIP hazır; ayrıntılar manifest.json içinde.",
          );
        },
      );
    } catch (e) {
      setStatus((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    if (!job) return;
    const stop = new AbortController();
    setSearching(true);
    setSearchFailed(false);
    setResult({hits: [], total: 0, scanned: 0, authors: []});
    const timer = setTimeout(async () => {
      try {
        const store = sources.length ? backupStore : {
          get: async () => job,
          async *iteratePages() { yield* pages; },
        };
        const found = await searchBackup(sources.length ? sources : [job], store,
          {channel, query: deferred, author, from, to}, offset, 50, stop.signal,
          n => { if (!stop.signal.aborted) setStatus(n.toLocaleString("tr") + " mesaj incelendi…"); });
        const files = sources.length ? (await Promise.all(found.hits.map(hit => {
          const source = sources.find(s => s.id === hit.job)!;
          return backupStore.pageAssets(hit.job, pageAssets(source, hit.channel, [hit.message]).map(a => a.key));
        }))).flat() : assets;
        if (stop.signal.aborted) return;
        setResult(found);
        if (sources.length) setAssets(files);
        setStatus("");
      } catch {
        if (!stop.signal.aborted) {
          setSearchFailed(true);
          setStatus("");
        }
      } finally {
        if (!stop.signal.aborted) setSearching(false);
      }
    }, 180);
    return () => { clearTimeout(timer); stop.abort(); };
  }, [job, sources, pages, channel, deferred, author, from, to, offset, searchAttempt]);
  const channels = [...new Map((sources.length ? sources : job ? [job] : []).flatMap(s => s.channels).map(c => [c.id, c])).values()];
  const authors = result.authors;
  async function exportFiltered() {
    if (!job || searching || busy) return;
    setBusy(true);
    try {
      const store = sources.length ? backupStore : { get: async () => job, async *iteratePages() { yield* pages; } };
      const found = await searchBackup(sources.length ? sources : [job], store, {channel, query: deferred, author, from, to}, 0, 10000);
      if (found.total > 10000) throw Error("Filtreli JSON en fazla 10.000 mesaj içerir. Tarih veya kanal filtresiyle kapsamı daralt.");
      await downloadJson("backup_" + (channel || "tum-kanallar") + "_filtreli.json", found.hits.map(h => ({...h.message, channel_id: h.channel})));
    } catch (error) { setStatus((error as Error).message); }
    finally { setBusy(false); }
  }
  async function attachmentDownload(asset: BackupAsset) {
    if(busy)return;setBusy(true);const release=taskControls.begin({key:crypto.randomUUID(),title:"Arşiv ekini kaydet",detail:asset.name,route:{page:"Yedek kasası"}});
    try{if(asset.diskHash)await invoke("archive_zip",{action:"save-media",payload:{hash:asset.diskHash,name:asset.name.replace(/[\\/:*?"<>|]/g,"_")}});else if(asset.data)await saveBlob(asset.name,asset.data);}catch(e){setStatus(String(e));}finally{release();setBusy(false);}
  }
  return (
    <>
      <div className="intro">
        {embedded?<h2>Sohbet yedekleri</h2>:<h1>Sohbet yedekleri</h1>}
        <p>
          Kayıtlı kanal yedeklerini çevrimdışı oku, mesajları bul ve ek
          dosyaları indir.
        </p>
      </div>
      {volumeSource && (
        <BackupVolumes
          key={volumeSource.id}
          source={volumeSource}
          busy={busy}
          onBusy={setBusy}
          onClose={() => {
            setVolumeSource(null);
            setJob(null);
            setPages([]);
            setAssets([]);
          }}
          onOpen={(snapshot) => {
            setSources([]);
            setJob(snapshot.job);
            setPages(snapshot.pages);
            setAssets(snapshot.assets);
            setChannel(snapshot.job.channels[0]?.id || "");
            setQuery("");
            setAuthor("");
            setFrom("");
            setTo("");
            setOffset(0);
          }}
        />
      )}
      {!job ? (
        <>
          <input
            hidden
            ref={input}
            type="file"
            accept=".zip"
            multiple
            onChange={async (e) => {
              const files = Array.from(e.target.files || []);
              e.target.value = "";
              if (!files.length || busy) return;
              setBusy(true);
              setStatus("ZIP doğrulanıyor…");
              try {
                for (const file of files) {
                setStatus(file.name + " doğrulanıyor…");
                if (file.size > 256 * 1024 * 1024)
                  throw Error("ZIP en fazla 256 MB olabilir.");
                const archive = importBackupZip(
                  new Uint8Array(await file.arrayBuffer()),
                );
                await backupStore.importArchive(
                  archive.job,
                  archive.pages,
                  archive.assets,
                );
                }
                await refresh();
                setStatus(
                  "Yedekler ekleriyle içe aktarıldı. Aynı yedeğin ciltleri birlikte aranabilir.",
                );
              } catch (error) {
                await refresh();
                setStatus((error as Error).message);
              } finally {
                setBusy(false);
              }
            }}
          />
          <div className="sectionTitle">
            <h2>Bu cihazdaki yedekler</h2>
            <button
              className="primary"
              disabled={busy}
              onClick={() => input.current?.click()}
            >
              ZIP içe aktar
            </button>
            <button
              className="textButton"
              disabled={busy}
              onClick={() => void refresh()}
            >
              <RefreshCw size={16} />
              Yenile
            </button>
          </div>
          <ArchiveTools jobs={jobs} busy={busy} onRefresh={()=>void refresh()}/>
          {jobs.map((saved) => (
            <article className="backupVaultRow" key={saved.id}>
              <FileArchive size={24} />
              <div>
                <strong><UserText>{saved.guild.name}</UserText></strong>
                <small>
                  {saved.channels
                    .reduce((n, c) => n + c.messages, 0)
                    .toLocaleString("tr")}{" "}
                  mesaj · {saved.channels.length} kanal ·{" "}
                  {new Date(saved.created).toLocaleString(getLocale())} · Hesap{" "}
                  {saved.actor}
                </small>
              </div>
              <button
                className="textButton"
                disabled={busy}
                onClick={() => void open(saved.id)}
              >
                Yedeği aç
              </button>
              <button
                className="textButton"
                disabled={busy}
                onClick={() => exportZip(saved)}
              >
                <Download size={15} />
                ZIP
              </button>
            </article>
          ))}
          {openState && <PanelState kind={openState.state}
            title={openState.state === "loading" ? "Arşiv açılıyor…" : "Önizleme açılamadı."}
            action={openState.state === "error" && <button className="textButton" disabled={busy} onClick={() => void open(openState.id)}>Tekrar aç</button>} />}
          {listState === "error" && <PanelState kind="error" title="Yedek listesi okunamadı."
            action={<button className="textButton" disabled={busy} onClick={() => void refresh()}>Tekrar dene</button>} />}
          {!jobs.length && listState === "loading" && <PanelState kind="loading" title="Yedekler okunuyor…" />}
          {!jobs.length && listState === "ready" && <PanelState title="İlk yedeğin burada görünecek"
            text="Bir ZIP yedeği içe aktar veya Konuşmalar bölümünden sunucu ya da kanal geçmişini kaydet." />}
        </>
      ) : (
        <>
          <div className="sectionTitle">
            <button
              className="textButton"
              disabled={busy}
              onClick={() => {
                setJob(null);
                setVolumeSource(null);
                setPages([]);
                setAssets([]);
                refresh().catch((e) => setStatus(e.message));
              }}
            >
              <ArrowLeft size={16} />
              Tüm yedekler
            </button>
            <button
              className="textButton"
              disabled={busy || !!volumeSource}
              onClick={() => exportZip(job)}
            >
              <Download size={16} />
              ZIP indir
            </button>
          </div>
          <h2><UserText>{job.guild.name}</UserText></h2>
          <ArchiveTools jobs={sources.length?sources:[job]} busy={busy} onRefresh={()=>void refresh()}/>
          {!volumeSource&&<ArchiveAnalytics key={sources.map(s=>s.id).join(":") || job.id} source={job} sources={sources} busy={busy} onBusy={setBusy}/>}
          <p className="resourceHint">
            {job.volume && (
              <>
                {sources.length || 1} / {job.volume.total} cilt bu cihazda birlikte aranıyor.
                {sources.length < job.volume.total && " Eksik ciltlerin ZIP dosyalarını içe aktararak arama kapsamını tamamla."}{" "}
              </>
            )}
            {job.imported
              ? "İçe aktarılan çevrimdışı kopya. Tarama başlatmaz; eksik içerik ve dosya sonuçlarını ZIP raporunda inceleyebilirsin."
              : job.phase === "done"
                ? "Tarama sona erdi. Eksik içerik ve ek dosya sonuçları ZIP raporundadır."
                : "Bu yedek henüz bitmedi. Konuşmalar bölümünden aynı hesapla devam edebilirsin."}
          </p>
          {job.volume?.sourceIssues?.map((issue, i) => (
            <p className="resourceHint" key={i}>
              {issue}
            </p>
          ))}
          <div className="backupReaderFilters">
            <label className="hookInput">
              Kanal
              <select
                value={channel}
                onChange={(e) => {
                  setChannel(e.target.value);
                  setAuthor("");
                  setOffset(0);
                }}
              >
                <option value="">Tüm kanallar</option>
                {channels.map((c) => (
                  <option key={c.id} value={c.id}>
                    # <UserText>{c.name}</UserText>
                  </option>
                ))}
              </select>
            </label>
            <label className="hookInput">
              Gönderen
              <select
                value={author}
                onChange={(e) => {
                  setAuthor(e.target.value);
                  setOffset(0);
                }}
              >
                <option value="">Tümü</option>
                {authors.map((person) => (
                  <option key={person.id} value={person.id}><UserText>{person.name}</UserText> · {person.id}</option>
                ))}
              </select>
            </label>
            <label className="hookInput">
              Başlangıç
              <input
                type="date"
                value={from}
                onChange={(e) => {
                  setFrom(e.target.value);
                  setOffset(0);
                }}
              />
            </label>
            <label className="hookInput">
              Bitiş
              <input
                type="date"
                value={to}
                onChange={(e) => {
                  setTo(e.target.value);
                  setOffset(0);
                }}
              />
            </label>
          </div>
          <label className="search">
            <Search size={16} />
            <input
              value={query}
              aria-label="Yedek mesajlarında ara"
              placeholder="Tüm yedekte mesaj veya kişi ara…"
              onChange={(e) => {
                setQuery(e.target.value);
                setOffset(0);
              }}
            />
          </label>
          <div className="fieldTools">
            <span className="resourceHint">
              {searching ? "Aranıyor…" : searchFailed ? "Arama tamamlanamadı." : result.total.toLocaleString(getLocale()) + " eşleşme"} · tarihler UTC
            </span>
            <button
              className="textButton"
              disabled={!result.total || searching || busy}
              onClick={exportFiltered}
            >
              <Download size={16} />
              Filtreli JSON
            </button>
          </div>
          <div className="backupReaderMessages">
            {result.hits.map(({message, channel: hitChannel, job: hitJob}) => (
              <article className="message" key={hitJob + ":" + message.id}>
                <strong>
                  <UserText>{message.author.global_name || message.author.username}</UserText>
                </strong>
                <time>{message.timestamp}</time>
                <small># {channels.find(c => c.id === hitChannel)?.name || hitChannel}</small>
                <p>
                  <UserText fallback={"Metin içermeyen veya API erişiminde metni boş olan mesaj"}>{message.content}</UserText>
                </p>
                {assets
                  .filter(
                    (a) => a.job === hitJob && a.channel === hitChannel && a.message === message.id,
                  )
                  .map((asset) => (
                    <div className="backupReaderAsset" key={asset.key}>
                      <span>
                        <UserText>{asset.name}</UserText>
                        <small>
                          {(asset.size / 1024).toFixed(1)} KB ·{" "}
                          {asset.status === "saved"
                            ? "Cihazda kayıtlı"
                            : asset.error || "Henüz indirilmedi"}
                        </small>
                      </span>
                      {asset.status === "saved" && (asset.data || asset.diskHash) && (
                        <button
                          className="textButton"
                          onClick={() => attachmentDownload(asset)}
                        >
                          <Download size={15} />
                          İndir
                        </button>
                      )}
                    </div>
                  ))}
                {Array.isArray(message.embeds) && message.embeds.length > 0 && (
                  <details>
                    <summary>
                      {message.embeds.length} zengin içerik kaydı
                    </summary>
                    <pre>{JSON.stringify(message.embeds, null, 2)}</pre>
                  </details>
                )}
              </article>
            ))}
          </div>
          {searchFailed && <PanelState kind="error" title="Yedekte arama tamamlanamadı."
            action={<button className="textButton" onClick={() => setSearchAttempt(attempt => attempt + 1)}>Tekrar dene</button>} />}
          {!searching && !searchFailed && !result.total && <PanelState icon={Search} title="Eşleşen kayıt yok."
            action={(channel || query || author || from || to) && <button className="textButton" onClick={() => {
              setChannel(""); setQuery(""); setAuthor(""); setFrom(""); setTo(""); setOffset(0);
            }}>Filtreleri temizle</button>} />}
          <div className="fieldTools">
            <button
              className="textButton"
              disabled={!offset || searching}
              onClick={() => setOffset((n) => Math.max(0, n - 50))}
            >
              <ChevronLeft size={16} />
              Önceki
            </button>
            <span className="resourceHint">
              {result.total ? offset + 1 : 0}–
              {Math.min(offset + 50, result.total)} / {result.total}
            </span>
            <button
              className="textButton"
              disabled={searching || offset + 50 >= result.total}
              onClick={() => setOffset((n) => n + 50)}
            >
              Sonraki
              <ChevronRight size={16} />
            </button>
          </div>
        </>
      )}
      <p className="workspaceStatus" role="status">
        {status}
      </p>
    </>
  );
}
