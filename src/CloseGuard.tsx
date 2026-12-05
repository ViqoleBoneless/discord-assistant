import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { taskControls } from "./task-control";

export function CloseGuard() {
  const tasks = useSyncExternalStore(taskControls.subscribe, taskControls.snapshot);
  const dialog = useRef<HTMLDialogElement>(null);
  const [closing, setClosing] = useState(false);

  useEffect(() => {
    const beforeUnload = (event: BeforeUnloadEvent) => {
      if (taskControls.snapshot().length) {
        event.preventDefault();
        event.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", beforeUnload);

    let dispose: (() => void) | undefined;
    let mounted = true;
    if (isTauri()) {
      void listen("desktop-quit-requested", () => {
        if (!taskControls.snapshot().length) {
          void invoke("desktop_exit");
          return;
        }
        dialog.current?.showModal();
        void invoke("desktop_show");
      }).then(unlisten => {
        if (mounted) dispose = unlisten;
        else unlisten();
      }).catch(() => {});
    }
    return () => {
      mounted = false;
      dispose?.();
      window.removeEventListener("beforeunload", beforeUnload);
    };
  }, []);

  useEffect(() => {
    if (!closing || tasks.length) return;
    dialog.current?.close();
    void invoke("desktop_exit");
  }, [closing, tasks.length]);

  return (
    <dialog className="deliveryDialog" ref={dialog} aria-label="Etkin işleri koru" onCancel={() => setClosing(false)}>
      <div className="deliveryBody">
        <h2>Etkin işler devam ediyor</h2>
        <p>Kapanmadan önce devam eden isteklerin sonuçlarının kaydedilmesi beklenir.</p>
        {tasks.map(task => <p key={task.key}>{task.title} · {task.stopping ? "Durduruluyor…" : task.stop ? "Durdurulabilir" : "Sonuç bekleniyor"}</p>)}
        <div className="fieldTools">
          <button className="textButton" disabled={closing} onClick={() => dialog.current?.close()}>İşlere dön</button>
          <button className="textButton" disabled={closing} onClick={() => {
            setClosing(true);
            for (const task of taskControls.snapshot()) taskControls.stop(task.key);
          }}>İşleri durdur, güvenle kapat</button>
        </div>
        {closing && <p role="status">İş sonuçları bekleniyor…</p>}
      </div>
    </dialog>
  );
}
