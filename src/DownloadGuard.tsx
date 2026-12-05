import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { ShieldCheck, ShieldAlert, Shield, Download, File, X, ArrowUpRight, LoaderCircle, Check, Link2, KeyRound, RefreshCw, Trash2 } from "lucide-react";
import { navigateTask, taskControls } from "./task-control";
import { getLanguage } from "./i18n/language";
import { LanguageContext } from "./i18n/react";
import { UserText } from "./UserText";
import "./download-guard.css";

export type GuardItem = { id: string; name: string; size: number; phase: string; sha256: string; analysis: string; malicious: number; suspicious: number; checked: number; message: string; auto_checking: boolean; report_date: number; report_source: string };
type GuardStatus = { enabled: boolean; connected: boolean; key_set: boolean; items: GuardItem[]; settings_error?: string | null };
const empty: GuardStatus = { enabled: false, connected: false, key_set: false, items: [] };
const labels: Record<string, string> = { pending: "Karar bekliyor", fetching: "Dosya alınıyor", checking: "VirusTotal raporu aranıyor", uploading: "VirusTotal'e gönderiliyor", waiting: "Analiz bekleniyor", clean: "Sonuç temiz", risky: "Risk tespit edildi", inconclusive: "Sonuç kesin değil", error: "İşlem tamamlanamadı", saved: "Kaydedildi", cancelled: "İndirilmedi" };
const active = (phase: string) => ["fetching", "checking", "uploading", "waiting"].includes(phase);
const sizeLabel = (size: number) => size ? size < 1024 ** 2 ? (size / 1024).toFixed(1) + " KB" : (size / 1024 ** 2).toFixed(1) + " MB" : "Boyut henüz alınmadı";
type GuardContext = { status: GuardStatus; error: string; busy: boolean; configure: (enabled: boolean, key?: string) => Promise<boolean>; action: (id: string, action: string) => Promise<void>; select: (id: string) => void };
const Context = createContext<GuardContext>(null!);
const VirusTotalKeyContext = createContext<boolean | null>(null);
export const useVirusTotalKeyStatus = () => useContext(VirusTotalKeyContext);

export function DownloadGuardProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<GuardStatus>(empty), [error, setError] = useState(""), [busy, setBusy] = useState(false), [selected, setSelected] = useState("");
  const [keyConfigured, setKeyConfigured] = useState<boolean | null>(null);
  const latest = useRef(status), working = useRef(false), seen = useRef(new Set<string>());
  const mounted = useRef(true);
  latest.current = status;
  function receive(next: GuardStatus) {
    if (!mounted.current) return;
    setStatus(next); latest.current = next;
    setKeyConfigured(next.settings_error || typeof next.key_set !== "boolean" ? null : next.key_set);
    for (const item of [...next.items].reverse()) {
      const signature = item.id + ":" + item.phase;
      if (["pending", "clean", "risky", "inconclusive", "error"].includes(item.phase) && !seen.current.has(signature)) {
        seen.current.add(signature); setSelected(item.id);
      }
    }
  }
  async function configure(enabled: boolean, apiKey?: string) {
    if (working.current) return false;
    working.current = true; setBusy(true); setError("");
    try { receive(await invoke<GuardStatus>("download_guard_configure", { enabled, apiKey: apiKey ?? null })); return true; }
    catch (e) { setError(e instanceof Error ? e.message : String(e)); return false; }
    finally { working.current = false; setBusy(false); }
  }
  async function action(id: string, operation: string) {
    if (working.current) return;
    working.current = true; setBusy(true); setError("");
    const item = latest.current.items.find(x => x.id === id);
    const finish = taskControls.begin({ key: "download-guard:" + id, title: "İndirme koruması", detail: item?.name || "Discord dosyası", route: { page: "İndirme koruması" } });
    try {
      receive(await invoke<GuardStatus>("download_guard_action", { id, action: operation, language: getLanguage() }));
      if (["cancel", "remove"].includes(operation)) setSelected("");
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    finally { finish(); working.current = false; if (mounted.current) setBusy(false); }
  }
  useEffect(() => {
    mounted.current = true;
    if (!isTauri()) return;
    let stopped = false, timer: ReturnType<typeof setTimeout>;
    async function refresh() {
      try {
        const next = await invoke<GuardStatus>("download_guard_status");
        if (!stopped) receive(next);
      } catch (e) { if (!stopped) setError(e instanceof Error ? e.message : String(e)); }
    }
    async function tick() {
      await refresh();
      if (!stopped) timer = setTimeout(() => void tick(), 1000);
    }
    const wake = () => { if (!document.hidden) void refresh(); };
    window.addEventListener("focus", wake);
    document.addEventListener("visibilitychange", wake);
    void tick();
    return () => { stopped = true; mounted.current = false; clearTimeout(timer); window.removeEventListener("focus", wake); document.removeEventListener("visibilitychange", wake); };
  }, []);
  const item = status.items.find(x => x.id === selected);
  return <Context.Provider value={{ status, error, busy, configure, action, select: setSelected }}>
    <VirusTotalKeyContext.Provider value={keyConfigured}>{children}</VirusTotalKeyContext.Provider>
    <GuardDialog item={item} onClose={() => setSelected("")} />
  </Context.Provider>;
}

