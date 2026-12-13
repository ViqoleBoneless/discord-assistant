import { UserText } from "./UserText";
import { InlineChannelBackup } from "./InlineChannelBackup";
import { useEffect, useRef, useState } from "react";
import { MessageCleaner, type CleanJob } from "./MessageCleaner";
import { AntiBeast } from "./IncidentCleanup";
import {
  OperationDialog,
  type Operation,
  type OperationJob,
} from "./OperationDialog";
import { Friends } from "./Friends";
import { TemplateStudio } from "./TemplateStudio";
import { BackupStudio } from "./BackupStudio";
import { BulkDM } from "./BulkDM";
import { Conversations } from "./Conversations";
import { BatchManager } from "./BatchManager";
import type { TaskRoute } from "./task-control";
import type { AiSession } from "./ai-actions";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { accounts, accountAuthorization, activeAccount, setActiveAccount, type SavedAccount } from "./accounts";
import {
  Hash,
  Folder,
  Volume2,
  RefreshCw,
  Download,
  Archive,
  Search,
  Server,
  MessageSquare,
  MessagesSquare,
} from "lucide-react";
import {
  DiscordClient,
  downloadJson,
  type User,
  type Guild,
  type Channel,
  type Message,
} from "./discord";
import "./workspace.css";
import { Inspector } from "./Inspector";
import { MediaStudio } from "./MediaStudio";
import { EmbedExtractor } from "./EmbedExtractor";
import { SecurityStudio } from "./SecurityStudio";
import { EmojiStudio } from "./EmojiStudio";
import { ServerManager } from "./ServerManager";
import { LoginScreen } from "./LoginScreen";
import { PluginLogin } from "./PluginLogin";
import { Avatar } from "./Pickers";
import { searchMatch } from "./ui-utils";
import { routePage } from "./navigation";
import { toolDescriptions, toolLabel } from "./tool-directory";
import { channelTypeNames } from "./channel-settings";

export type WorkspaceSession = AiSession & { user: User };

