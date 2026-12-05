import {getLocale} from "./i18n/language";
import { UserText } from "./UserText";
import { useEffect, useRef, useState } from "react";
import {
  Archive,
  Download,
  Pause,
  Play,
  RefreshCw,
  CheckCircle2,
  FileArchive,
  Trash2,
} from "lucide-react";
import { backupStore } from "./backup-store";
import {
  makeBackup,
  runBackup,
  storedBackupComplete,
  type BackupJob,
} from "./backups";
import { exportBackup } from "./backup-export";
import { downloadZip } from "./emoji-archive";
import { appFetch } from "./network";
import type { DiscordClient, Guild, Channel } from "./discord";
import type { Operation, OperationJob } from "./OperationDialog";
import "./backups.css";
import { privateChannels, activeThreads, normalizeChannels,discoverBackupThreads } from "./discovery";
import {configureBackup} from "./archive-native";
import {makeIncremental} from "./backups";
import {exportLibrary} from "./library-export";
import {relatedBackups} from "./backup-reader";
import { BackupVolumes } from "./BackupVolumes";
import { taskControls } from "./task-control";
import { GuildPicker } from "./Pickers";
import { searchMatch } from "./ui-utils";
const count = (job: BackupJob) =>
  job.channels.reduce((total, c) => total + c.messages, 0);