function ResultIcon({ phase, size = 24 }: { phase: string; size?: number }) {
  return active(phase) ? <LoaderCircle size={size} className="guardSpinner" /> : phase === "risky" || phase === "inconclusive" || phase === "error" ? <ShieldAlert size={size} /> : phase === "clean" || phase === "saved" ? <ShieldCheck size={size} /> : <Shield size={size} />;
}
function GuardActions({ item }: { item: GuardItem }) {
  const { busy, status, action } = useContext(Context);
  if (["saved", "cancelled"].includes(item.phase)) return <button className="guardSecondary" disabled={busy} onClick={() => void action(item.id, "remove")}><Trash2 size={16} />Kaydı kaldır</button>;
  const scanning = active(item.phase);
  return <div className="guardActions">
    {item.phase === "waiting" || item.phase === "error" && item.analysis ? <button className="guardSecondary" disabled={busy} onClick={() => void action(item.id, "poll")}><RefreshCw size={16} />Sonucu kontrol et</button> : !["clean", "risky", "inconclusive"].includes(item.phase) && <button className="guardPrimary" disabled={busy || scanning || !status.key_set} onClick={() => void action(item.id, "scan")}><ShieldCheck size={17} />VirusTotal'de tara</button>}
    {!scanning && <button className={item.phase === "clean" ? "guardPrimary" : "guardSecondary"} disabled={busy} onClick={() => void action(item.id, "save")}><Download size={17} />{["risky", "inconclusive"].includes(item.phase) ? "Yine de indir" : item.phase === "clean" ? "Dosyayı indir" : "Direkt indir"}</button>}
    <button className={["risky", "inconclusive"].includes(item.phase) ? "guardPrimary" : "guardQuiet"} disabled={busy} onClick={() => void action(item.id, "cancel")}>İndirme</button>
  </div>;
}
function GuardDialog({ item, onClose }: { item?: GuardItem; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const { status, busy, error } = useContext(Context);
  const language = useContext(LanguageContext);
  useEffect(() => { if (item && !dialog.current?.open) dialog.current?.showModal(); if (!item) dialog.current?.close(); }, [item?.id]);
  return <dialog ref={dialog} className="guardDialog" aria-labelledby="guard-dialog-title" onCancel={onClose}>
    {item && <div className="guardDialogBody">
      <button className="guardClose" aria-label="Pencereyi kapat" onClick={onClose}><X size={19} /></button>
      <div className={"guardEmblem " + item.phase}><ResultIcon phase={item.phase} size={32} /></div>
      <h2 id="guard-dialog-title">{item.phase === "pending" ? "Bir Discord indirmesi yakalandı." : labels[item.phase]}</h2>
      <p>{item.phase === "pending" ? "Dosyayı kaydetmeden önce nasıl devam etmek istersin?" : item.phase === "clean" ? "VirusTotal raporunda tehdit tespit edilmedi. Dosya henüz kaydedilmedi." : item.phase === "risky" ? "Bu dosyada zararlı veya şüpheli bulgular var. İndirmemenizi öneririz." : item.phase === "inconclusive" ? "Bazı motorlar dosyayı inceleyemedi. Bu sonuç dosyanın temiz olduğunu doğrulamaz." : item.phase === "saved" ? "Dosya seçtiğin konuma kaydedildi." : item.phase === "waiting" ? item.auto_checking ? "Dosya gönderildi. Sonuç arka planda dakikada bir kontrol ediliyor; uygulama küçültülse de takip devam eder." : "Otomatik kontroller tamamlandı. Sonucu kontrol et ile yeniden sorgulayabilirsin." : active(item.phase) ? "Dosya yalnız geçici alanda tutuluyor. Pencereyi kapatsan da işlem devam eder." : item.message || "Dosya indirilmedi."}</p>
      <div className="guardFile"><File size={24} /><div><strong dir="auto"><UserText>{item.name}</UserText></strong><span>Discord dosya eki · {sizeLabel(item.size)}</span></div></div>
      {item.checked > 0 && ["clean", "risky", "inconclusive"].includes(item.phase) && <div className="guardScores"><span><b>{item.malicious + item.suspicious}</b>{language === "en" && item.malicious + item.suspicious === 1 ? " detection" : " riskli bulgu"}</span><span><b>{item.checked}</b>{language === "en" && item.checked === 1 ? " engine result" : " motor sonucu"}</span></div>}
      {item.sha256 && <details className="guardHash"><summary>Dosya parmak izi ve rapor</summary><code>{item.sha256}</code><a href={"https://www.virustotal.com/gui/file/" + item.sha256} target="_blank" rel="noreferrer">VirusTotal raporunu aç <ArrowUpRight size={13} /></a></details>}
      {item.report_source === "file" && <p className="guardHint">Dosyanın mevcut VirusTotal raporu kullanıldı.{item.report_date > 0 && <> Rapor tarihi: {new Date(item.report_date * 1000).toLocaleString(language === "en" ? "en-US" : "tr-TR")}.</>}</p>}
      {item.phase === "waiting" && item.message && <p className="guardError" role="status">{item.message}</p>}
      {!status.key_set && item.phase === "pending" && <p className="guardHint">Tarama için önce İndirme koruması ekranında API anahtarını ekle. <button onClick={() => { onClose(); navigateTask({ page: "İndirme koruması" }); }}>Ayarları aç</button></p>}
      {item.phase === "pending" && status.key_set && <p className="guardHint">Tarama, dosyanın VirusTotal'e yüklenmesine izin verir. Dosya VirusTotal ve güvenlik ortaklarıyla paylaşılabilir.</p>}
      {item.phase === "clean" && <p className="guardHint">Tehdit bulunmaması kesin güvenlik garantisi değildir.</p>}
      {(error || status.settings_error) && <p role="alert" className="guardError">{error || status.settings_error}</p>}
      <GuardActions item={item} />
      {busy && <p className="guardHint" role="status">İşlem sürüyor…</p>}
    </div>}
  </dialog>;
}

export function DownloadGuardStudio({ focusKey = false }: { focusKey?: boolean }) {
  const { status, error, busy, configure, select } = useContext(Context);
  const language = useContext(LanguageContext);
  const [key, setKey] = useState(""), [saved, setSaved] = useState(false);
  const native = isTauri();
  useEffect(() => {
    if (!focusKey) return;
    const frame = requestAnimationFrame(() => {
      const field = document.getElementById("guard-api-key");
      field?.scrollIntoView({ block: "center" });
      field?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [focusKey]);
  const queued = status.items.filter(x => !["saved", "cancelled"].includes(x.phase));
  return <section className="guardStudio">
    <div className="guardHeading"><div><h1>İndirme koruması</h1><p>Discord dosyaları için son karar sende.</p></div><span className={"guardConnection " + (status.enabled && status.connected ? "on" : "")}><span />{status.enabled ? status.connected ? "Discord bağlı" : "Eklenti bekleniyor" : "Koruma kapalı"}</span></div>
    <section className="guardOverview" aria-labelledby="guard-overview-title">
      <div className="guardOverviewSymbol"><ShieldCheck size={44} strokeWidth={1.25} /></div>
      <div><h2 id="guard-overview-title">Önce incele.<br />Sonra indir.</h2><p>Bir Discord dosyasına tıkladığında indirmeyi beklet. VirusTotal ile tara veya doğrudan kaydet.</p></div>
      <button role="switch" aria-checked={status.enabled} aria-label="Discord indirme koruması" className="guardSwitch" disabled={busy || !native} onClick={() => void configure(!status.enabled)}><span /></button>
    </section>
    {!native && <p role="status" className="guardError">İndirmeleri yakalamak için Windows uygulamasını kullan. Tarayıcı önizlemesinde koruma başlatılamaz.</p>}
    <div className="guardSetup">
      <section aria-labelledby="guard-connection-title"><div className="guardSectionTitle"><Link2 size={18} /><h2 id="guard-connection-title">Discord bağlantısı</h2></div><p>Vencord veya Equicord'da güncel DiscordAsistanLogin eklentisi etkin olmalı. Uygulama açıkken Discord dosya eklerini yakalar.</p><button className="guardTextLink" onClick={() => navigateTask({ page: "Vencord Studio" })}>Eklentiyi kur veya güncelle <ArrowUpRight size={15} /></button><small>Normal Discord kurulumu ve tarayıcıdaki Discord için yakalama etkin değildir.</small></section>
      <section aria-labelledby="guard-key-title"><div className="guardSectionTitle"><KeyRound size={18} /><h2 id="guard-key-title">VirusTotal API anahtarı</h2>{status.key_set && <Check size={16} />}</div><form onSubmit={e => { e.preventDefault(); void configure(status.enabled, key.trim()).then(ok => { if (ok) { setKey(""); setSaved(true); } }); }}><label htmlFor="guard-api-key">Kişisel API anahtarın</label><div className="guardKeyField"><input id="guard-api-key" type="password" autoComplete="off" spellCheck={false} value={key} onChange={e => { setKey(e.target.value); setSaved(false); }} placeholder={status.key_set ? "API anahtarı kayıtlı" : "64 karakterli API anahtarı"} /><button className="guardSecondary" disabled={busy || !native || !key.trim()}>Kaydet</button></div></form><small>{saved ? "API anahtarı kaydedildi. " : ""}Anahtar bu Windows hesabında şifreli olarak saklanır.</small><a className="guardTextLink" href="https://www.virustotal.com/gui/my-apikey" target="_blank" rel="noreferrer">API anahtarımı bul <ArrowUpRight size={14} /></a></section>
    </div>
    {(error || status.settings_error) && <p role="alert" className="guardError">{error || status.settings_error}</p>}
    <div className="guardQueueHeading"><h2>İndirme kuyruğu</h2><span>{queued.length}{language === "en" && queued.length === 1 ? " pending file" : " bekleyen dosya"}</span></div>
    {status.items.length ? <div className="guardQueue">{status.items.map(item => <button className="guardQueueRow" key={item.id} onClick={() => select(item.id)}><span className={"guardRowIcon " + item.phase}><ResultIcon phase={item.phase} size={21} /></span><span><strong dir="auto"><UserText>{item.name}</UserText></strong><small>{sizeLabel(item.size)}</small></span><span className={"guardPhase " + item.phase}>{labels[item.phase] || item.phase}</span><ArrowUpRight size={17} /></button>)}</div> : <div className="guardEmpty"><Download size={27} strokeWidth={1.4} /><h3>İlk dosyan burada görünecek.</h3><p>Korumayı açıp Discord'dan bir dosya indir.<br />Devam etmeden önce sana soracağız.</p></div>}
    <details className="guardNotes"><summary>Dosyalar nasıl kontrol ediliyor?</summary><p>Dosya önce uygulamanın geçici alanına alınır, çalıştırılmaz. Tarama seçilirse VirusTotal'e yüklenir; indirme kararına kadar seçtiğin klasöre kaydedilmez. İndirme iptal edildiğinde geçici kopya silinir. Uygulama kapanınca koruma durur.</p><p>Tarama ve doğrudan indirme sınırı 650 MB. VirusTotal kotası dolduğunda veya analiz tamamlanamadığında sonuç temiz kabul edilmez. Yalnız Discord CDN dosya ekleri yakalanır; diğer sitelerin bağlantıları kapsam dışındadır.</p><p>Dosyaların VirusTotal ve güvenlik ortaklarıyla paylaşılabileceğini dikkate al. Gizli dosyaları tarama hizmetine göndermeden önce değerlendir.</p></details>
  </section>;
}
