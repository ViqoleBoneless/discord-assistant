import {getLocale} from "./i18n/language";
import { UserText } from "./UserText";
import {CloseGuard} from "./CloseGuard";
import { DownloadGuardProvider, DownloadGuardStudio, useVirusTotalKeyStatus } from "./DownloadGuard";
import { invoke as invokeNative, isTauri } from "@tauri-apps/api/core";
import { installExternalLinks } from "./external-links";
import {UpdateProvider} from "./UpdateCenter";
import {TemplateLibrary} from "./TemplateLibrary";
import { PanelState } from "./PanelState";
import {maintainRetention} from "./ArchiveTools";
import { ArchiveAnalytics } from "./ArchiveAnalytics";
import {
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  useMemo,
  useContext,
} from "react";
import { createRoot } from "react-dom/client";
import { LanguageProvider, LanguageContext } from "./i18n/react";
import { initializeLanguage } from "./i18n/language";
import { LanguageSwitch } from "./LanguageSwitch";
import { run as invoke } from "./store";
import { WebhookStudio } from "./WebhookStudio";
import { DiscordWorkspace, type WorkspaceSession } from "./DiscordWorkspace";
import { Avatar } from "./Pickers";
import { discordView, isDiscordPage, routePage } from "./navigation";
import { summary, type CleanJob } from "./MessageCleaner";
import type { OperationJob } from "./OperationDialog";
import { loadJobs, jobKey } from "./jobs";
import { TaskCenter } from "./TaskCenter";
import {
  historyRoute,
  taskControls,
  navigateTask,
  validRoute,
  type TaskRoute,
} from "./task-control";
import { downloadHtml } from "./archive-export";
import { downloadJson } from "./discord";
import { Assistant } from "./Assistant";
import { RichPresence } from "./RichPresence";
import { BackupLibrary } from "./BackupLibrary";
import { backupStore } from "./backup-store";
import type { BackupJob } from "./backups";
import {TextStudio} from "./TextStudio";
import "./new-tools.css";
import { VencordStudio } from "./VencordStudio";
import "./tools.css";
import type { Message as DiscordMessage } from "./discord";
import type { Receipt } from "./DeliveryDialog";
import { deliveryText } from "./delivery";
import {
  Archive,
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  Check,
  ChevronRight,
  Clock3,
  FileText,
  FolderInput,
  Grid2X2,
  HardDrive,
  Layers3,
  Menu,
  Search,
  Webhook,
  Server,
  Sparkles,
  Radio,
  Palette,
  MessageSquare,
  LogOut,
  Copy,
  Users,
  Shield,
  ShieldAlert,
  Smile,
  Images,
  X,
} from "lucide-react";
import "./style.css";
import "./settings.css";
import { Settings, CommandPalette, usePreferences } from "./Settings";
import { WorkspaceNav } from "./WorkspaceNav";
import { toolDescriptions, toolGroup, toolLabel } from "./tool-directory";
import "./studio.css";

type Entry = { id: string; name: string; count: number; imported: number; error?: string };
type Message = { author: string; text: string; date: string };
type Book = { entry: Entry; messages: Message[] };
const pages = [
  "Genel bakış",
  "Kütüphane",
  "Metin & Markdown Stüdyosu",
  "Toplu DM",
  "Sunucu çıkıcı",
  "Kopyalayıcı",
  "Konuşmalar",
  "Dm Temizleyici",
  "Sunucu Yönetimi",
  "Embed çıkarıcı",
  "Emojiler",
  "Profil & ID",
  "Sunucu medyası",
  "Güvenlik",
  "İndirme koruması",
  "Anti Beast",
  "Webhook Studio",
  "AI Asistan",
  "Rich Presence",
  "Vencord Studio",
  "İşlem merkezi",
  "Ayarlar",
] as const;
type Page = (typeof pages)[number];
const icons = [
  Grid2X2,
  Archive,
  FileText,
  MessageSquare,
  LogOut,
  Copy,
  MessageSquare,
  Users,
  Users,
  FileText,
  Smile,
  Search,
  Images,
  Shield,
  Shield,
  ShieldAlert,
  Webhook,
  Sparkles,
  Radio,
  Palette,
  Clock3,
  Palette,
];
const date = (value: number) =>
  new Date(value).toLocaleDateString(getLocale(), {
    day: "numeric",
    month: "long",
  });
const number = (value: number) => value.toLocaleString(getLocale());
const fold = (value: string) => value.toLocaleLowerCase("tr-TR");