export function BackupStudio({
  client,
  actor,
  guilds,
  busy,
  onBusy,
  onJob,
  onOperation,
  focusJob,
  initialTarget,
}: {
  client: DiscordClient;
  actor: string;
  guilds: Guild[];
  busy: boolean;
  onBusy: (busy: boolean) => void;
  onJob: (job: OperationJob) => void;
  onOperation: (operation: Operation) => void;
  focusJob?: string;
  initialTarget?: { guildId: string; channelId?: string };
}) {
  const [guildId, setGuildId] = useState(initialTarget?.guildId || guilds[0]?.id || "");
  const initialChannel = useRef(initialTarget?.channelId);
  const loadedScope = useRef("");
  function changeGuild(value: string) {
    if (value === guildId) return;
    initialChannel.current = undefined;
    setGuildId(value);
    setChannels([]);
    setSelected(new Set());
  }
  const [channels, setChannels] = useState<Channel[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [includeFiles, setIncludeFiles] = useState(true);
  const [large, setLarge] = useState(true);
  const [volumeSource, setVolumeSource] = useState<BackupJob | null>(null);
  const [includeThreads, setIncludeThreads] = useState(false);
  const [archiveThreads,setArchiveThreads]=useState(false),[discoveryIssues,setDiscoveryIssues]=useState<string[]>([]);
  const [filterFrom,setFilterFrom]=useState(""),[filterTo,setFilterTo]=useState(""),[filterAuthor,setFilterAuthor]=useState(""),[filterKeyword,setFilterKeyword]=useState("");
  const [extraId, setExtraId] = useState("");
  const [channelQuery, setChannelQuery] = useState("");
  const [jobs, setJobs] = useState<BackupJob[]>([]);
  const [status, setStatus] = useState("");
  const [active, setActive] = useState("");
  const [focus, setFocus] = useState("");
  useEffect(() => {
    if (focusJob) setFocus(focusJob);
  }, [focusJob]);
  const controller = useRef<AbortController | null>(null);
  const working = useRef(false);
  const refresh = () => backupStore.list(actor).then(setJobs);
  useEffect(() => {
    refresh().catch((e) => setStatus(e.message));
    return () => controller.current?.abort();
  }, [actor]);
  useEffect(() => {
    const scope = guildId + ":" + includeThreads + ":" + archiveThreads;
    // A parent operation can still be releasing its busy state at mount.
    // Retry once it is idle, without refetching after every completed job.
    if (guildId && !busy && !working.current && loadedScope.current !== scope) {
      loadedScope.current = scope;
      void load();
    }
  }, [client, guildId, includeThreads, archiveThreads,busy]);
  async function load() {
    if (busy || working.current) return;
    working.current = true;
    onBusy(true);
    setStatus("");
    try {
      const list =
        guildId === "dm"
          ? await privateChannels(client)
          : normalizeChannels(
              await client.get("/guilds/" + guildId + "/channels"),
            );
      if (!Array.isArray(list)) throw Error("Kanal listesi okunamadı.");
      let threads =
        includeThreads && guildId !== "dm"
          ? await activeThreads(client, guildId)
          : [];
      setDiscoveryIssues([]);
      if(archiveThreads&&guildId!=="dm"){const control=new AbortController();controller.current=control;const release=taskControls.begin({key:crypto.randomUUID(),title:"Arşivlenmiş konuları keşfet",detail:guildId,route:{page:"Discord",view:"Yedekler"},stop:()=>control.abort()});try{const discovered=await discoverBackupThreads(client,guildId,list,control.signal,n=>setStatus(n+" konu bulundu…"));threads=discovered.threads;setDiscoveryIssues(discovered.issues);}finally{release();controller.current=null;}}
      const supported = [...list, ...threads].filter((c) =>
        [0, 1, 2, 3, 5, 10, 11, 12, 13].includes(c.type),
      );
      setChannels(supported);
      const target = initialChannel.current;
      setSelected(new Set(supported.filter((c) => !target || c.id === target).map((c) => c.id)));
      initialChannel.current = undefined;
      setStatus(
        target && !supported.some((c) => c.id === target)
          ? "Seçilen kanal bu sunucunun yedeklenebilir kanalları arasında bulunamadı. Yedeklenecek kanalları seç."
          : supported.length +
          " kanal bulundu. Erişilemeyen kanallar raporda işaretlenir.",
      );
    } catch (e) {
      setStatus((e as Error).message);
    } finally {
      working.current = false;
      onBusy(false);
    }
  }
  async function exclusive<T>(id: string, task: () => Promise<T>) {
    if (!navigator.locks)
      throw Error(
        "Güvenli devam için bu ortam Web Locks desteği gerektiriyor. EXE sürümünü kullan.",
      );
    return navigator.locks.request(
      "discordasistan-backup-" + id,
      { ifAvailable: true },
      (lock) => {
        if (!lock) throw Error("Bu yedek başka bir pencerede işleniyor.");
        return task();
      },
    );
  }
  async function closedFriends() {
    if (busy) return;
    onBusy(true);
    try {
      const relationships = await client.get<
        { id: string; type: number; user: { id: string; username: string } }[]
      >("/users/@me/relationships");
      const current = await privateChannels(client);
      const known = new Set(
        current
          .filter((c) => c.type === 1)
          .flatMap((c) => c.recipients?.map((u) => u.id) || []),
      );
      const targets = relationships.filter(
        (r) => r.type === 1 && r.id === r.user?.id && !known.has(r.id),
      );
      if (!targets.length) {
        setStatus("Listede görünmeyen başka arkadaş DM'si bulunmadı.");
        return;
      }
      onOperation({
        title: "Kapalı arkadaş DM'lerini keşfet",
        detail:
          targets.length +
          " arkadaş için DM kanalı açma/kimlik okuma isteği yapılacak. Mesaj gönderilmez.\n" +
          targets.map((r) => r.user.username + " · " + r.id).join("\n"),
        stoppable: true,
        run: async (signal) => {
          const fresh = await client.get<typeof relationships>(
            "/users/@me/relationships",
          );
          if (
            targets.some(
              (t) => !fresh.some((r) => r.id === t.id && r.type === 1),
            )
          )
            throw Error("Arkadaşlık listesi değişti; yeniden incele.");
          let count = 0;
          for (const t of targets) {
            if (signal.aborted) break;
            const c = await client.openDM(t.id, signal);
            if (
              c.type !== 1 ||
              c.recipients?.length !== 1 ||
              c.recipients[0].id !== t.id
            )
              throw Error(
                "DM alıcısı doğrulanamadı; kalan hedefler durduruldu.",
              );
            const row = { ...c, name: t.user.username } as Channel;
            setChannels((old) => [...old.filter((x) => x.id !== c.id), row]);
            setSelected((old) => new Set([...old, c.id]));
            count++;
          }
          return (
            count +
            " / " +
            targets.length +
            " DM kapsamı eklendi." +
            (signal.aborted ? " Durduruldu." : "")
          );
        },
      });
    } catch (e) {
      setStatus(String(e));
    } finally {
      onBusy(false);
    }
  }
  async function start(existing?: BackupJob, retry = false) {
    if (busy || working.current) return;
    working.current = true;
    onBusy(true);
    setStatus("");
    setActive(existing?.id || "new");
    const abort = new AbortController();
    controller.current = abort;
    let job = existing;
    try {
      if (!job) {
        if(filterFrom&&filterTo&&filterFrom>filterTo)throw Error("Başlangıç tarihi bitişten sonra olamaz.");
        if(filterAuthor&&!/^[1-9]\d{0,19}$/.test(filterAuthor))throw Error("Gönderen kimliği geçersiz.");
        const guild =
          guildId === "dm"
            ? { id: actor, name: "Özel konuşmalar" }
            : guilds.find((g) => g.id === guildId);
        if (!guild) throw Error("Sunucu seç.");
        job = makeBackup(
          actor,
          guild,
          channels.filter((c) => selected.has(c.id)),
          includeFiles,
        );
        if (large) job.large = true;
        job.filter={from:filterFrom,to:filterTo,author:filterAuthor,keyword:filterKeyword};job.discoveryIssues=discoveryIssues;
        await configureBackup(job);
        await backupStore.create(job);
      }
      const snapshot = job;
      const release = taskControls.begin({
        key: "backup-" + snapshot.id,
        title: "Kanal yedeği",
        detail: snapshot.guild.name,
        route: { page: "Discord", view: "Yedekler", backup: snapshot.id },
        stop: () => abort.abort(),
      });
      setActive(snapshot.id);
      setFocus(snapshot.id);
      const record = (outcome: OperationJob["outcome"], message: string) =>
        onJob({
          key: "backup-" + snapshot.id,
          at: snapshot.created,
          title: "Kanal yedeği",
          detail:
            snapshot.guild.name + " · " + snapshot.channels.length + " kanal",
          outcome,
          message,
        });
      try {
        await exclusive(snapshot.id, async () => {
          const current = await backupStore.get(snapshot.id);
          if (retry) await backupStore.retry(current);
          record("running", "Mesaj geçmişi ve ek dosyalar taranıyor.");
          try {
            const result = await runBackup(
              snapshot.id,
              actor,
              backupStore,
              client,
              appFetch,
              abort.signal,
              (j) => {
                setJobs((old) =>
                  [j, ...old.filter((other) => other.id !== j.id)].sort(
                    (a, b) => b.created - a.created,
                  ),
                );
              },
            );
            const complete = await storedBackupComplete(result, backupStore);
            const text =
              count(result).toLocaleString("tr") +
              " mesaj kaydedildi. " +
              (abort.signal.aborted
                ? "Durduruldu; kaydedilen sayfadan devam edebilirsin."
                : complete
                  ? "Seçilen kapsam tamamlandı."
                  : "Yedek eksik. ZIP raporunda kanal ve ek dosya sonuçlarını incele.");
            setStatus(text);
            record(complete ? "completed" : "failed", text);
          } catch (error) {
            record("failed", (error as Error).message);
            throw error;
          }
        });
      } finally {
        release();
      }
    } catch (e) {
      setStatus((e as Error).message);
    } finally {
      controller.current = null;
      working.current = false;
      setActive("");
      onBusy(false);
      await refresh().catch(() => {});
    }
  }
  async function download(job: BackupJob) {
    if (busy || working.current) return;
    working.current=true;onBusy(true);
    try {if(await exportLibrary(relatedBackups(job,await backupStore.list(actor)),"backup_"+job.guild.id+".zip",undefined,setStatus))return;}catch(e){setStatus(String(e));return;}finally{working.current=false;onBusy(false);}
    if (
      job.textBytes > 64 * 1024 * 1024 ||
      job.assetBytes > 64 * 1024 * 1024
    ) {
      setVolumeSource(job);
      return;
    }
    working.current = true;
    onBusy(true);
    setStatus("ZIP çıktısı hazırlanıyor…");
    try {
      await exclusive(job.id, async () => {
        const snapshot = await backupStore.get(job.id);
        const output = await exportBackup(
          snapshot,
          await backupStore.pages(job.id),
          await backupStore.assets(job.id),
        );
        const saved = await downloadZip(
          output.bytes,
          "backup_" +
            job.guild.id +
            "_" +
            job.id.slice(0, 8) +
            (output.complete ? "" : "_eksik") +
            ".zip",
        );
        if (!saved) { setStatus("Kayıt tamamlanmadı."); return; }
        setStatus(
          output.complete
            ? "ZIP hazır. Dosyaları çıkartıp index.html dosyasını açabilirsin."
            : "Eksik ZIP hazır. index.html ve manifest.json dosyaları kalan kapsamı gösterir.",
        );
      });
    } catch (e) {
      setStatus((e as Error).message);
    } finally {
      working.current = false;
      onBusy(false);
    }
  }
  const focused = jobs.find((j) => j.id === focus);
  return (
    <section className="backupStudio">
      <div className="backupHero">
        <div>
          <span className="eyebrow">MESAJLAR VE EK DOSYALAR</span>
          <h2>Kanal yedekleri</h2>
          <p>
            Geçmişi sayfa sayfa kaydet. Ara ver, yeniden aç ve kaldığın yerden
            sürdür.
          </p>
        </div>
        <FileArchive size={46} strokeWidth={1.2} />
      </div>
      <div className="backupLayout">
        <section className="backupSetup">
          <h3>Yeni yedek</h3>
          <div className="templateGrid">
            {guildId !== "dm" ? (
              <GuildPicker
                guilds={guilds}
                label="Yedeklenecek sunucu"
                value={guildId}
                onChange={changeGuild}
                disabled={busy}
              />
            ) : (
              <label className="hookInput">
                Kaynak
                <select
                  value={guildId}
                  onChange={(e) => changeGuild(e.target.value)}
                  disabled={busy}
                >
                  <option value="dm">Özel konuşmalar ve gruplar</option>
                  {guilds.map((g) => (
                    <option value={g.id} key={g.id}>
                      <UserText>{g.name}</UserText>
                    </option>
                  ))}
                </select>
              </label>
            )}
            {guildId !== "dm" && (
              <button
                className="textButton"
                disabled={busy}
                onClick={() => changeGuild("dm")}
              >
                DM / grup yedekle
              </button>
            )}
            <button
              disabled={busy || !guildId}
              className="textButton"
              onClick={load}
            >
              <RefreshCw size={16} />
              Kanalları oku
            </button>
          </div>
          <label className="checkLabel">
            <input
              disabled={busy || guildId === "dm"}
              type="checkbox"
              checked={includeThreads}
              onChange={(e) => setIncludeThreads(e.target.checked)}
            />
            Aktif konuları da keşfet
          </label>
          <label className="checkLabel"><input type="checkbox" checked={archiveThreads} disabled={busy||guildId==="dm"} onChange={e=>setArchiveThreads(e.target.checked)}/>Arşivlenmiş ve katıldığım özel konuları da keşfet</label>
          {discoveryIssues.length>0&&<details><summary>Keşif kapsamındaki eksikler ({discoveryIssues.length})</summary>{discoveryIssues.map((issue,i)=><p key={i} className="resourceHint">{issue}</p>)}</details>}
          <details><summary>Yedek kapsamını filtrele</summary><div className="templateGrid"><label className="hookInput">Başlangıç<input type="date" value={filterFrom} disabled={busy} onChange={e=>setFilterFrom(e.target.value)}/></label><label className="hookInput">Bitiş<input type="date" value={filterTo} disabled={busy} onChange={e=>setFilterTo(e.target.value)}/></label><label className="hookInput">Gönderen ID<input value={filterAuthor} disabled={busy} onChange={e=>setFilterAuthor(e.target.value)}/></label><label className="hookInput">Mesaj metni<input value={filterKeyword} disabled={busy} onChange={e=>setFilterKeyword(e.target.value)}/></label></div></details>
          {guildId === "dm" && (
            <button
              className="textButton"
              disabled={busy}
              onClick={() => void closedFriends()}
            >
              Kapalı arkadaş DM'lerini bulmayı incele
            </button>
          )}
          <div className="fieldTools">
            <label className="hookInput">
              Ek konu/kanal kimliği
              <input
                disabled={busy}
                value={extraId}
                onChange={(e) => setExtraId(e.target.value)}
              />
            </label>
            <button
              className="textButton"
              disabled={busy || !extraId || !guildId}
              onClick={async () => {
                if (working.current) return;
                working.current = true;
                onBusy(true);
                try {
                  const c = normalizeChannels([
                    await client.get("/channels/" + extraId),
                  ])[0];
                  if (
                    ![0, 1, 2, 3, 5, 10, 11, 12, 13].includes(c.type) ||
                    (guildId === "dm"
                      ? ![1, 3].includes(c.type)
                      : c.guild_id !== guildId)
                  )
                    throw Error(
                      "Kanal seçilen kaynağa ait değil veya mesaj kanalı değil.",
                    );
                  setChannels((old) => [
                    ...old.filter((x) => x.id !== c.id),
                    c,
                  ]);
                  setSelected((old) => new Set([...old, c.id]));
                  setStatus("Kanal yedek kapsamına eklendi.");
                } catch (e) {
                  setStatus((e as Error).message);
                } finally {
                  working.current = false;
                  onBusy(false);
                }
              }}
            >
              Kapsama ekle
            </button>
          </div>
          <div className="fieldTools">
            <button
              disabled={busy || !channels.length}
              className="textButton"
              onClick={() => setSelected(new Set(channels.map((c) => c.id)))}
            >
              Tümünü seç
            </button>
            <button
              disabled={busy}
              className="textButton"
              onClick={() => setSelected(new Set())}
            >
              Seçimi temizle
            </button>
            <small>{selected.size} seçili</small>
          </div>
          <div className="backupChannels">
            <label className="entitySearch">
              <input
                aria-label="Yedek kanallarında ara"
                value={channelQuery}
                disabled={busy}
                onChange={(e) => setChannelQuery(e.target.value)}
                placeholder="Kanal adı veya kimlik ara"
              />
            </label>
            {channels
              .filter((c) => searchMatch(c.name + " " + c.id, channelQuery))
              .map((c) => (
                <label key={c.id}>
                  <input
                    disabled={busy}
                    type="checkbox"
                    checked={selected.has(c.id)}
                    onChange={() =>
                      setSelected((old) => {
                        const next = new Set(old);
                        next.has(c.id) ? next.delete(c.id) : next.add(c.id);
                        return next;
                      })
                    }
                  />
                  <span>
                    # <UserText>{c.name}</UserText>
                    <small>{c.id}</small>
                  </span>
                </label>
              ))}
            {!channels.length && (
              <p className="resourceHint">
                Bir sunucunun kanallarını oku ve yedeklenecek kanalları seç.
              </p>
            )}
          </div>
          <label className="checkLabel">
            <input
              disabled={busy}
              type="checkbox"
              checked={includeFiles}
              onChange={(e) => setIncludeFiles(e.target.checked)}
            />
            Ek dosyaları da indir
          </label>
          <p className="resourceHint">
            Seçilen konuşmaların başlangıç anından önceki geçmişi taranır. Aktif
            konuları seçenekle, arşivlenmiş konuları Konuşmalar bölümünde
            bulduğun kimlikle kapsama ekleyebilirsin. API’nin erişim verdiği
            alanlar kaydedilir.
          </p>
          <label className="checkLabel">
            <input
              disabled={busy}
              type="checkbox"
              checked={large}
              onChange={(e) => setLarge(e.target.checked)}
            />
            Büyük sunucular için geniş depolama
          </label>
          <button
            className="primary"
            disabled={busy || !selected.size}
            onClick={() => start()}
          >
            <Archive size={16} />
            Yedeği başlat
          </button>
          <p className="resourceHint">
            {large
              ? "Geniş depolamada mesaj verisi en fazla 8 GB, ekler toplam 64 GB; cihazın boş alanı ayrıca sınırlar. Her dosya en fazla 8 MB. Küçük yedekler tek ZIP olarak indirilir; büyük çıktılar ciltlere bölünür. Yedek kasasında tamamını birlikte arayabilirsin."
              : "Standart modda mesaj verisi 64 MB; ek dosyalar dosya başına 8 MB, toplam 64 MB."}
            Sınır veya erişim hatası eksik yedek olarak raporlanır. Anahtar
            yedeğe yazılmaz.
          </p>
        </section>
        <section className="backupHistory">
          <div className="sectionTitle">
            <h3>Kayıtlı yedekler</h3>
            <button
              aria-label="Yedek listesini yenile"
              className="textButton"
              disabled={busy}
              onClick={() => refresh().catch((e) => setStatus(e.message))}
            >
              <RefreshCw size={16} />
            </button>
          </div>
          {jobs.map((job) => (
            <article
              className={"backupJob" + (job.id === focus ? " selected" : "")}
              key={job.id}
            >
              <button
                className="backupJobTitle"
                onClick={() => setFocus(job.id)}
              >
                <span>
                  {job.phase === "done" ? (
                    <CheckCircle2 size={19} />
                  ) : (
                    <FileArchive size={19} />
                  )}
                </span>
                <div>
                  <strong><UserText>{job.guild.name}</UserText></strong>
                  <small>{new Date(job.created).toLocaleString(getLocale())}</small>
                </div>
              </button>
              <p>
                {count(job).toLocaleString("tr")} mesaj ·{" "}
                {job.channels.filter((c) => c.status === "done").length}/
                {job.channels.length} kanal ·{" "}
                {(job.assetBytes / 1024 / 1024).toFixed(1)} MB ek dosya
              </p>
              <small>
                {active === job.id
                  ? "İşleniyor…"
                  : job.phase === "done"
                    ? "Tarama sona erdi · raporu incele"
                    : "Devam etmeye hazır"}
              </small>
              <div className="fieldTools">
                {job.phase !== "done" && (
                  <button
                    className="textButton"
                    disabled={busy}
                    onClick={() => start(job)}
                  >
                    <Play size={14} />
                    Devam et
                  </button>
                )}
                {job.phase === "done" && (
                  <button
                    className="textButton"
                    disabled={busy}
                    onClick={() => start(job, true)}
                  >
                    <RefreshCw size={14} />
                    Hataları yeniden dene
                  </button>
                )}
                {job.phase==="done"&&!job.imported&&<button className="textButton" disabled={busy} onClick={()=>void exclusive("series-"+(job.incremental?.root||job.id),async()=>{const all=await backupStore.list(actor);const root=job.incremental?.root||job.id;const latest=all.filter(j=>j.id===root||j.incremental?.root===root).sort((a,b)=>b.created-a.created)[0]||job;const next=makeIncremental(latest);await backupStore.create(next);await start(next);}).catch(e=>setStatus(String(e)))}>Yeni mesajları ekle</button>}
                <button
                  className="textButton"
                  disabled={busy}
                  onClick={() => download(job)}
                >
                  <Download size={14} />
                  ZIP indir
                </button>
                <button
                  className="textButton"
                  disabled={busy}
                  onClick={() => setVolumeSource(job)}
                >
                  Ciltli ZIP
                </button>
                {!job.large && (
                  <button
                    className="textButton"
                    disabled={busy}
                    onClick={() =>
                      onOperation({
                        title: "Büyük yedek moduna geçir",
                        detail:
                          "Yerel yedek korunur. Mesaj/ek toplam bütçesi genişletilir; 64 MB ek bütçesi nedeniyle atlanan dosyalar beklemeye alınır. Tarama ayrıca Devam et seçilmeden başlamaz.",
                        run: () =>
                          exclusive(job.id, async () => {
                            await backupStore.enableLarge(
                              await backupStore.get(job.id),
                            );
                            await refresh();
                            return "Büyük yedek modu açıldı. Devam et ile taramayı sürdürebilirsin.";
                          }),
                      })
                    }
                  >
                    Büyük yedek moduna geçir
                  </button>
                )}
                <button
                  className="textButton"
                  aria-label={job.guild.name + " yedeğini sil"}
                  disabled={busy}
                  onClick={() =>
                    onOperation({
                      title: "Yerel yedeği sil",
                      detail:
                        job.guild.name +
                        " / " +
                        job.id +
                        " yedeğinin kayıtlı mesajları ve ek dosyaları bu cihazdan kaldırılacak. İndirdiğin ZIP dosyası korunur.",
                      run: async () =>
                        exclusive(job.id, async () => {
                          await backupStore.remove(job.id);
                          return "Yerel yedek silindi.";
                        }),
                      after: () => {
                        refresh().catch((e) => setStatus(e.message));
                        setFocus("");
                      },
                    })
                  }
                >
                  <Trash2 size={14} />
                </button>
              </div>
            </article>
          ))}
          {!jobs.length && (
            <p className="resourceHint">
              Bu hesap için henüz kayıtlı yedek yok.
            </p>
          )}
        </section>
      </div>
      {active && (
        <div className="backupRunning">
          <span>Her sayfa, ilerleme bilgisiyle birlikte kaydediliyor.</span>
          <button
            className="textButton"
            onClick={() => controller.current?.abort()}
          >
            <Pause size={15} />
            Durdur
          </button>
        </div>
      )}
      <p className="workspaceStatus" role="status">
        {status}
      </p>
      {volumeSource && (
        <BackupVolumes
          route={{ page: "Discord", view: "Yedekler", backup: volumeSource.id }}
          key={volumeSource.id}
          source={volumeSource}
          busy={busy}
          onBusy={onBusy}
          onClose={() => setVolumeSource(null)}
        />
      )}
      {focused && (
        <details className="backupDetails" open>
          <summary>Kanal sonuçları · <UserText>{focused.guild.name}</UserText></summary>
          {focused.channels.map((c) => (
            <div className="resourceRow" key={c.id}>
              <div>
                <strong># <UserText>{c.name}</UserText></strong>
                <small>
                  {c.messages} mesaj · {c.pages} sayfa
                </small>
              </div>
              <span>
                {c.status === "done"
                  ? "Geçmiş tarandı"
                  : c.status === "error"
                    ? c.error
                    : "Bekliyor"}
              </span>
            </div>
          ))}
        </details>
      )}
      <p className="resourceHint">
        Yedekler bu uygulamanın cihaz deposunda tutulur. Uygulama verileri
        temizlenirse silinir; önemli yedekleri ZIP olarak sakla. Bağlantı
        kesilirse tekrar bağlanıp aynı hesapla devam et.
      </p>
    </section>
  );
}