export function DiscordWorkspace({
  onArchive,
  onJob,
  onOperationJob,
  taskRoute,
  onSession,
  onBusyChange,
  logoutSignal = 0,
  logoutBlocked = false,
  externalBusy = false,
  onLocal,
}: {
  onArchive: (name: string, rows: Message[]) => Promise<void>;
  onJob: (j: CleanJob) => void;
  onOperationJob: (j: OperationJob) => void;
  taskRoute?: (TaskRoute & { at: number }) | null;
  onSession?: (session: WorkspaceSession | null) => void;
  externalBusy?: boolean;
  onBusyChange?: (busy: boolean) => void;
  logoutSignal?: number;
  logoutBlocked?: boolean;
  onLocal: () => void;
}) {
  const [client, setClient] = useState<DiscordClient | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [secret, setSecret] = useState("");
  const [mode, setMode] = useState("Kullanıcı hesabı");
  const [remember, setRemember] = useState(true);
  const [pluginCancel,setPluginCancel] = useState(0);
  const [saved, setSaved] = useState<SavedAccount[]>([]);
  const authLock = useRef(false);
  const desktop = isTauri();
  const errorText = (e: unknown) =>
    typeof e === "string"
      ? e
      : e instanceof Error
        ? e.message
        : "Hesap işlemi tamamlanamadı.";
  const refreshAccounts = () => accounts.list().then(setSaved);
  const [guilds, setGuilds] = useState<Guild[]>([]);
  const [guildSearch, setGuildSearch] = useState("");
  const [guild, setGuild] = useState<Guild | null>(null);
  const [query, setQuery] = useState("");
  const [rows, setRows] = useState<Channel[]>([]);
  const [channel, setChannel] = useState<Channel | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [localBusy, setLocalBusy] = useState(false);
  const busyCount = useRef(0);
  function setBusy(value: boolean) {
    busyCount.current = Math.max(0, busyCount.current + (value ? 1 : -1));
    setLocalBusy(busyCount.current > 0);
  }
  const busy = localBusy || externalBusy;
  useEffect(() => {
    onBusyChange?.(localBusy);
  }, [localBusy]);
  const [phase, setPhase] = useState("Hesap doğrulanıyor…");
  const busyRef = useRef(false);
  const externalBusyRef = useRef(externalBusy);
  externalBusyRef.current = externalBusy;
  busyRef.current = localBusy;
  useEffect(() => {
    onSession?.(
      client && user
        ? { api: client, actor: user.id, user, guilds, isBusy: () => busyRef.current }
        : null,
    );
  }, [client, user, guilds]);
  useEffect(() => {
    if (!client || !user || !desktop) return;
    let active = true;
    const timer = setInterval(() => {
      if (busyRef.current || externalBusyRef.current) return;
      setBusy(true);
      client
        .manager<{ errors?: string[] }>("manager_tick", { actor: user.id })
        .then((r) => {
          if (active && r.errors?.length) setStatus(r.errors.join(" · "));
        })
        .catch((e) => {
          if (active) setStatus(String(e));
        })
        .finally(() => {
          if (active) setBusy(false);
        });
    }, 30000);
    return () => {
      active = false;
      clearInterval(timer);
      void invoke("manager_disconnect", { actor: user.id }).catch(() => {});
    };
  }, [client, user]);
  const [status, setStatus] = useState("");
  const [operation, setOperation] = useState<Operation | null>(null);
  const [openedEmojis, setOpenedEmojis] = useState(false);
  const [accountView, setAccountView] = useState("Konuşmalar");
  const [conversationSource, setConversationSource] = useState<"server" | "dm">("server");
  const [serverSection, setServerSection] = useState<"channels" | "threads" | "backups">("channels");
  const [backupTarget, setBackupTarget] = useState<{guildId: string; channelId?: string} | null>(null);
  useEffect(() => {
    if (!taskRoute?.view) return;
    if (busy && taskRoute.view !== accountView) {
      setStatus(
        "Önce etkin işi durdur veya sonucunu bekle. Kapsam değiştirilmedi.",
      );
      return;
    }
    if (taskRoute.view === "Emojiler") setOpenedEmojis(true);
    setAccountView(["Sunucular", "Yedekler"].includes(taskRoute.view) ? "Konuşmalar" : taskRoute.view);
    if (taskRoute.view === "Yedekler") {
      setConversationSource("server"); setServerSection("backups"); setBackupTarget(null);
    }
    if (taskRoute.view === "Sunucular" || taskRoute.conversation) {
      setConversationSource(taskRoute.conversation === "dm" ? "dm" : "server");
      setServerSection(taskRoute.conversation === "threads" ? "threads" : "channels");
    }
  }, [taskRoute, busy]);
  const seq = useRef(0);
  const connecting = useRef<DiscordClient | null>(null);
  const more = useRef(true);
  useEffect(
    () => () => {
      seq.current++;
      connecting.current?.close();
    },
    [],
  );
  function reset() {
    authLock.current = false;
    seq.current++;
    connecting.current?.close();
    connecting.current = null;
    setClient(null);
    setUser(null);
    setGuilds([]);
    setGuild(null);
    setRows([]);
    setMessages([]);
    setChannel(null);
    setSecret("");
    busyCount.current = 0;
    setLocalBusy(false);
    setStatus("");
    setQuery("");
    setOperation(null);
    setOpenedEmojis(false);
    setAccountView("Konuşmalar");
    setConversationSource("server");
    setServerSection("channels");
    setBackupTarget(null);
  }
  useEffect(() => {
    if (!logoutSignal || busy || logoutBlocked) return;
    reset();
    try {
      if (desktop) setActiveAccount();
    } catch (e) {
      setStatus(errorText(e));
    }
  }, [logoutSignal]);
  async function login(e: React.FormEvent) {
    e.preventDefault();
    await connectAccount(secret, mode === "Bot" ? "bot" : "user", remember);
  }
  async function connectAccount(
    token: string,
    kind: "bot" | "user",
    save = false,
    expectedId?: string,
  ) {
    if (busy || authLock.current) return;
    reset();
    authLock.current = true;
    setRemember(true);
    const n = ++seq.current;
    setBusy(true);
    try {
      const api = new DiscordClient(accountAuthorization(token, kind));
      connecting.current = api;
      setStatus("");
      setPhase("Hesap doğrulanıyor…");
      const me = await api.get<User>("/users/@me");
      if (!me || typeof me.id !== "string" || typeof me.username !== "string")
        throw Error("Hesap yanıtı okunamadı.");
      if (expectedId && me.id !== expectedId)
        throw Error(
          "Kayıtlı hesabın kimliği Discord yanıtıyla eşleşmiyor. Anahtarı yeniden gir.",
        );
      if (n !== seq.current) {
        api.close();
        return;
      }
      setPhase("Sunucular yükleniyor…");
      const servers = await api.guilds();
      if (n !== seq.current) {
        api.close();
        return;
      }
      if (desktop) {
        try {
          const credential = {
            user_id: me.id,
            name: me.global_name || me.username,
            kind,
            token: token.trim().replace(/^Bot\s+/i, ""),
          };
          if (save) await accounts.save(credential);
          if (n !== seq.current) return;
          setActiveAccount(save || expectedId ? credential : undefined);
          if (save) await refreshAccounts();
        } catch (e) {
          if (n === seq.current)
            setStatus("Giriş başarılı, hesap kaydedilemedi: " + errorText(e));
        }
      }
      if (n !== seq.current) return;
      setClient(api);
      setUser(me);
      setGuilds(servers);
      setMode(kind === "bot" ? "Bot" : "Kullanıcı hesabı");
    } catch (e) {
      if (n === seq.current) {
        connecting.current?.close();
        connecting.current = null;
        setStatus(errorText(e));
      }
    } finally {
      if (n === seq.current) {
        setBusy(false);
        authLock.current = false;
      }
    }
  }
  async function connectSaved(profile: SavedAccount) {
    if (busy || authLock.current) return;
    const attempt = ++seq.current;
    authLock.current = true;
    setBusy(true);
    setStatus("");
    setPhase("Kayıtlı hesap açılıyor…");
    try {
      const credential = await accounts.open(profile.key);
      if (attempt !== seq.current) return;
      authLock.current = false;
      setBusy(false);
      await connectAccount(
        credential.token,
        credential.kind,
        false,
        credential.user_id,
      );
    } catch (e) {
      if (attempt === seq.current) {
        setStatus(errorText(e));
        authLock.current = false;
        setBusy(false);
      }
    }
  }
  useEffect(() => {
    if (!desktop) return;
    let mounted = true;
    const attempt = seq.current;
    accounts.list().then(profiles => {
      if (!mounted) return;
      setSaved(profiles);
      if (seq.current !== attempt) return;
      const profile = activeAccount(profiles);
      if (profile) return connectSaved(profile);
    }).catch(e => {
      if (mounted && seq.current === attempt) setStatus(errorText(e));
    });
    return () => { mounted = false; };
  }, []);
  async function load(g: Guild) {
    if (!client) return;
    const n = ++seq.current;
    setBusy(true);
    setGuild(g);
    setBackupTarget(null);
    setServerSection("channels");
    setQuery("");
    setRows([]);
    setChannel(null);
    setMessages([]);
    setStatus("");
    try {
      const list = await client.get<Channel[]>("/guilds/" + g.id + "/channels");
      if (!Array.isArray(list)) throw Error("Sunucu listesi okunamadı.");
      if (n === seq.current)
        setRows(list.sort((a, b) => (a.position ?? 0) - (b.position ?? 0)));
    } catch (e) {
      if (n === seq.current) setStatus((e as Error).message);
    } finally {
      if (n === seq.current) setBusy(false);
    }
  }
  async function read(c: Channel, append = false) {
    if (!client) return;
    const n = ++seq.current;
    setBusy(true);
    setStatus("");
    if (!append) {
      setChannel(c);
      setMessages([]);
      more.current = true;
    }
    try {
      const before = append ? (messages.at(-1)?.id ?? "") : "";
      const page = await client.messages(c.id, before);
      if (before && page.some((m) => BigInt(m.id) >= BigInt(before)))
        throw Error("Mesaj sayfalaması ilerlemiyor.");
      if (n === seq.current) {
        setMessages((old) =>
          append
            ? [
                ...old,
                ...page.filter((m) => !old.some((o) => o.id === m.id)),
              ].slice(0, 1000)
            : page,
        );
        more.current = page.length === 100;
      }
    } catch (e) {
      if (n === seq.current) setStatus((e as Error).message);
    } finally {
      if (n === seq.current) setBusy(false);
    }
  }
  const visible = rows.filter((r) =>
    String(r.name ?? "")
      .toLocaleLowerCase("tr")
      .includes(query.toLocaleLowerCase("tr")),
  );
  const savedPanel = desktop && (
    <details className="savedAccounts">
      <summary>Kayıtlı hesaplar · {saved.length}</summary>
      <p className="resourceHint">
        Windows kullanıcı profiline bağlı şifreli kayıtlar. Hesabı seçmek
        yeniden bağlanır; devam eden işler otomatik başlamaz.
      </p>
      <button
        className="textButton"
        disabled={busy}
        onClick={() => refreshAccounts().catch((e) => setStatus(errorText(e)))}
      >
        Kayıtları yenile
      </button>
      {saved.map((profile) => (
        <div className="resourceRow" key={profile.key}>
          <div>
            <strong><UserText>{profile.name}</UserText></strong>
            <small>
              {profile.unavailable
                ? "Bu Windows profiliyle okunamıyor"
                : (profile.kind === "bot" ? "Bot" : "Kullanıcı hesabı") +
                  " · " +
                  profile.user_id}
            </small>
          </div>
          <button
            className="textButton"
            disabled={busy || profile.unavailable}
            onClick={() => connectSaved(profile)}
          >
            Bu hesapla bağlan
          </button>
          <button
            className="textButton"
            disabled={busy}
            onClick={() =>
              setOperation({
                title: "Kayıtlı hesabı kaldır",
                detail:
                  profile.name +
                  " hesabının şifreli anahtarı bu cihazdan silinecek. Açık oturum kapatılmaz; Discord hesabı silinmez.",
                run: async () => {
                  await accounts.remove(profile.key);
                  await refreshAccounts();
                  return "Şifreli hesap kaydı kaldırıldı.";
                },
              })
            }
          >
            Kaldır
          </button>
        </div>
      ))}
    </details>
  );
  return (
    <>
      {!client ? (
        <LoginScreen
          secret={secret}
          onSecret={setSecret}
          mode={mode}
          onMode={setMode}
          remember={remember}
          onRemember={setRemember}
          desktop={desktop}
          busy={busy}
          phase={phase}
          error={status}
          onSubmit={login}
          onCancel={reset}
          saved={savedPanel}
          returning={desktop && saved.some(profile => !profile.unavailable)}
          onLocal={()=>{reset();setPluginCancel(n=>n+1);onLocal();}}
          plugin={<PluginLogin key={pluginCancel} desktop={desktop} busy={busy} onCredential={token=>connectAccount(token,"user",remember)} />}
        />
      ) : (
        <>
          <div className="accountBar">
            <div>
              <strong><UserText>{user?.global_name || user?.username}</UserText></strong>
              <small>{guilds.length} sunucu</small>
            </div>
            <span className="connectionBadge"><i />Hesap bağlı</span>
          </div>
          {[
            "Sunucular",
            "Toplu işlemler",
            "Arkadaşlar",
            "Emojiler",
          ].includes(accountView) && (
            <div className="intro">
              <h1>{toolLabel(routePage("Discord", accountView))}</h1>
              <p>{toolDescriptions[routePage("Discord", accountView)]}</p>
            </div>
          )}
          {openedEmojis && <div hidden={accountView !== "Emojiler"}><EmojiStudio active={accountView === "Emojiler"} client={client} actor={user!.id} guilds={guilds} busy={busy} onBusy={setBusy} onOperation={setOperation}/></div>}
          {accountView === "Konuşmalar" && <div className="conversationHeader">
            <h1>Konuşmalar</h1>
            <div className="conversationNavigation">
              <div className="conversationSources" role="group" aria-label="Konuşma kaynağı">
                <button aria-pressed={conversationSource === "server" && serverSection !== "backups"} disabled={busy} onClick={() => {setConversationSource("server"); if (serverSection === "backups") setServerSection("channels");}}><Server size={16} aria-hidden="true"/>Discord Sunucusu</button>
                <button aria-pressed={conversationSource === "dm"} disabled={busy} onClick={() => setConversationSource("dm")}><MessageSquare size={16} aria-hidden="true"/>DM</button>
              </div>
              <button className="textButton conversationHistory" disabled={busy} aria-pressed={conversationSource === "server" && serverSection === "backups"} onClick={() => {setConversationSource("server");setBackupTarget(null);setServerSection("backups");}}><Archive size={16}/>Yedekler ve devam eden işler</button>
            </div>
          </div>}
          {["Sunucu Yönetimi", "Toplu rol", "Üye ve roller"].includes(
            accountView,
          ) ? (
            <ServerManager
              client={client}
              actor={user!.id}
              guilds={guilds}
              busy={busy}
              onBusy={setBusy}
              onOperation={setOperation}
              onJob={onOperationJob}
              initialTab={
                accountView === "Sunucu Yönetimi"
                  ? taskRoute?.management === "audit" ? "Denetim kayıtları" : taskRoute?.management === "bans" ? "Yasaklılar" : "Kanallar"
                  : "Roller ve üyeler"
              }
            />
          ) : accountView === "Toplu işlemler" ? (
            <BatchManager
              actor={user!.id}
              mode="leave"
              client={client}
              guilds={guilds}
              busy={busy}
              onBusy={setBusy}
              onOperation={setOperation}
              onJob={onOperationJob}
              onGuilds={setGuilds}
            />
          ) : accountView === "Profil & ID" ? (
            <Inspector client={client} busy={busy} />
          ) : accountView === "Sunucu medyası" ? (
            <MediaStudio
              actor={user!.id}
              onOperation={setOperation}
              client={client}
              guilds={guilds}
              busy={busy}
              onBusy={setBusy}
            />
          ) : accountView === "Embed çıkarıcı" ? (
            <EmbedExtractor client={client} busy={busy} onBusy={setBusy} />
          ) : accountView === "Anti Beast" ? (
            client.isBot || !user ? (
              <div className="intro">
                <h1>Anti Beast</h1>
                <p>Anti Beast’i kullanmak için kullanıcı hesabını bağla.</p>
              </div>
            ) : (
              <AntiBeast key={user.id} client={client} actor={user.id} busy={busy} onBusy={setBusy} onJob={onJob} onRemoved={ids => {
                const removed = new Set(ids);
                setMessages(previous => previous.filter(message => !removed.has(message.id)));
              }} />
            )
          ) : accountView === "Güvenlik" ? (
            <SecurityStudio
              client={client}
              guilds={guilds}
              busy={busy}
              onBusy={setBusy}
            />
          ) : accountView === "Emojiler" ? (
            null
          ) : accountView === "Konuşmalar" && conversationSource === "dm" ? (
            <Conversations
              key="dm"
              onBackupJob={onOperationJob}
              client={client}
              actor={user!.id}
              guilds={guilds}
              busy={busy}
              onBusy={setBusy}
              onJob={onJob}
              onArchive={onArchive}
            />
          ) : accountView === "Toplu DM" ? (
            <BulkDM
              guilds={guilds}
              client={client}
              actor={user!.id}
              busy={busy}
              onBusy={setBusy}
              onJob={onOperationJob}
            />
          ) : accountView === "Konuşmalar" && serverSection === "backups" ? (
            <BackupStudio
              focusJob={
                taskRoute?.view === "Yedekler" ? taskRoute.backup : undefined
              }
              client={client}
              actor={user!.id}
              guilds={guilds}
              busy={busy}
              onBusy={setBusy}
              onJob={onOperationJob}
              onOperation={setOperation}
            />
          ) : ["Şablonlar", "Sunucu şablonları"].includes(accountView) ? (
            <TemplateStudio
              templateId={taskRoute?.template}
              templateRequestAt={taskRoute?.at}
              client={client}
              guilds={guilds}
              actor={user!.id}
              busy={busy}
              onBusy={setBusy}
              onJob={onOperationJob}
              onOperation={setOperation}
            />
          ) : accountView === "Arkadaşlar" ? (
            <Friends
              actor={user!.id}
              onJob={onJob}
              client={client}
              busy={busy}
              onBusy={setBusy}
              onOperation={setOperation}
            />
          ) : (
            <>
              <div className={accountView === "Konuşmalar" ? "discordGrid conversationGrid" : "discordGrid"}>
                <section className="guildList" aria-label="Sunucular">
                  <input
                    aria-label="Sunucular içinde ara"
                    placeholder="Sunucu ara…"
                    value={guildSearch}
                    onChange={(e) => setGuildSearch(e.target.value)}
                  />
                  {guilds
                    .filter((g) =>
                      searchMatch(g.name + " " + g.id, guildSearch),
                    )
                    .map((g) => (
                      <button
                        aria-label={g.name}
                        title={g.name}
                        key={g.id}
                        disabled={busy}
                        aria-pressed={guild?.id === g.id}
                        onClick={() => load(g)}
                      >
                        <Avatar item={g} />
                        <span><UserText>{g.name}</UserText></span>
                      </button>
                    ))}
                  {!guilds.length && <p>Bu hesapta erişilebilir sunucu yok.</p>}
                  {!!guilds.length && !guilds.some(g => searchMatch(g.name + " " + g.id, guildSearch)) && <p className="resourceHint" role="status">Eşleşen sunucu yok. Başka bir ad veya kimlik dene.</p>}
                </section>
                <section className="resourcePanel">
                  {guild ? (
                    <>
                      <div className="sectionTitle conversationPanelTitle">
                        <h2 title={guild.name} translate="no">{guild.name}</h2>
                        <button
                          className="textButton"
                          disabled={busy}
                          onClick={() => load(guild)}
                        >
                          <RefreshCw size={16} />
                          Yenile
                        </button>
                      </div>
                      <div className="serverConversationTools">
                        <div className="conversationTabs" role="group" aria-label="Sunucu görünümü">
                          <button disabled={busy} aria-pressed={!backupTarget && serverSection === "channels"} onClick={() => {setBackupTarget(null);setServerSection("channels");}}>Kanallar</button>
                          <button disabled={busy} aria-pressed={!backupTarget && serverSection === "threads"} onClick={() => {setBackupTarget(null);setServerSection("threads");}}>Konuları keşfet</button>
                        </div>
                        <button className="primary" disabled={busy} onClick={() => setBackupTarget({guildId:guild.id})}><Archive size={16}/>Sunucuyu yedekle</button>
                      </div>
                      {backupTarget ? <>
                        <button className="textButton" disabled={busy} onClick={() => setBackupTarget(null)}>Sohbetlere dön</button>
                        <BackupStudio key={backupTarget.guildId + ":" + (backupTarget.channelId || "all")} initialTarget={backupTarget} client={client} actor={user!.id} guilds={guilds} busy={busy} onBusy={setBusy} onJob={onOperationJob} onOperation={setOperation}/>
                      </> : serverSection === "threads" ? <Conversations key={guild.id} onBackupJob={onOperationJob} threadsGuild={guild} client={client} actor={user!.id} guilds={guilds} busy={busy} onBusy={setBusy} onJob={onJob} onArchive={onArchive}/> : channel ? (
                        <>
                          <button
                            className="textButton"
                            disabled={busy}
                            onClick={() => load(guild)}
                          >
                            Kanallara dön
                          </button>
                          <h3># <UserText>{channel.name}</UserText></h3>
                          <InlineChannelBackup key={channel.id} client={client} actor={user!.id} channel={channel} guild={guild} busy={busy} onJob={onOperationJob}/>
                          <MessageCleaner
                            key={channel.id}
                            client={client}
                            channel={channel}
                            userId={user!.id}
                            messages={messages}
                            onBusy={setBusy}
                            onRemoved={(ids) =>
                              setMessages((old) =>
                                old.filter((m) => !ids.includes(m.id)),
                              )
                            }
                            onJob={onJob}
                          />
                          <div className="fieldTools">
                            <button
                              className="textButton"
                              disabled={busy || !messages.length}
                              onClick={() =>
                                downloadJson(
                                  "yuklenen_mesajlar_" + channel.name + ".json",
                                  messages,
                                )
                              }
                            >
                              <Download size={16} />
                              Yüklenen {messages.length} mesajı JSON indir
                            </button>
                          </div>
                          <p className="resourceHint">
                            JSON dosyası yalnız yüklenen {messages.length} mesajı içerir. Tam kanal yedeği için yukarıdaki yedekleme aracını kullan.
                          </p>
                          {messages.map((m) => (
                            <article className="message" key={m.id}>
                              <strong>
                                <UserText>{m.author.global_name || m.author.username}</UserText>
                              </strong>
                              <time>{m.timestamp.slice(0, 10)}</time>
                              <p>
                                <UserText fallback={"Metin içermeyen veya içeriği erişime kapalı mesaj"}>{m.content}</UserText>
                              </p>
                            </article>
                          ))}
                          {more.current && messages.length < 1000 && (
                            <button
                              className="textButton"
                              disabled={busy}
                              onClick={() => read(channel, true)}
                            >
                              Daha eski 100 mesajı yükle
                            </button>
                          )}
                        </>
                      ) : (
                        <>
                          <label className="entitySearch conversationSearch">
                            <Search size={16} />
                            <input
                              aria-label="Sunucu kaynaklarında ara"
                              value={query}
                              onChange={(e) => setQuery(e.target.value)}
                              placeholder="Kanal ara…"
                            />
                          </label>
                          <div className="conversationList">{visible.map((r) => (
                            <div className="resourceRow conversationRow" key={r.id}>
                              <span className="conversationChannelIcon" aria-hidden="true">
                                {r.type===4?<Folder size={17}/>: [2,13].includes(r.type)?<Volume2 size={17}/>:<Hash size={17}/>}
                              </span>
                              <div className="conversationIdentity">
                                <strong title={r.name} translate="no">{r.name}</strong>
                                <small title={r.id}>{channelTypeNames[r.type] || "Konu"}<span> · {r.id}</span></small>
                              </div>
                              {[0, 5, 10, 11, 12].includes(r.type) && (
                                  <div className="channelActions"><button
                                    className="conversationReadButton"
                                    aria-label="Mesajları aç"
                                    title="Mesajları aç"
                                    disabled={busy}
                                    onClick={() => read(r)}
                                  >
                                    <MessagesSquare size={17}/>
                                    <span>Mesajları aç</span>
                                  </button><InlineChannelBackup key={r.id} client={client} actor={user!.id} channel={r} guild={guild} busy={busy} onJob={onOperationJob}/></div>
                                )}
                            </div>
                          ))}</div>
                          {!busy && !visible.length && (
                            <p className="resourceHint">
                              Eşleşen kayıt bulunamadı.
                            </p>
                          )}
                        </>
                      )}
                    </>
                  ) : (
                    <div className="empty">
                      <Server />
                      <div>
                        <strong>Bir sunucu seç</strong>
                        <p>Sohbetleri açmak veya sunucunun yedeğini hazırlamak için soldan seçim yap.</p>
                      </div>
                    </div>
                  )}
                </section>
              </div>
            </>
          )}
        </>
      )}
      <OperationDialog
        route={{ page: "Discord", view: accountView as TaskRoute["view"] }}
        operation={operation}
        onClose={() => setOperation(null)}
        onBusy={setBusy}
        onJob={onOperationJob}
      />
      {client && (
        <div className="workspaceStatus" role="status">
          {busy ? "İşlem sürüyor…" : status}
        </div>
      )}
    </>
  );
}
