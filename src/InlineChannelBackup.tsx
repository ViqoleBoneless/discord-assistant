import { useEffect, useRef, useState } from "react";
import { Archive, Check, Download, Ellipsis, Pause, Plus, RefreshCw } from "lucide-react";
import { type Channel, type DiscordClient, type Guild } from "./discord";
import { backupStore } from "./backup-store";
import { makeBackup, runBackup, storedBackupComplete, storedBackupRetryable, type BackupJob } from "./backups";
import { exportBackup } from "./backup-export";
import { prepareVolumes, exportVolume, type VolumePlan } from "./backup-volumes";
import { downloadZip } from "./emoji-archive";
import { appFetch } from "./network";
import { taskControls } from "./task-control";
import type { OperationJob } from "./OperationDialog";
import "./backups.css";
import {configureBackup} from "./archive-native";
import {makeIncremental} from "./backups";
import {exportLibrary} from "./library-export";
import {relatedBackups} from "./backup-reader";

// Every visible channel asks for its own state, but the metadata is read once per render batch.
const pendingLists = new Map<string, Promise<BackupJob[]>>();
function recentBackups(actor: string) {
  let pending = pendingLists.get(actor);
  if (!pending) {
    pending = backupStore.list(actor).finally(() => pendingLists.delete(actor));
    pendingLists.set(actor, pending);
  }
  return pending;
}

