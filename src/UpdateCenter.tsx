import {createContext, useContext, useEffect, useRef, useState, useSyncExternalStore, type ReactNode} from "react";
import {invoke, isTauri} from "@tauri-apps/api/core";
import {listen} from "@tauri-apps/api/event";
import {taskControls} from "./task-control";
import {UserText} from "./UserText";
import {translate} from "./i18n/translate";
import {LanguageContext} from "./i18n/react";
import "./updater.css";

type Release = {version: string; notes: string; bytes: number};
type Info = {configured: boolean; currentVersion: string; repository: string; lastResult?: {ok: boolean; version: string} | null};
type Progress = {downloaded: number; total: number};
type Updates = {info: Info | null; checking: boolean; busy: boolean; status: string; check: () => void};
const UpdateContext = createContext<Updates | null>(null);

export function UpdateProvider({children}: {children: ReactNode}) {
  const language = useContext(LanguageContext);
  const [info, setInfo] = useState<Info | null>(null);
  const [release, setRelease] = useState<Release | null>(null);
  const [open, setOpen] = useState(false);
  const [checking, setChecking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [progress, setProgress] = useState<Progress | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const dismiss = useRef<HTMLButtonElement>(null);
  const operation = useRef(false);
  const tasks = useSyncExternalStore(taskControls.subscribe, taskControls.snapshot);
  const otherTasks = tasks.filter(t => t.key !== "app-update").length;

  async function check(clearError = true) {
    if (!isTauri() || operation.current) return;
    operation.current = true;
    setChecking(true);
    if (clearError) setError("");
    try {
      const next = await invoke<Release | null>("updater_check");
      setRelease(next);
      setStatus(next ? "Yeni bir sürüm var." : "Uygulama güncel.");
      if (next) setOpen(true);
    } catch (e) { setStatus(String(e)); }
    finally { setChecking(false); operation.current = false; }
  }

  useEffect(() => {
    if (!isTauri()) return;
    let alive = true;
    void invoke<Info>("updater_status").then(value => {
      if (!alive) return;
      setInfo(value);
      if (value.lastResult?.ok === false) {
        setError("Güncelleme uygulanamadı. Önceki sürüm korundu. Tekrar deneyebilirsin.");
        setOpen(true);
      }
      if (value.configured) void check(false);
      else setStatus("GitHub güncelleme deposu henüz eklenmedi.");
    }).catch(e => { if (alive) setStatus(String(e)); });
    return () => { alive = false; };
  }, []);

  useEffect(() => {
    if (open) { if (!dialog.current?.open) dialog.current?.showModal(); dismiss.current?.focus(); }
    else dialog.current?.close();
  }, [open]);

  async function install() {
    if (!release || operation.current || taskControls.snapshot().length) return;
    operation.current = true;
    setBusy(true); setError(""); setProgress(null);
    setStatus("Güncelleme indiriliyor ve doğrulanıyor…");
    const finish = taskControls.begin({key: "app-update", title: "Uygulama güncellemesi", detail: release.version, route: {page: "İşlem merkezi"}});
    let unlisten: (() => void) | undefined;
    try {
      unlisten = await listen<Progress>("app-update-progress", event => setProgress(event.payload));
      await invoke("updater_install", {version: release.version});
      if (taskControls.snapshot().some(t => t.key !== "app-update")) throw Error("Önce etkin işleri tamamla veya durdur.");
      setStatus("Güncelleme doğrulandı. Uygulama yeniden başlatılıyor…");
      await invoke("updater_apply");
    } catch (e) { setError(String(e)); setStatus("Güncelleme tamamlanamadı."); }
    finally { unlisten?.(); finish(); operation.current = false; setBusy(false); }
  }

  return <UpdateContext.Provider value={{info, checking, busy, status, check: () => void check()}}>
    {children}
    {isTauri() && <dialog ref={dialog} className="deliveryDialog updateDialog" aria-labelledby="update-title" aria-describedby="update-description"
      onCancel={event => { if (busy) event.preventDefault(); else setOpen(false); }}>
      <div className="deliveryHead"><h2 id="update-title">{release ? "Yeni sürüm hazır" : "Uygulama güncellemesi"}</h2></div>
      <div className="deliveryBody">
        <p id="update-description">{release ? "DiscordAsistan güncellensin mi?" : "Güncelleme durumunu Ayarlar bölümünden yeniden denetleyebilirsin."}</p>
        {release && <>
          <p className="updateVersions"><span>Mevcut sürüm <b translate="no">{info?.currentVersion}</b></span><span>Yeni sürüm <b translate="no">{release.version}</b></span></p>
          <p className="resourceHint">Güncellemeden sonra uygulama kapanıp yeniden açılır. Yerel verilerin ve ayarların korunur.</p>
          {release.notes && <details className="updateNotes"><summary>Sürüm notları</summary><p translate="no"><UserText>{release.notes}</UserText></p></details>}
        </>}
        {busy && <div role="status" className="updateProgress"><p>{status}</p><progress aria-label={translate("Güncelleme indirme ilerlemesi", language)} max={progress?.total || 1} value={progress?.downloaded}/>{progress && <small translate="no">{Math.floor(progress.downloaded / progress.total * 100)}%</small>}</div>}
        {!busy && otherTasks > 0 && <p role="status">Güncellemeden önce etkin işleri tamamla veya durdur.</p>}
        {error && <p className="updateError" role="alert">{translate(error, language)}</p>}
      </div>
      <div className="deliveryFoot">
        <button ref={dismiss} className="textButton" disabled={busy} onClick={() => setOpen(false)}>{release ? "Şimdi değil" : "Kapat"}</button>
        {release && <button className="primary" disabled={busy || otherTasks > 0 || checking} onClick={() => void install()}>Güncelle</button>}
      </div>
    </dialog>}
  </UpdateContext.Provider>;
}

export function UpdateSettings() {
  const updates = useContext(UpdateContext);
  const language = useContext(LanguageContext);
  if (!isTauri() || !updates) return null;
  const {info, status, checking, busy, check} = updates;
  return <section className="settingsSection">
    <h2>Uygulama güncellemeleri</h2>
    {info && <p>Mevcut sürüm <b translate="no">{info.currentVersion}</b></p>}
    <p className="resourceHint">Uygulama açılışta yeni sürümleri denetler ve güncellemeden önce onayını ister.</p>
    <button className="textButton" disabled={!info?.configured || checking || busy} onClick={check}>{checking ? "Denetleniyor…" : "Güncellemeleri denetle"}</button>
    <p role="status">{translate(status, language)}</p>
    {info?.lastResult?.ok && <p>Son güncelleme başarıyla uygulandı.</p>}
  </section>;
}
