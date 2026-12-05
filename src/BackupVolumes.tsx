import { UserText } from "./UserText";
import {ArchiveAnalytics} from "./ArchiveAnalytics";
import { useEffect, useRef, useState } from "react";
import {
  prepareVolumes,
  readVolume,
  exportVolume,
  type VolumePlan,
} from "./backup-volumes";
import { backupStore } from "./backup-store";
import { downloadZip } from "./emoji-archive";
import type { BackupJob, BackupPage, BackupAsset } from "./backups";
import { taskControls, type TaskRoute } from "./task-control";
export function BackupVolumes({
  source,
  busy,
  onBusy,
  onOpen,
  onClose,
  route = { page: "Yedek kasası" },
}: {
  source: BackupJob;
  busy: boolean;
  onBusy: (b: boolean) => void;
  onOpen?: (snapshot: {
    job: BackupJob;
    pages: BackupPage[];
    assets: BackupAsset[];
  }) => void;
  onClose: () => void;
  route?: TaskRoute;
}) {
  const [plan, setPlan] = useState<VolumePlan | null>(null),
    [status, setStatus] = useState(""),
    [running, setRunning] = useState(false);
  const control = useRef<AbortController | null>(null);
  useEffect(() => () => control.current?.abort(), []);
  async function task(action: (signal: AbortSignal) => Promise<void>) {
    if (busy || control.current) return;
    const c = new AbortController();
    control.current = c;
    setRunning(true);
    onBusy(true);
    setStatus("");
    const release = taskControls.begin({
      key: crypto.randomUUID(),
      title: "Yedek ciltleme",
      detail: source.guild.name,
      route,
      stop: () => c.abort(),
    });
    try {
      if (!navigator.locks)
        throw Error("Ciltleme için Web Locks desteği gerekli.");
      await navigator.locks.request(
        "discordasistan-backup-" + source.id,
        { ifAvailable: true },
        async (lock) => {
          if (!lock)
            throw Error(
              "Bu yedek başka bir işlemde açık. Önce taramayı durdur.",
            );
          await action(c.signal);
        },
      );
    } catch (e) {
      setStatus(
        c.signal.aborted
          ? "Durduruldu. Kaynak yedek korunuyor."
          : (e as Error).message,
      );
    } finally {
      release();
      control.current = null;
      setRunning(false);
      onBusy(false);
    }
  }
  return (
    <section className="backupVolumes" aria-label="Yedek ciltleri">
      <ArchiveAnalytics source={source} busy={busy} onBusy={onBusy}/>
      <div className="sectionTitle">
        <h3>Yedek ciltleri · <UserText>{source.guild.name}</UserText></h3>
        <button className="textButton" disabled={busy} onClick={onClose}>
          Ciltleri kapat
        </button>
      </div>
      <p className="resourceHint">
        Her cilt ayrı bir ZIP ve çevrimdışı okunabilir kopyadır. Tam yedek için
        bütün ciltleri sakla. Arama ve mesaj sayıları açtığın ciltle sınırlıdır.
        Hazırlama ve indirme kaynağı değiştirmez.
      </p>
      <button
        className="primary"
        disabled={busy}
        onClick={() =>
          task(async (signal) => {
            setPlan(null);
            const current = await backupStore.get(source.id);
            const next = await prepareVolumes(
              current,
              backupStore,
              signal,
              (n) => setStatus(n + " sayfa incelendi…"),
            );
            setPlan(next);
            setStatus(
              next.parts.length +
                " cilt hazırlandı. İstediğin cildi tek tek indir veya aç.",
            );
          })
        }
      >
        Cilt planını hazırla
      </button>
      {running && (
        <button className="textButton" onClick={() => control.current?.abort()}>
          Durdur
        </button>
      )}
      {plan?.parts.map((part) => (
        <div className="resourceRow" key={part.index}>
          <div>
            <strong>
              Cilt {part.index} / {plan.parts.length}
            </strong>
            <small>
              {part.messages.toLocaleString("tr")} mesaj ·{" "}
              {(part.assetBytes / 1024 / 1024).toFixed(1)} MB ek
            </small>
          </div>
          {onOpen && (
            <button
              className="textButton"
              disabled={busy}
              onClick={() =>
                task(async (signal) => {
                  const current = await backupStore.get(source.id);
                  const snapshot = await readVolume(
                    current,
                    plan,
                    part.index,
                    backupStore,
                    signal,
                  );
                  onOpen(snapshot);
                setStatus("Cilt " + part.index + " açıldı.");
                })
              }
            >
              Cildi aç
            </button>
          )}
          <button
            className="textButton"
            disabled={busy}
            onClick={() =>
              task(async (signal) => {
                const current = await backupStore.get(source.id);
                const result = await exportVolume(
                  current,
                  plan,
                  part.index,
                  backupStore,
                  signal,
                );
                signal.throwIfAborted();
                const saved = await downloadZip(
                  result.bytes,
                  "backup_" +
                    source.id.slice(0, 8) +
                    "_cilt-" +
                    String(part.index).padStart(4, "0") +
                    ".zip",
                );
                if (!saved) { setStatus("Kayıt tamamlanmadı."); return; }
                setStatus("Cilt " + part.index + " indirmeye hazırlandı.");
              })
            }
          >
            Cildi indir
          </button>
        </div>
      ))}
      <p role="status" className="workspaceStatus">
        {status}
      </p>
    </section>
  );
}