export function InlineChannelBackup({ client, actor, channel, guild, busy = false, onJob, label = "Kanalı yedekle" }: {
  client: DiscordClient; actor: string; channel: Channel; guild?: Guild; busy?: boolean;
  onJob?: (job: OperationJob) => void; label?: string;
}) {
  const [complete, setComplete] = useState(false);
  const [retryable, setRetryable] = useState(false);
  const [job, setJob] = useState<BackupJob | null>(null);
  const [running, setRunning] = useState(false), [loading, setLoading] = useState(true);
  const [status, setStatus] = useState("");
  const [plan, setPlan] = useState<VolumePlan | null>(null);
  const control = useRef<AbortController | null>(null);
  const options = useRef<HTMLDetailsElement>(null);
  const alive = useRef(true);
  const guildId = guild?.id || actor;
  useEffect(() => {
    alive.current = true;
    setLoading(true); setComplete(false); setRetryable(false); setJob(null); setStatus(""); setPlan(null);
    let active = true;
    recentBackups(actor).then(async jobs => {
      const found = jobs.find(j => j.guild.id === guildId && j.channels.length === 1 && j.channels[0].id === channel.id) || null;
      const ready = found ? await storedBackupComplete(found, backupStore) : false;
      const retryable = found && !ready ? await storedBackupRetryable(found, backupStore) : false;
      if (active) {setJob(found); setComplete(ready); setRetryable(retryable);}
    }).catch(e => { if (active) setStatus(String(e)); }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; alive.current = false; control.current?.abort(); };
  }, [client, actor, channel.id, guildId]);

  async function task(action: (signal: AbortSignal) => Promise<void>) {
    if (busy || loading || control.current) return;
    const abort = new AbortController(); control.current = abort;
    setRunning(true); setStatus("");
    const release = taskControls.begin({ key: "inline-backup-" + actor + "-" + channel.id, title: "Konuşma yedeği", detail: channel.name,
      route: {page: "Discord", view: "Yedekler", backup: job?.id}, stop: () => abort.abort() });
    try { await action(abort.signal); }
    catch (error) { if (alive.current) setStatus(abort.signal.aborted ? "Durduruldu. Kaydedilen geçmişten devam edebilirsin." : String(error)); }
    finally { release(); control.current = null; if (alive.current) setRunning(false); }
  }
  async function exclusive<T>(id: string, action: () => Promise<T>) {
    if (!navigator.locks) throw Error("Yedekleme için Windows uygulamasını kullan.");
    return navigator.locks.request("discordasistan-backup-" + id, {ifAvailable: true}, lock => {
      if (!lock) throw Error("Bu yedek başka bir işlemde açık.");
      return action();
    });
  }
  function record(snapshot: BackupJob, outcome: OperationJob["outcome"], message: string) {
    onJob?.({key: "backup-" + snapshot.id, at: snapshot.created, title: "Kanal yedeği", detail: channel.name,
      route: {page: "Discord", view: "Yedekler", backup: snapshot.id}, outcome, message});
  }
  async function start(fresh = false,incremental=false) {
    await task(async signal => {
      const work=async()=>{
      const latest=incremental&&job?relatedBackups(job,await backupStore.list(actor)).at(-1)!:job;
      let snapshot = incremental&&latest?makeIncremental(latest):fresh ? null : job;
      if(incremental&&snapshot)await backupStore.create(snapshot);
      if (!snapshot) {
        snapshot = makeBackup(actor, guild || {id: actor, name: channel.name}, [channel], true);
        snapshot.large = true;
        await configureBackup(snapshot);
        await backupStore.create(snapshot);
      }
      const current = snapshot;
      if (alive.current) { setJob(current); setComplete(false); setRetryable(false); setPlan(null); }
      record(current, "running", "Mesajlar ve ek dosyalar kaydediliyor.");
      try {
        await exclusive(current.id, async () => {
          const latest = await backupStore.get(current.id);
          if (latest.phase === "done" && !(await storedBackupComplete(latest, backupStore))) await backupStore.retry(latest);
          const result = await runBackup(current.id, actor, backupStore, client, appFetch, signal, progress => {
            if (alive.current) { setJob(progress); setStatus(progress.channels[0].messages.toLocaleString("tr") + " mesaj kaydedildi…"); }
          });
          const complete = await storedBackupComplete(result, backupStore);
          const retryable = !complete && await storedBackupRetryable(result, backupStore);
          const message = signal.aborted ? "Durduruldu; devam edebilirsin." : complete ? "Yedek hazır. ZIP indir ile kaydet." : "Yedek kısmi. ZIP raporunda eksikleri inceleyebilir veya yeniden deneyebilirsin.";
          if (alive.current) { setJob(result); setComplete(complete); setRetryable(retryable); setStatus(complete ? "" : message); }
          record(result, complete ? "completed" : "failed", message);
        });
      } catch (error) { record(current, "failed", String(error)); throw error; }
      };
      if(incremental&&job)await exclusive("series-"+(job.incremental?.root||job.id),work);else await work();
    });
  }
  async function download(part?: number) {
    if (!job) return;
    await task(async signal => exclusive(job.id, async () => {
      const snapshot = await backupStore.get(job.id);
      if(await exportLibrary(relatedBackups(snapshot,await backupStore.list(actor)),"backup_"+channel.id+".zip",signal,text=>{if(alive.current)setStatus(text);}))return;
      if (snapshot.textBytes > 64 * 1024 * 1024 || snapshot.assetBytes > 64 * 1024 * 1024) {
        const volumes = plan?.revision === snapshot.revision ? plan : await prepareVolumes(snapshot, backupStore, signal);
        if (alive.current) setPlan(volumes);
        if (part === undefined) { setStatus("Büyük yedek hazır. Aşağıdan ZIP cildini seç; tüm geçmiş Yedek kasasında birlikte okunur."); return; }
        const result = await exportVolume(snapshot, volumes, part, backupStore, signal);
        signal.throwIfAborted();
        await downloadZip(result.bytes, "backup_" + channel.id + "_cilt-" + part + ".zip");
      } else {
        const result = await exportBackup(snapshot, await backupStore.pages(job.id), await backupStore.assets(job.id), {signal});
        signal.throwIfAborted();
        const saved = await downloadZip(result.bytes, "backup_" + channel.id + (result.complete ? "" : "_eksik") + ".zip");
        if (alive.current) setStatus(saved ? "" : "Kayıt tamamlanmadı.");
      }
    }));
  }
  const ready = job?.phase === "done";
  const disabled = busy || running || loading;
  const canAppend = ready && job.channels.every(c => c.status === "done");
  function choose(action: () => Promise<void>) {
    const menu = options.current;
    if (menu) {
      menu.open = false;
      menu.querySelector("summary")?.focus();
    }
    void action();
  }
  return <div className="inlineChannelBackup" data-channel={channel.id}>
    <div className="inlineBackupControls">
      {ready && complete && <span className="channelBackupCheck" role="img" aria-label="Kanal yedeklendi" title="Kanal yedeklendi"><Check size={14}/></span>}
      <button className="primary" data-ready={ready} disabled={disabled} onClick={() => ready ? void download() : void start()}>
        {ready ? <Download size={16}/> : <Archive size={16}/>}
        {loading ? "Kontrol ediliyor…" : running ? (ready ? "ZIP hazırlanıyor…" : "Yedek hazırlanıyor…") : ready ? "ZIP indir" : job ? "Yedeğe devam et" : label}
      </button>
      {running && <button className="inlineBackupIcon" aria-label="Durdur" title="Durdur" onClick={() => control.current?.abort()}><Pause size={16}/></button>}
      {ready && !disabled && <details ref={options} className="inlineBackupOptions"
        onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) event.currentTarget.open = false; }}
        onKeyDown={event => {
          if (event.key !== "Escape" || !event.currentTarget.open) return;
          event.stopPropagation();
          event.currentTarget.open = false;
          event.currentTarget.querySelector("summary")?.focus();
        }}>
        <summary className="inlineBackupIcon" aria-label="Yedek işlemleri" title="Yedek işlemleri"><Ellipsis size={18}/></summary>
        <div className="inlineBackupMenu">
          {complete && <p className="inlineBackupReady"><Check size={15}/>Yedek hazır</p>}
          {canAppend && <button onClick={() => choose(() => start(false, true))}><Plus size={15}/>Yeni mesajları ekle</button>}
          <button onClick={() => choose(() => start(true))}><RefreshCw size={15}/>Yedeği yenile</button>
          {retryable && <button onClick={() => choose(() => start())}><RefreshCw size={15}/>Eksikleri yeniden dene</button>}
        </div>
      </details>}
    </div>
    {(status || plan) && <div className="inlineBackupFeedback">
      {status && <p className="resourceHint" role="status">{status}</p>}
      {plan && <div className="inlineBackupVolumes">{plan.parts.map(part => <button className="textButton" key={part.index} disabled={disabled} onClick={() => void download(part.index)}>Cilt {part.index} ZIP indir</button>)}</div>}
    </div>}
  </div>;
}