function Sculpture() {
  return (
    <svg className="sculpture" viewBox="0 0 400 245" aria-hidden="true">
      <defs>
        <linearGradient id="face" x2="1" y2="1">
          <stop stopColor="#ffb18a" />
          <stop offset=".48" stopColor="#ed6e45" />
          <stop offset="1" stopColor="#b44027" />
        </linearGradient>
        <pattern id="lines" width="6" height="6" patternUnits="userSpaceOnUse">
          <path d="M0 6L6 0" stroke="#fce6da" opacity=".19" />
        </pattern>
      </defs>
      {[2, 1, 0].map((i) => (
        <g
          key={i}
          className="plate"
          style={{ transform: "translateY(" + i * 23 + "px)" }}
        >
          <path
            d="M34 104L197 34 361 95 199 173Z"
            fill={i ? "#905744" : "url(#face)"}
          />
          <path
            d="M34 104L199 173 361 95V102L199 182 34 112Z"
            fill={i ? "#503d36" : "#ab492e"}
          />
          <path
            d="M34 104L197 34 361 95 199 173Z"
            fill="url(#lines)"
            stroke="#ecab86"
            strokeWidth=".8"
          />
          {i === 0 && (
            <g transform="matrix(.94 .37 -.9 .41 203 65)" fill="#ffe4d5">
              <path
                fillRule="evenodd"
                d="M0 0H51Q81 0 81 29T51 59H0ZM17 13V46H49Q64 46 64 29T49 13Z"
              />
              <path d="M12 53L40 5H51L26 53Z" />
            </g>
          )}
        </g>
      ))}
    </svg>
  );
}
function App() {
  useEffect(() => installExternalLinks(message => window.dispatchEvent(new CustomEvent("studio-file-save", { detail: message }))), []);
  useContext(LanguageContext);
  const { preferences, setPreferences } = usePreferences();
  const [palette, setPalette] = useState(false);
  const [localMode, setLocalMode] = useState(false);
  const localModeRef = useRef(false);
  localModeRef.current = localMode;
  function openLocal() {
    localModeRef.current = true;
    setLocalMode(true);
    go("Genel bakış");
  }
  const [aiSession, setAiSession] = useState<WorkspaceSession | null>(null),
    [agentBusy, setAgentBusy] = useState(false);
  const liveTasks = useSyncExternalStore(
    taskControls.subscribe,
    taskControls.snapshot,
  );
  const [page, setPage] = useState<Page>("Genel bakış");
  const pageRef = useRef<Page>(page);
  pageRef.current = page;
  const [taskRoute, setTaskRoute] = useState<
    (TaskRoute & { at: number }) | null
  >(null);
  const [openedWebhook, setOpenedWebhook] = useState(false);
  const [guardKeyFocus, setGuardKeyFocus] = useState(false);
  const [vencordSetupRequest, setVencordSetupRequest] = useState(0);
  const [workspaceBusy, setWorkspaceBusy] = useState(false);
  const [logoutSignal, setLogoutSignal] = useState(0);
  const sessionRef = useRef<WorkspaceSession | null>(null);
  const scopeRef = useRef("Konuşmalar");
  const workspaceBusyRef = useRef(false);
  workspaceBusyRef.current = workspaceBusy || agentBusy;
  function handleSession(session: WorkspaceSession | null) {
    const previous = sessionRef.current;
    const ended = previous && !session;
    sessionRef.current = session;
    setAiSession(session);
    if (session) {
      localModeRef.current = false;
      setLocalMode(false);
      if (previous?.actor !== session.actor) {
        go("Genel bakış");
        focusContent();
      }
    }
    if (ended) {
      request.current++;
      setPage("Genel bakış");
      setTaskRoute(null);
      scopeRef.current = "Konuşmalar";
      setOpenedWebhook(false);
      setOpenedAssistant(false);
      setOpenedPresence(false);
      setOpenedVencord(false);
      setLegacyOpen(false);
      setBook(null);
      setPreview(null);
      setInitialBackup("");
      setQuery("");
      setPerson("");
      setFrom("");
      setTo("");
      setNotice("");
    }
  }
  const [openedAssistant, setOpenedAssistant] = useState(false);
  const [openedPresence, setOpenedPresence] = useState(false);
  const [openedVencord, setOpenedVencord] = useState(false);
  const [legacyOpen, setLegacyOpen] = useState(false);
  const [deliveries, setDeliveries] = useState<Receipt[]>([]);
  const [cleanJobs, setCleanJobs] = useState<CleanJob[]>([]);
  const [operationJobs, setOperationJobs] = useState<OperationJob[]>(() => {
    try {
      return loadJobs(localStorage.getItem(jobKey));
    } catch {
      return [];
    }
  });
  const [entries, setEntries] = useState<Entry[]>([]);
  const [libraryState, setLibraryState] = useState<"loading" | "ready" | "error">("loading");
  const [preview, setPreview] = useState<{ entry: Entry; state: "loading" | "error"; saved: boolean } | null>(null);
  const [recentBackup, setRecentBackup] = useState<BackupJob | null>(null);
  const virusTotalKey = useVirusTotalKeyStatus();
  const [clientSetup, setClientSetup] = useState<"checking" | "setup" | "resolved">("checking");
  const [initialBackup, setInitialBackup] = useState("");
  const [archiveKind,setArchiveKind]=useState<"messages"|"templates">("messages");
  const [book, setBook] = useState<Book | null>(null);
  const [query, setQuery] = useState("");
  const [person, setPerson] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNoticeState] = useState<{ text: string; temporary: boolean } | null>(null);
  function setNotice(text: string, temporary = false) {
    setNoticeState(text ? { text, temporary } : null);
  }
  useEffect(() => {
    if (!notice?.temporary) return;
    const timeout = window.setTimeout(() => setNoticeState(null), 5000);
    return () => window.clearTimeout(timeout);
  }, [notice]);
  useEffect(()=>{const work=()=>void maintainRetention().catch(e=>console.warn("Depo bakımı tamamlanamadı",String(e)));const timeout=setTimeout(work,10000),timer=setInterval(work,300000);return()=>{clearTimeout(timeout);clearInterval(timer);};},[]);
  useEffect(() => {
    const saved = (event: Event) => setNotice(String((event as CustomEvent).detail));
    window.addEventListener("studio-file-save", saved);
    return () => window.removeEventListener("studio-file-save", saved);
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(jobKey, JSON.stringify(operationJobs));
    } catch {
      setNotice("İşlem geçmişi bu cihazda kaydedilemedi.");
    }
  }, [operationJobs]);
  const [menu, setMenu] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const main = useRef<HTMLElement>(null);
  const request = useRef(0);
  const libraryRequest = useRef(0);
  const importing = useRef(false);
  const [limit, setLimit] = useState(60);
  async function refresh() {
    const id = ++libraryRequest.current;
    setLibraryState("loading");
    try {
      const rows = await invoke<Entry[]>("library");
      if (id === libraryRequest.current) {
        setEntries(rows);
        setLibraryState("ready");
      }
    } catch {
      if (id === libraryRequest.current) setLibraryState("error");
    }
  }
  useEffect(() => {
    void refresh();
  }, []);
  useEffect(() => {
    if (page !== "Genel bakış") return;
    let active = true;
    void backupStore.listAll().then(rows => {
      if (active) setRecentBackup(rows[0] ?? null);
    }).catch(() => {
      if (active) setRecentBackup(null);
    });
    return () => { active = false; };
  }, [page]);
  const workspaceOpen = !!aiSession || localMode;
  useEffect(() => {
    if (!workspaceOpen || page !== "Genel bakış" || !isTauri()) return;
    let sequence = 0;
    async function refreshClients() {
      const id = ++sequence;
      try {
        const clients = await invokeNative<{ installed: boolean; modification: string }[]>("source_clients");
        if (id !== sequence) return;
        const installed = clients.filter(client => client.installed);
        setClientSetup(installed.length > 0 && installed.every(client => client.modification === "Tespit edilmedi") ? "setup" : "resolved");
      } catch {
        if (id === sequence) setClientSetup("resolved");
      }
    }
    void refreshClients();
    window.addEventListener("focus", refreshClients);
    return () => {
      sequence++;
      window.removeEventListener("focus", refreshClients);
    };
  }, [workspaceOpen, page]);
  const overviewSetup = clientSetup === "setup" ? "vencord" :
    clientSetup !== "checking" && virusTotalKey === false ? "guard" : null;
  function go(next: Page, route?: TaskRoute) {
    if (!sessionRef.current && !localModeRef.current) return false;
    if (!sessionRef.current && isDiscordPage(next)) {
      setNotice("Bu araç için Discord hesabını bağla. Sol menüden giriş ekranını açabilirsin.");
      return false;
    }
    if (
      isDiscordPage(next) &&
      workspaceBusyRef.current &&
      scopeRef.current !== discordView(next)
    ) {
      setNotice(
        "Araç değiştirmeden önce etkin Discord işlemini durdur veya bitmesini bekle.",
      );
      return false;
    }
    if (isDiscordPage(next)) {
      scopeRef.current = discordView(next);
      setTaskRoute({
        page: "Discord",
        view: discordView(next) as TaskRoute["view"],
        ...route,
        at: performance.now(),
      });
    }
    request.current++;
    if (next === "Webhook Studio") setOpenedWebhook(true);
    if (next === "AI Asistan") setOpenedAssistant(true);
    if (next === "Rich Presence") setOpenedPresence(true);
    if (next === "Vencord Studio") setOpenedVencord(true);

    pageRef.current = next;
    setPage(next);
    setGuardKeyFocus(false);
    setBook(null);
    setPreview(null);
    setInitialBackup("");
    setQuery("");
    setPerson("");
    setFrom("");
    setTo("");
    setLimit(60);
    setMenu(false);
    requestAnimationFrame(() => window.scrollTo(0, 0));
    return true;
  }
  function find() {
    if (pageRef.current !== "Kütüphane" && !go("Kütüphane")) return;
    setArchiveKind("messages");
    setLegacyOpen(true);
    requestAnimationFrame(() => search.current?.focus());
  }
  useEffect(() => {
    const navigate = (e: Event) => {
      const route = (e as CustomEvent).detail;
      if (!validRoute(route)) return;
      const target = routePage(route.page, route.view) as Page;
      if(target === "Kütüphane") { setArchiveKind(route.view === "Sunucu şablonları" ? "templates" : "messages"); setLegacyOpen(route.page === "Arşivler"); }
      if (pages.includes(target)) go(target, route);
    };
    window.addEventListener("studio-task-navigation", navigate);
    return () => window.removeEventListener("studio-task-navigation", navigate);
  }, []);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (document.querySelector("dialog[open]")) return;
      if (e.ctrlKey && e.key.toLowerCase() === "k") {
        e.preventDefault();
        if (sessionRef.current || localModeRef.current) setPalette(true);
      }
      if (e.ctrlKey && e.key.toLowerCase() === "f") {
        e.preventDefault();
        find();
      }
      if (e.key === "Escape") {
        setMenu(false);
        setNotice("");
      }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);
  async function read(entry: Entry, saved = false) {
    if (!go("Kütüphane")) return;
    setArchiveKind("messages");
    setLegacyOpen(true);
    const seq = request.current;
    setPreview({ entry, state: "loading", saved });
    focusContent();
    try {
      const data = await invoke<Book>("open_archive", { id: entry.id });
      if (seq !== request.current) return;
      setBook(data);
      setPreview(null);
      if (saved) setNotice("Arşiv kütüphaneye eklendi.", true);
    } catch {
      if (seq === request.current) setPreview({ entry, state: "error", saved });
    }
  }
  async function ingest(file?: File) {
    if (!file || busy || importing.current) return;
    importing.current = true;
    const seq = request.current;
    setNotice("");
    setBusy(true);
    try {
      if (file.size > 16 * 1024 * 1024)
        throw new Error("En fazla 16 MB büyüklüğünde bir yedek seç.");
      const entry = await invoke<Entry>("import_backup", {
        name: file.name,
        raw: await file.text(),
      });
      setEntries(rows => [entry, ...rows.filter(row => row.id !== entry.id)]);
      void refresh();
      if (seq === request.current) void read(entry, true);
      else setNotice("Arşiv kütüphaneye eklendi.", true);
    } catch (e) {
      setNotice(String(e));
    } finally {
      importing.current = false;
      setBusy(false);
    }
  }
  const filtered = entries.filter((e) => fold(e.name).includes(fold(query)));
  const latestArchive = entries.find(entry => !entry.error);
  const latestBackup = recentBackup && recentBackup.created >= (latestArchive?.imported ?? 0) ? recentBackup : null;
  const recentName = latestBackup?.guild.name ?? latestArchive?.name;
  const recentCount = latestBackup ? latestBackup.channels.reduce((total, channel) => total + channel.messages, 0) : latestArchive?.count;
  function openLatest() {
    if (latestBackup) {
      if (go("Kütüphane")) {
        setArchiveKind("messages");
        setLegacyOpen(false);
        setInitialBackup(latestBackup.id);
        focusContent();
      }
    } else if (latestArchive) {
      void read(latestArchive);
    }
  }
  function focusContent() {
    requestAnimationFrame(() => main.current?.focus({ preventScroll: true }));
  }
  async function capture(name: string, rows: DiscordMessage[]) {
    await invoke<Entry>("import_backup", { name, raw: JSON.stringify(rows) });
    await refresh();
  }
  const hits =
    book?.messages.filter(
      (m) =>
        fold(m.author + " " + m.text).includes(fold(query)) &&
        fold(m.author).includes(fold(person)) &&
        (!from || m.date.slice(0, 10) >= from) &&
        (!to || m.date.slice(0, 10) <= to),
    ) ?? [];
  const button = (
    <button
      className="primary"
      disabled={busy}
      onClick={() => input.current?.click()}
    >
      <FolderInput size={17} />
      {busy ? "İçe aktarılıyor…" : "Yedek içe aktar"}
    </button>
  );
  const analyticsMessages = useMemo(
    () =>
      book?.messages.map((m, i) => ({
        id: String(i + 1),
        content: m.text,
        timestamp: m.date,
        author: { id: m.author, username: m.author },
      })) || [],
    [book],
  );
  function rows(list: Entry[]) {
    return list.map((e) => (
      <button className="record" key={e.id} onClick={() => void read(e)}>
        <span className="fileIcon">
          <FileText />
        </span>
        <span className="recordText">
          <strong><UserText>{e.name}</UserText></strong>
          <small>{e.error || number(e.count) + " mesaj"}</small>
        </span>
        <time>{date(e.imported)}</time>
        <ChevronRight size={16} />
      </button>
    ));
  }
  const availablePages = localMode ? pages.filter((p) => !isDiscordPage(p)) : pages;
  const account = aiSession?.user;
  const accountName = account?.global_name || account?.username;
  return (
    <div className={workspaceOpen ? "app" : "app loginGate"}>
      <input
        ref={input}
        type="file"
        hidden
        accept=".json,application/json"
        onChange={(e) => {
          const f = e.currentTarget.files?.[0];
          e.currentTarget.value = "";
          void ingest(f);
        }}
      />
      {workspaceOpen && (
        <aside id="workspace-navigation" className={menu ? "sidebar open" : "sidebar"}>
          <div className="brand">
            <img src="/mark.png" alt="" />
            <div>
              DiscordAsistan
            </div>
          </div>
          <WorkspaceNav page={page} drawerOpen={menu} onSearch={() => setPalette(true)} renderPage={(name) => {
              const p = name as Page;
              const i = pages.indexOf(p);
              const Icon = icons[i];
              return (
                  <button
                    key={p}
                    data-tool={p}
                    className={p === page ? "selected" : ""}
                    aria-current={p === page ? "page" : undefined}
                    disabled={
                      (localMode && isDiscordPage(p)) ||
                      (isDiscordPage(p) &&
                        (workspaceBusy || agentBusy) &&
                        scopeRef.current !== discordView(p))
                    }
                    title={localMode && isDiscordPage(p) ? "Discord hesabı gerektirir" : toolDescriptions[p]}
                    onClick={() => go(p)}
                  >
                    <Icon size={18} />
                    <span>{toolLabel(p)}</span>
                  </button>
              );
            }} />
          <button
            className="sessionExit"
            disabled={
              workspaceBusy || agentBusy || liveTasks.length > 0 || busy
            }
            onClick={() => {
              if (localMode) {
                localModeRef.current = false;
                setLocalMode(false);
                setPalette(false);
                setMenu(false);
                setNotice("");
              } else setLogoutSignal((n) => n + 1);
            }}
          >
            {localMode ? "Discord hesabını bağla" : "Hesap değiştir / Çıkış yap"}
          </button>
          <div className="local">
            {account ? (
              <>
                <Avatar item={account} kind="user" />
                <div className="sidebarAccount" translate="no">
                  <strong title={accountName} dir="auto">{accountName}</strong>
                  {accountName !== account.username && (
                    <small title={`@${account.username}`} dir="auto">@{account.username}</small>
                  )}
                </div>
              </>
            ) : (
              <>
                <HardDrive size={19} aria-hidden="true" />
                <span>Hesap bağlı değil</span>
              </>
            )}
          </div>
        </aside>
      )}
      {workspaceOpen && menu && (
        <button className="menuBackdrop" aria-label="Menüyü kapat" onClick={() => setMenu(false)} />
      )}
      <CloseGuard/><main ref={main} tabIndex={-1}>
        {workspaceOpen && (
          <header>
            <button
              className="hamb"
              aria-label="Menü"
              aria-expanded={menu}
              aria-controls="workspace-navigation"
              onClick={() => setMenu(!menu)}
            >
              <Menu />
            </button>
            <span>{toolGroup(page)}</span>
            <ChevronRight size={14} />
            <b>{toolLabel(page)}</b>
            <button className="quick" onClick={() => setPalette(true)}>
              <Search size={15} />
              Araç bul <kbd>Ctrl K</kbd>
            </button>
            <LanguageSwitch />
          </header>
        )}
        {workspaceOpen && page === "Ayarlar" && (
          <div className="content">
            <Settings value={preferences} onChange={setPreferences} />
          </div>
        )}
        {workspaceOpen && page === "İndirme koruması" && <div className="content"><DownloadGuardStudio focusKey={guardKeyFocus} /></div>}
        {workspaceOpen && (
          <CommandPalette
            open={palette}
            onClose={() => setPalette(false)}
            pages={availablePages}
            onNavigate={(p) => {
              if (go(routePage(p) as Page)) focusContent();
            }}
          />
        )}
        {workspaceOpen && openedWebhook && (
          <div hidden={page !== "Webhook Studio"} className="content">
            <WebhookStudio
              onReceipt={(r) => {
                setDeliveries((history) => [r, ...history].slice(0, 100));
                const job: OperationJob = {
                  key: "delivery:" + r.key,
                  at: r.at,
                  title: "Webhook gönderimi",
                  detail: "Webhook " + r.webhook,
                  outcome: r.outcome.kind === "sent" ? "completed" : "failed",
                  message: deliveryText(r.outcome),
                };
                setOperationJobs((old) =>
                  [job, ...old.filter((j) => j.key !== job.key)].slice(0, 100),
                );
              }}
            />
          </div>
        )}
        {
          <div
            hidden={localMode || (!!aiSession && !isDiscordPage(page))}
            className={workspaceOpen ? "content" : "content loginHost"}
          >
            <DiscordWorkspace
              onSession={handleSession}
              onLocal={openLocal}
              onBusyChange={setWorkspaceBusy}
              logoutSignal={logoutSignal}
              externalBusy={agentBusy}
              logoutBlocked={liveTasks.length > 0 || busy}
              taskRoute={taskRoute?.page === "Discord" ? taskRoute : null}
              onOperationJob={(j) =>
                setOperationJobs((old) =>
                  [j, ...old.filter((x) => x.key !== j.key)].slice(0, 100),
                )
              }
              onArchive={capture}
              onJob={(j) => {
                setCleanJobs((old) =>
                  [j, ...old.filter((x) => x.key !== j.key)].slice(0, 100),
                );
                const job: OperationJob = {
                  key: "clean:" + j.key,
                  at: j.at,
                  title: j.route?.view === "Anti Beast" ? "Anti Beast" : "Mesaj temizleyici",
                  detail: j.channel + " / " + j.total + " mesaj",
                  outcome: j.running
                    ? "running"
                    : j.result.error || j.result.stopped
                      ? "failed"
                      : "completed",
                  message: summary(j.result),
                  route: j.route,
                };
                setOperationJobs((old) =>
                  [job, ...old.filter((x) => x.key !== job.key)].slice(0, 100),
                );
              }}
            />
          </div>
        }
        {workspaceOpen && openedAssistant && (
          <div hidden={page !== "AI Asistan"} className="content">
            <Assistant
              session={aiSession}
              onBusy={setAgentBusy}
              onJob={(j) =>
                setOperationJobs((old) =>
                  [j, ...old.filter((x) => x.key !== j.key)].slice(0, 100),
                )
              }
            />
          </div>
        )}
        {workspaceOpen && page === "Metin & Markdown Stüdyosu" && <div className="content"><TextStudio/></div>}
        {workspaceOpen && openedPresence && (
          <div hidden={page !== "Rich Presence"} className="content">
            <RichPresence visible={page === "Rich Presence"} session={aiSession} blocked={workspaceBusy || agentBusy} onBusy={setAgentBusy} onJob={(j) => setOperationJobs((old) => [j, ...old.filter((x) => x.key !== j.key)].slice(0, 100))} />
          </div>
        )}
        {workspaceOpen && openedVencord && (
          <div hidden={page !== "Vencord Studio"} className="content">
            <VencordStudio
              setupRequest={vencordSetupRequest}
              onJob={(j) =>
                setOperationJobs((old) =>
                  [j, ...old.filter((x) => x.key !== j.key)].slice(0, 100),
                )
              }
            />
          </div>
        )}
        {workspaceOpen &&
          page !== "Ayarlar" &&
          page !== "İndirme koruması" &&
          page !== "Webhook Studio" &&
          page !== "Metin & Markdown Stüdyosu" &&
          !isDiscordPage(page) &&
          page !== "Rich Presence" &&
          page !== "Vencord Studio" &&
          page !== "AI Asistan" && (
            <div key={page + (book?.entry.id ?? "")} className="content">
              {page === "Genel bakış" ? (
                <>
                  <div className="intro">
                    <h1>Çalışma alanı</h1>
                  </div>
                  <section className="hero homeArchive">
                    <div>
                      <Layers3 size={23} aria-hidden="true" />
                      {overviewSetup === "vencord" ? <>
                        <h2>Vencord Studio’yu keşfet</h2>
                        <p>Discord kurulumlarında Vencord veya Equicord tespit edilmedi. Kurulum seçeneklerini Studio’da inceleyebilirsin.</p>
                        <button className="primary" onClick={() => {
                          if (!go("Vencord Studio")) return;
                          setVencordSetupRequest(value => value + 1);
                          focusContent();
                        }}><ArrowRight size={17} />Kurulumu incele</button>
                      </> : overviewSetup === "guard" ? <>
                        <h2>İndirme korumasını hazırla</h2>
                        <p>VirusTotal anahtarını ekle. Discord dosyalarını kaydetmeden önce taramayı seçebilirsin.</p>
                        <button className="primary" onClick={() => {
                          if (go("İndirme koruması")) setGuardKeyFocus(true);
                        }}><ArrowRight size={17} />API anahtarını ekle</button>
                      </> : aiSession ? <>
                        <h2>Konuşmalarına dön</h2>
                        <p>Sunucu kanallarına ve özel mesajlarına çalışma alanından ulaş.</p>
                        <button className="primary" onClick={() => {
                          if (go("Konuşmalar")) focusContent();
                        }}><ArrowRight size={17} />Konuşmaları aç</button>
                      </> : recentName && recentCount !== undefined ? <>
                          <h2>Son arşivin</h2>
                          <p><strong><UserText>{recentName}</UserText></strong> · {number(recentCount)} mesaj</p>
                          <div className="homeArchiveActions">
                            <button className="primary" onClick={openLatest}><ArrowRight size={17} />Arşivi aç</button>
                            <button className="homeImport" disabled={busy} onClick={() => input.current?.click()}><FolderInput size={17} />{busy ? "İçe aktarılıyor…" : "Yedek içe aktar"}</button>
                          </div>
                        </> : <>
                          <h2>Arşiv stüdyosu</h2>
                          <p>Sohbet yedeklerini kişisel kütüphanende bir araya getir.</p>
                          {button}
                        </>}
                    </div>
                    <Sculpture />
                  </section>
                  <section className="overviewSection">
                    <h2>Hızlı erişim</h2>
                    <div className="homeTools">
                      {(["Konuşmalar", "Kütüphane", "Metin & Markdown Stüdyosu", "Sunucu Yönetimi"] as const)
                        .filter(p => !localMode || !isDiscordPage(p))
                        .map(p => {
                          const Icon = icons[pages.indexOf(p)];
                          return <button key={p} className="homeTool" onClick={() => { if (go(p)) focusContent(); }}>
                            <span className="homeToolIcon"><Icon size={18} /></span>
                            <span><strong>{toolLabel(p)}</strong><small>{toolDescriptions[p]}</small></span>
                            <ChevronRight size={15} aria-hidden="true" />
                          </button>;
                        })}
                    </div>
                  </section>
                  {(entries.length > 0 || libraryState !== "ready") && <section className="overviewSection">
                    <div className="sectionTitle">
                      <h2>Son arşivler</h2>
                      {entries.length > 0 && <button className="textButton" onClick={() => go("Kütüphane")}>
                        Tümünü gör <ArrowUpRight size={15} />
                      </button>}
                    </div>
                    {libraryState === "error" && <PanelState kind="error" title="Arşiv listesi okunamadı."
                      action={<button className="textButton" onClick={() => void refresh()}>Tekrar dene</button>} />}
                    {entries.length ? rows(entries.slice(0, 4)) : libraryState === "loading" &&
                      <PanelState kind="loading" title="Arşivler okunuyor…" />}
                  </section>}
                </>
              ) : page === "Kütüphane" ? (
                <>
                  {(book || preview) && (
                    <button
                      className="textButton"
                      onClick={() => go("Kütüphane")}
                    >
                      <ArrowLeft size={16} />
                      Kütüphaneye dön
                    </button>
                  )}
                  <div className="headingRow">
                    <div className="intro">
                      <h1><UserText fallback="Kütüphane">{book?.entry.name ?? preview?.entry.name}</UserText></h1>
                      <p>
                        {book
                          ? number(book.entry.count) + " mesaj"
                          : !preview && "Sohbet yedeklerin ve sunucu yapıların tek yerde."}
                      </p>
                    </div>

                  </div>
                  {!book&&!preview&&<div className="managerTabs" aria-label="Kütüphane bölümü"><button aria-pressed={archiveKind==="messages"} onClick={()=>setArchiveKind("messages")}>Sohbet yedekleri</button><button aria-pressed={archiveKind==="templates"} onClick={()=>setArchiveKind("templates")}>Sunucu yapıları</button></div>}
                  {preview ? (
                    <PanelState kind={preview.state} title={preview.state === "loading" ? "Arşiv açılıyor…" : "Önizleme açılamadı."}
                      text={preview.state === "error" && preview.saved ? "Yedek kütüphaneye kaydedildi." : undefined}
                      action={preview.state === "error" && <button className="primary" onClick={() => void read(preview.entry, preview.saved)}>Tekrar aç</button>} />
                  ) : !book&&archiveKind==="templates"?<TemplateLibrary client={aiSession?.api} actor={aiSession?.actor} busy={busy||workspaceBusy||agentBusy} onChoose={aiSession?id=>{go("Kopyalayıcı",{page:"Discord",view:"Şablonlar",template:id});}:undefined} onJob={job=>setOperationJobs(old=>[job,...old.filter(item=>item.key!==job.key)].slice(0,100))}/>:<>
                  {!book&&<BackupLibrary embedded initialBackup={initialBackup}/>}
                  <details className="libraryLegacy" open={legacyOpen||!!book} onToggle={e=>setLegacyOpen(e.currentTarget.open)}>
                    <summary>Eski JSON arşivleri · {entries.length}</summary>
                    {!book&&button}
                  <label className="search">
                    <Search size={18} />
                    <input
                      ref={search}
                      value={query}
                      onChange={(e) => {
                        setQuery(e.target.value);
                        setLimit(60);
                      }}
                      placeholder={
                        book ? "Mesaj veya kişi ara…" : "Dosya adına göre ara…"
                      }
                      aria-label={book ? "Mesaj veya kişi ara" : "Arşiv ara"}
                    />
                  </label>
                  {book && (
                    <>
                      <ArchiveAnalytics
                        name={book.entry.name}
                        messages={analyticsMessages}
                        busy={busy}
                        onBusy={setBusy}
                      />
                      <div className="archiveFilters">
                        <label className="hookInput">
                          Gönderen
                          <input
                            value={person}
                            onChange={(e) => {
                              setPerson(e.target.value);
                              setLimit(60);
                            }}
                          />
                        </label>
                        <label className="hookInput">
                          Başlangıç
                          <input
                            type="date"
                            value={from}
                            onChange={(e) => {
                              setFrom(e.target.value);
                              setLimit(60);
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
                              setLimit(60);
                            }}
                          />
                        </label>
                      </div>
                      <div className="fieldTools">
                        <button
                          className="textButton"
                          onClick={() => downloadHtml(book.entry.name, hits)}
                        >
                          Görünen seçimi HTML indir
                        </button>
                        <button
                          className="textButton"
                          onClick={() =>
                            downloadJson(
                              "arsiv-metin.json",
                              hits.map((m) => ({
                                content: m.text,
                                timestamp: m.date,
                                author: { username: m.author },
                              })),
                            )
                          }
                        >
                          Seçimin metnini JSON indir
                        </button>
                      </div>
                    </>
                  )}
                  {book ? (
                    hits.length ? (
                      <>
                        <p>{number(hits.length)} mesaj</p>
                        {hits.slice(0, limit).map((m, i) => (
                          <article className="message" key={i}>
                            <strong><UserText>{m.author}</UserText></strong>
                            <time>{m.date.slice(0, 10)}</time>
                            <p><UserText fallback={"Metin içermeyen mesaj"}>{m.text}</UserText></p>
                          </article>
                        ))}
                        {hits.length > limit && (
                          <button
                            className="textButton"
                            onClick={() => setLimit(limit + 60)}
                          >
                            Daha fazla göster <ArrowRight size={14} />
                          </button>
                        )}
                      </>
                    ) : (
                      <PanelState
                        icon={Search}
                        title="Mesaj bulunamadı"
                        text="Başka bir kişi veya kelime deneyebilirsin."
                        action={(query || person || from || to) && <button className="textButton" onClick={() => {
                          setQuery(""); setPerson(""); setFrom(""); setTo(""); setLimit(60); search.current?.focus();
                        }}>Filtreleri temizle</button>}
                      />
                    )
                  ) : (<>
                    {libraryState === "error" && <PanelState kind="error" title="Arşiv listesi okunamadı."
                      action={<button className="textButton" onClick={() => void refresh()}>Tekrar dene</button>} />}
                    {filtered.length ? rows(filtered) : libraryState === "loading" ?
                      <PanelState kind="loading" title="Arşivler okunuyor…" /> : libraryState === "ready" && <PanelState
                      icon={query ? Search : Archive}
                      title={query ? "Eşleşen arşiv yok" : "Kütüphanen hazır"}
                      text={
                        query
                          ? "Farklı bir dosya adıyla tekrar ara."
                          : "Bir backup_*.json dosyası seçerek koleksiyonunu başlat."
                      }
                      action={query && <button className="textButton" onClick={() => { setQuery(""); search.current?.focus(); }}>Aramayı temizle</button>}
                    />}
                  </>)}
                  </details>
                  </>}
                </>
              ) : (
                <>
                  <div className="intro">
                    <h1>İşlem merkezi</h1>
                    <p>
                      Çalışan işleri kontrol et, kayıtlı işlemlerin devamını
                      ilgili bölümde incele.
                    </p>
                  </div>
                  <TaskCenter />
                  {deliveries.length > 0 && (
                    <section className="deliveryList">
                      <h2>Bu oturumdaki gönderimler</h2>
                      {deliveries.map((r) => (
                        <div className="record activity" key={r.key}>
                          <Webhook size={19} />
                          <div className="recordText">
                            <strong>{deliveryText(r.outcome)}</strong>
                            <small>Webhook {r.webhook}</small>
                          </div>
                          <time>
                            {new Date(r.at).toLocaleTimeString(getLocale())}
                          </time>
                        </div>
                      ))}
                    </section>
                  )}
                  {operationJobs.length > 0 && (
                    <section className="deliveryList">
                      <h2>Kalıcı işlem geçmişi</h2>
                      {operationJobs.map((j) => (
                        <article className="record activity" key={j.key}>
                          <Check size={19} />
                          <div className="recordText">
                            <strong>
                              {j.title} /{" "}
                              {
                                {
                                  running: "Sürüyor",
                                  completed: "Tamamlandı",
                                  failed: "Kontrol gerekli",
                                }[j.outcome]
                              }
                            </strong>
                            <small>{j.detail}</small>
                            <p className="jobResult">{j.message}</p>
                            <button
                              className="textButton"
                              onClick={() => navigateTask(historyRoute(j))}
                            >
                              İlgili bölümü aç / devamı incele
                            </button>
                          </div>
                          <time>{new Date(j.at).toLocaleString(getLocale())}</time>
                        </article>
                      ))}
                    </section>
                  )}
                  {cleanJobs.length > 0 && (
                    <section className="deliveryList">
                      <h2>Mesaj temizleme</h2>
                      {cleanJobs.map((j) => (
                        <div className="record activity" key={j.key}>
                          <Archive size={19} />
                          <div className="recordText">
                            <strong>
                              {j.running ? "Sürüyor / " : ""}# {j.channel}
                            </strong>
                            <small>{summary(j.result)}</small>
                          </div>
                          <time>
                            {new Date(j.at).toLocaleTimeString(getLocale())}
                          </time>
                        </div>
                      ))}
                    </section>
                  )}
                  {entries.length > 0 && deliveries.length > 0 && (
                    <h2 className="activityTitle">Arşiv aktarımları</h2>
                  )}
                  {entries.length
                    ? entries.map((e) => (
                        <div className="record activity" key={e.id}>
                          <Check size={19} />
                          <div className="recordText">
                            <strong>Arşiv içe aktarıldı</strong>
                            <small><UserText>{e.name}</UserText></small>
                          </div>
                          <time>
                            {new Date(e.imported).toLocaleString(getLocale())}
                          </time>
                        </div>
                      ))
                    : !deliveries.length &&
                      !liveTasks.length &&
                      !operationJobs.length &&
                      !cleanJobs.length && (
                        <PanelState
                          icon={Clock3}
                          title="Henüz işlem yok"
                          text="Arşiv aktarımları ve webhook gönderimleri burada listelenir."
                        />
                      )}
                </>
              )}
            </div>
          )}
      </main>
      {notice && (
        <div role="status" className="toast">
          {notice.text}
          <button aria-label="Bildirimi kapat" onClick={() => setNotice("")}>
            <X size={16} />
          </button>
        </div>
      )}
    </div>
  );
}
void initializeLanguage().finally(() => {
  createRoot(document.getElementById("root")!).render(<LanguageProvider><UpdateProvider><DownloadGuardProvider><App /></DownloadGuardProvider></UpdateProvider></LanguageProvider>);
});
