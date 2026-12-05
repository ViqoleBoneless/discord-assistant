import { UserText } from "./UserText";
import { useEffect, useRef, useState } from "react";
import {
  Search,
  ArrowUpRight,
  Layers3,
  Shield,
  Users,
  Archive,
  Clock3,
  RefreshCw,
} from "lucide-react";
import { invoke } from "@tauri-apps/api/core";
import type { DiscordClient, Guild } from "./discord";
import type { Operation, OperationJob } from "./OperationDialog";
import { GuildPicker } from "./Pickers";
import { BatchManager } from "./BatchManager";
import { MemberDirectory } from "./MemberDirectory";
import { MemberRoles } from "./MemberRoles";
import { GuildHistoryStudio } from "./GuildHistoryStudio";
import { searchMatch } from "./ui-utils";
import {translate} from "./i18n/translate";
import commandCatalog from "./manager-catalog.json";
import "./manager.css";
// Emoji import/transfer belongs to EmojiStudio; retain the native command for old plans.
const catalog = commandCatalog.filter(command => command.name !== "emoji-steal");
export type ManagerContext = {
  guild: Record<string, unknown>;
  channels: any[];
  roles: any[];
  member: any;
  actor: string;
};
type Plan = {
  ticket: string;
  title: string;
  steps: { label: string }[];
  command: string;
  local: unknown;
};
type Receipt = {
  id: string;
  state: string;
  processed: number;
  total: number;
  message: string;
  results: string[];
};
const titles: Record<string, string> = {
  "backup-create": "Sunucu şablonu kaydet",
  "backup-delete": "Sunucu şablonunu sil",
  "backup-info": "Sunucu şablonu ayrıntıları",
  "backup-list": "Sunucu şablonlarım",
  "backup-load": "Sunucu şablonunu uygula",
  "backup-schedule": "Sunucu şablonu takvimi",
  "channel-transcript": "Kanal transkripti",
  lockdown: "Kanalları kilitle / aç",
  "category-clear": "Kategorideki kanalları temizle",
  "category-delete": "Kategori ve kanalları sil",
  "category-perms": "Kategori izinlerini düzenle",
  "category-sort": "Kategori kanallarını sırala",
  "channel-bulk-create": "Çoklu kanal oluştur",
  "channel-bulk-delete": "Filtreli kanal sil",
  "channel-clone": "Kanalı kopyala",
  "channel-nuke": "Kanalı sıfırla",
  "channel-rename": "Kanal adlarını düzenle",
  "permission-edit": "Ayrıntılı izin düzenleyici",
  "server-perms": "Sunucu kanal izinleri",
  slowmode: "Toplu yavaş mod",
  "category-sync": "Kategori izinlerini eşitle",
  purge: "Mesajları temizle",
  "autorole-setup": "Yeni üyelere otomatik rol",
  "role-give-all": "Üyelere rol ver",
  "role-bulk-delete": "Filtreli / boş rol sil",
  "role-clone": "Rolü kopyala",
  "role-compare": "Rolleri karşılaştır",
  "role-assign-unassigned": "Rolsüz üyelere rol ver",
  "role-take-all": "Üyelerden rol al",
  "temp-role": "Süreli rol ver",
  "server-counters": "Üye ve boost sayaçları",
};
function group(name: string) {
  if (
    [
      "autorole-setup",
      "server-counters",
      "backup-schedule",
      "temp-role",
    ].includes(name)
  )
    return "Otomasyonlar";
  if (name.startsWith("backup-")) return "Sunucu şablonları";
  if (name.startsWith("role-")) return "Roller ve üyeler";
  if (
    ["lockdown", "permission-edit", "category-perms", "server-perms"].includes(
      name,
    )
  )
    return "İzinler";
  return "Kanallar";
}
const groups = [
  { name: "Kanallar", icon: Layers3 },
  { name: "İzinler", icon: Shield },
  { name: "Roller ve üyeler", icon: Users },
  { name: "Sunucu şablonları", icon: Archive },
  { name: "Otomasyonlar", icon: Clock3 },
  { name: "Denetim kayıtları", icon: Archive },
  { name: "Yasaklılar", icon: Shield },
];
const fieldNames: Record<string, string> = {
  names: "Kanal adları",
  type: "Kanal türü",
  category: "Kategori",
  role: "Rol",
  channel: "Kanal",
  seconds: "Saniye",
  scope: "Kapsam",
  keyword: "Arama metni",
  uncategorized: "Kategorisiz kanallar",
  new_name: "Yeni ad",
  permission: "İzin",
  state: "Durum",
  action: "İşlem",
  channel_type: "Kanal türü",
  target: "Hedef üyeler",
  user: "Üye kimliği",
  duration: "Süre",
  color: "Renk",
  code: "Şablon kodu",
  frequency: "Tekrar aralığı",
  limit: "Mesaj sınırı",
  amount: "Mesaj sayısı",
  filter: "Filtre",
  role1: "İlk rol",
  role2: "İkinci rol",
  emoji: "Özel emoji",
  name: "Emoji adı",
  "member-role": "Üye rolü",
  "bot-role": "Bot rolü",
  disable: "Kuralı devre dışı bırak",
  text: "Eklenecek metin",
};
const choiceNames: Record<string, string> = {
  text: "Metin kanalları",
  voice: "Ses kanalları",
  humans: "İnsanlar",
  bots: "Botlar",
  all: "Tümü",
  daily: "Her gün",
  weekly: "Her hafta",
  enable: "Etkinleştir",
  disable: "Devre dışı bırak",
  status: "Durumu göster",
  setup: "Kur",
  remove: "Kaldır",
  empty: "Üyesi olmayan roller",
  name: "Adına göre",
  lock: "Kilitle",
  unlock: "Kilidi aç",
};
const label = (x: any, key = "name") =>
  key === "name" && x.value !== undefined
    ? choiceNames[String(x.value)] || x[key + "_localizations"]?.tr || x[key]
    : key === "name" && fieldNames[x.name]
      ? fieldNames[x.name]
      : x[key + "_localizations"]?.tr || x[key];
export function ServerManager({
  client,
  actor,
  guilds,
  busy,
  onBusy,
  onOperation,
  onJob,
  initialTab = "Kanallar",
}: {
  client: DiscordClient;
  actor: string;
  guilds: Guild[];
  busy: boolean;
  onBusy: (b: boolean) => void;
  onOperation: (o: Operation) => void;
  onJob: (j: OperationJob) => void;
  initialTab?: string;
}) {
  const admins = guilds.filter(
    (g) =>
      g.owner ||
      g.permissions === undefined ||
      (/^\d+$/.test(g.permissions) && (BigInt(g.permissions) & 8n) !== 0n),
  );
  const [guild, setGuild] = useState(admins[0]?.id || ""),
    [ctx, setCtx] = useState<ManagerContext | null>(null),
    [tab, setTab] = useState(initialTab),
    [command, setCommand] = useState("channel-bulk-create"),
    [query, setQuery] = useState(""),
    [values, setValues] = useState<Record<string, unknown>>({}),
    [status, setStatus] = useState(""),
    [loading, setLoading] = useState(false),
    [receipt, setReceipt] = useState<Receipt | null>(null),
    [memberMode, setMemberMode] = useState(false);
  const [seedUser, setSeedUser] = useState("");
  const historyKind = tab === "Denetim kayıtları" ? "audit" : tab === "Yasaklılar" ? "bans" : null;
  const [bulkMode, setBulkMode] = useState(false);
  const [backups, setBackups] = useState<
      { code: string; name: string; roles: number; channels: number }[]
    >([]),
    [report, setReport] = useState<unknown>(null);
  const readOnly =
    command === "backup-list" ||
    command === "backup-info" ||
    command === "role-compare" ||
    (command === "autorole-setup" && values.action === "status");
  useEffect(() => {
    let current = true;
    if (ctx && guild)
      void client
        .manager<typeof backups>("manager_report", {
          actor,
          guild,
          command: "backup-list",
          values: {},
        })
        .then((r) => {
          if (current) setBackups(r);
        })
        .catch((e) => {
          if (current) setStatus(String(e));
        });
    return () => {
      current = false;
    };
  }, [ctx, guild, client, actor]);
  useEffect(() => {
    let current = true;
    setReport(null);
    if (!ctx || !readOnly) return;
    const timer = setTimeout(() => {
      if (
        (command === "backup-info" && !values.code) ||
        (command === "role-compare" && (!values.role1 || !values.role2))
      )
        return;
      void client
        .manager("manager_report", { actor, guild, command, values })
        .then((r) => {
          if (current) setReport(r);
        })
        .catch((e) => {
          if (current) setStatus(String(e));
        });
    }, 300);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [ctx, guild, command, values, client, actor, readOnly]);
  const [rules, setRules] = useState<{ active: boolean; tasks: any[] } | null>(
    null,
  );
  async function loadRules() {
    try {
      setRules(
        await client.manager("manager_automations", { actor, enabled: null }),
      );
    } catch (e) {
      setStatus(String(e));
    }
  }
  useEffect(() => {
    if (tab === "Otomasyonlar") void loadRules();
  }, [tab, client]);
  async function toggleRules() {
    onBusy(true);
    try {
      setRules(
        await client.manager("manager_automations", {
          actor,
          enabled: !rules?.active,
        }),
      );
    } catch (e) {
      setStatus(String(e));
    } finally {
      onBusy(false);
    }
  }
  const seq = useRef(0),
    lock = useRef(false);
  const incoming = useRef<{
    guild: string;
    values: Record<string, unknown>;
  } | null>(null);
  useEffect(() => {
    setTab(initialTab);
    if (initialTab === "Roller ve üyeler") {
      setCommand("role-give-all");
      setMemberMode(true);
    }
  }, [initialTab]);
  useEffect(() => {
    const read = () => {
      if (busy) return;
      const raw = sessionStorage.getItem("studio.manager.draft");
      if (!raw) return;
      try {
        const d = JSON.parse(raw);
        if (
          !admins.some((g) => g.id === d.guild) ||
          !catalog.some((c) => c.name === d.command) ||
          !d.values ||
          typeof d.values !== "object" ||
          Array.isArray(d.values)
        )
          throw Error("Terminal hedefi bu hesapta yönetilemiyor.");
        setCommand(d.command);
        setTab(group(d.command));
        setMemberMode(false);
        setGuild(d.guild);
        setValues(d.values);
        incoming.current = { guild: d.guild, values: d.values };
        sessionStorage.removeItem("studio.manager.draft");
      } catch (e) {
        setStatus(String(e));
        sessionStorage.removeItem("studio.manager.draft");
      }
    };
    read();
    window.addEventListener("studio-manager-draft", read);
    return () => window.removeEventListener("studio-manager-draft", read);
  }, [busy, client]);
  async function load() {
    if (!guild) return;
    const n = ++seq.current;
    setLoading(true);
    onBusy(true);
    setStatus("");
    setCtx(null);
    try {
      const c = await client.manager<ManagerContext>("manager_context", {
        actor,
        guild,
      });
      if (n === seq.current) {
        setCtx(c);
        setValues(
          incoming.current?.guild === guild ? incoming.current.values : {},
        );
        incoming.current = null;
      }
    } catch (e) {
      if (n === seq.current) setStatus(String(e));
    } finally {
      if (n === seq.current) setLoading(false);
      onBusy(false);
    }
  }
  useEffect(() => {
    if (!historyKind) void load();
    return () => {
      seq.current++;
    };
  }, [guild, client, historyKind]);
  const commands = catalog.filter(
    (c) =>
      (query.trim() !== "" || group(c.name) === tab) &&
      searchMatch(
        (titles[c.name] || label(c)) + " " + label(c, "description") + " " + translate(titles[c.name] || label(c)) + " " + translate(label(c, "description")),
        query,
      ),
  );
  const selected = catalog.find((c) => c.name === command);
  function choose(name: string) {
    setTab(group(name));
    setCommand(name);
    setValues({});
    setMemberMode(false);
    setStatus("");
  }
  async function review() {
    if (lock.current || busy || !ctx) return;
    lock.current = true;
    onBusy(true);
    setStatus("");
    try {
      const p = await client.manager<Plan>("manager_prepare", {
        actor,
        guild,
        command,
        values,
      });
      onOperation({
        title: titles[command] || p.title,
        detail: [
          "Sunucu: " + String(ctx.guild.name),
          "Hesap: " + actor,
          p.title,
          p.steps.length
            ? `${p.steps.length} değişiklik`
            : "Yerel işlem / rapor",
          ...p.steps.map((s) => s.label),
        ].join("\n"),
        stoppable: true,
        progress: p.steps.length && ["category-clear", "category-delete", "channel-bulk-delete"].includes(command)
          ? { total: p.steps.length, completedLabel: "adım doğrulandı." }
          : undefined,
        run: async (signal, reportProgress, reportStatus) => {
          let id = "";
          const cancel = () => {
            if (id) invoke("manager_cancel", { id }).catch(() => {});
          };
          try {
            signal.throwIfAborted();
            id = await client.manager<string>("manager_execute", {
              actor,
              ticket: p.ticket,
            });
            signal.addEventListener("abort", cancel, { once: true });
            if (signal.aborted) cancel();
            for (;;) {
              const r = await invoke<Receipt>("manager_status", { actor, id });
              setReceipt(r);
              reportProgress?.(r.processed);
              if (r.state !== "running") {
                if (r.state !== "succeeded") throw Error(r.message);
                return r.message;
              }
              reportStatus?.(r.message);
              await new Promise((resolve) => setTimeout(resolve, 400));
            }
          } finally {
            signal.removeEventListener("abort", cancel);
          }
        },
        after: () => {
          void load();
        },
      });
    } catch (e) {
      setStatus(String(e));
    } finally {
      lock.current = false;
      onBusy(false);
    }
  }
  return (
    <section className="serverManager">
      <div className="managerTop">
        <div>
          <span className="managerEyebrow">TOPLULUK KONTROLÜ</span>
          <h2>Sunucu Yönetimi</h2>
          <p>
            Kanallar, roller, izinler ve otomasyonlar. İşlemini seç; güncel
            hedefleri birlikte inceleyelim.
          </p>
        </div>
        <GuildPicker
          guilds={guilds}
          adminOnly={!historyKind}
          value={guild}
          onChange={setGuild}
          disabled={busy || loading}
          label="Yönetilecek sunucu"
        />
      </div>
      <div className="managerTabs">
        {groups.map(({ name, icon: Icon }) => (
          <button
            type="button"
            key={name}
            aria-pressed={tab === name}
            disabled={busy}
            onClick={() => {
              setQuery("");
              setTab(name);
              const first = catalog.find((c) => group(c.name) === name);
              if (first) choose(first.name);
            }}
          >
            <Icon size={16} />
            {name}
          </button>
        ))}
      </div>
      {historyKind ? (
        guild ? <GuildHistoryStudio key={actor+guild+historyKind} client={client} actor={actor} guild={guild} guilds={guilds} kind={historyKind} busy={busy} onBusy={onBusy} onOperation={onOperation}/> : <p>Bir sunucu seç.</p>
      ) : !guild ? (
        <div className="empty">
          <Shield />
          <p>Yönetebildiğin bir sunucu bulunamadı.</p>
        </div>
      ) : loading ? (
        <div className="autoLoadHint">
          Kanallar, roller ve yetkilerin yükleniyor…
        </div>
      ) : ctx ? (
        <>
          {tab === "Otomasyonlar" && (
            <div className="automationState">
              <div>
                <strong>
                  {rules?.active
                    ? "Otomasyonlar bu oturumda etkin"
                    : "Otomasyonlar duraklatıldı"}
                </strong>
                <p>
                  Kaydettiğin kurallar yalnız uygulama açıkken çalışır. Yeniden
                  girişte kendiliğinden başlamaz.
                </p>
              </div>
              <button
                className="primary"
                disabled={busy}
                onClick={() => void toggleRules()}
              >
                {rules?.active
                  ? "Bu oturumda duraklat"
                  : "Bu oturumda etkinleştir"}
              </button>
              {rules?.tasks
                .filter((t) => t.guild === guild)
                .map((t) => (
                  <div className="resourceRow" key={t.id}>
                    <div>
                      <strong>
                        {{
                          "remove-role": "Süreli rolün geri alınması",
                          backup: "Sunucu yapısı şablonu",
                          autorole: "Yeni üyelere rol",
                          counter: "Sunucu sayacı",
                        }[t.kind as string] || t.kind}
                      </strong>
                      <small>
                        {t.enabled
                          ? "Etkin kural"
                          : t.last_error
                            ? "Hata nedeniyle duraklatıldı"
                            : "Tamamlandı"}
                        {t.last_error && " · " + t.last_error}
                      </small>
                    </div>
                    {!t.enabled && t.last_error && (
                      <button
                        className="textButton"
                        disabled={busy}
                        onClick={() =>
                          onOperation({
                            title: "Otomasyonu yeniden etkinleştir",
                            detail:
                              "Sunucu " +
                              guild +
                              " · Görev " +
                              t.id +
                              " · " +
                              t.kind +
                              ". Önceki hatanın Discord'daki sonucunu kontrol ederek bu kuralın tekrar çalışmasına izin veriyorsun.",
                            run: async () => {
                              const message = await client.manager<string>(
                                "manager_task",
                                { actor, expected: t, action: "retry" },
                              );
                              await loadRules();
                              return message;
                            },
                          })
                        }
                      >
                        Tekrar etkinleştirmeyi incele
                      </button>
                    )}
                    <button
                      className="textButton"
                      disabled={busy}
                      onClick={() =>
                        onOperation({
                          title: "Otomasyon kuralını kaldır",
                          detail:
                            "Sunucu " +
                            guild +
                            " · Görev " +
                            t.id +
                            " · " +
                            t.kind +
                            ". Yalnız yerel kural kaldırılır; verilmiş roller veya sunucu nesneleri değişmez.",
                          run: async () => {
                            const message = await client.manager<string>(
                              "manager_task",
                              { actor, expected: t, action: "remove" },
                            );
                            await loadRules();
                            return message;
                          },
                        })
                      }
                    >
                      Kuralı kaldır
                    </button>
                  </div>
                ))}
            </div>
          )}
          <div className="managerMetrics">
            <span>
              <b>{ctx.channels.length}</b> kanal
            </span>
            <span>
              <b>{ctx.roles.length}</b> rol
            </span>
            <span className="managerVerified">
              <Shield size={14} /> Yetkiler doğrulandı
            </span>
            <button
              disabled={busy}
              onClick={() => void load()}
              aria-label="Sunucu yönetimini yenile"
            >
              <RefreshCw size={15} />
            </button>
          </div>
          {tab === "Roller ve üyeler" && (
            <div className="managerSubTabs">
              <button
                disabled={busy}
                aria-pressed={!memberMode}
                onClick={() => setMemberMode(false)}
              >
                Sunucu rol işlemleri
              </button>
              <button
                disabled={busy}
                aria-pressed={memberMode && !bulkMode}
                onClick={() => {
                  setMemberMode(true);
                  setBulkMode(false);
                }}
              >
                Üye rolleri
              </button>
              <button
                disabled={busy}
                aria-pressed={memberMode && bulkMode}
                onClick={() => {
                  setMemberMode(true);
                  setBulkMode(true);
                }}
              >
                Seçili kişilere toplu rol
              </button>
            </div>
          )}
          {memberMode && tab === "Roller ve üyeler" ? (
            <div className="managerMembers">
              {!bulkMode ? (
                <MemberRoles
                  client={client}
                  guild={guild}
                  roles={ctx.roles}
                  busy={busy}
                  onBusy={onBusy}
                  onOperation={onOperation}
                />
              ) : (
                <>
                  <BatchManager
                    actor={actor}
                    seedUser={seedUser}
                    client={client}
                    guilds={guilds.filter((g) => g.id === guild)}
                    mode="roles"
                    busy={busy}
                    onBusy={onBusy}
                    onOperation={onOperation}
                    onJob={onJob}
                    onGuilds={() => {}}
                  />
                </>
              )}
            </div>
          ) : (
            <div className="managerLayout">
              <div className="managerActions">
                <label className="entitySearch">
                  <Search size={15} />
                  <input
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Tüm işlemlerde ara…"
                    aria-label="Yönetim işlemi ara"
                  />
                </label>
                {commands.map((c) => (
                  <button
                    disabled={busy}
                    key={c.name}
                    aria-pressed={command === c.name}
                    onClick={() => choose(c.name)}
                  >
                    <span>{titles[c.name] || label(c)}</span>
                    <ArrowUpRight size={14} />
                  </button>
                ))}
                {!commands.length && <p>Aramaya uygun işlem yok.</p>}
              </div>
              <div className="managerForm">
                {selected && (
                  <>
                    <span className="managerEyebrow">
                      {tab.toLocaleUpperCase("tr")}
                    </span>
                    <h3>{titles[command] || label(selected)}</h3>
                    <p>{label(selected, "description")}</p>
                    {command.startsWith("backup-") && <p className="resourceHint">Sunucu şablonları roller, kanallar ve izinler içindir. Mesaj ve medya yedekleri Konuşmalar ve Yedek kasası bölümlerindedir.</p>}
                    <div className="managerFields">
                      {selected.options.map((o: any) => {
                        const current = values[o.name];
                        const set = (v: unknown) =>
                          setValues((old) => ({ ...old, [o.name]: v }));
                        const choices = o.choices || [];
                        const list =
                          o.type === 7
                            ? ctx.channels.filter(
                                (c) =>
                                  !o.channel_types?.length ||
                                  o.channel_types.includes(c.type),
                              )
                            : o.type === 8
                              ? ctx.roles
                              : [];
                        return (
                          <label className="hookInput" key={o.name}>
                            {label(o)}
                            {o.required ? " *" : ""}
                            {o.name === "code" ? (
                              <select
                                disabled={busy}
                                value={String(current || "")}
                                onChange={(e) => set(e.target.value)}
                              >
                                <option value="">Sunucu şablonu seç</option>
                                {backups.map((b) => (
                                  <option key={b.code} value={b.code}>
                                    {b.name} · {b.roles} rol / {b.channels}{" "}
                                    kanal
                                  </option>
                                ))}
                              </select>
                            ) : choices.length || [5, 7, 8].includes(o.type) ? (
                              <select
                                disabled={busy}
                                value={
                                  current === undefined ? "" : String(current)
                                }
                                onChange={(e) => {
                                  if (!e.target.value) {
                                    setValues((old) => {
                                      const next = { ...old };
                                      delete next[o.name];
                                      return next;
                                    });
                                  } else
                                    set(
                                      o.type === 5
                                        ? e.target.value === "true"
                                        : o.type === 4
                                          ? Number(e.target.value)
                                          : e.target.value,
                                    );
                                }}
                              >
                                <option value="">
                                  {o.required ? "Seç" : "Varsayılan"}
                                </option>
                                {o.type === 5 ? (
                                  <>
                                    <option value="true">Evet</option>
                                    <option value="false">Hayır</option>
                                  </>
                                ) : list.length ? (
                                  list.map((item) => (
                                    <option value={item.id} key={item.id}>
                                      {item.type === 4 ? "▤ " : ""}
                                      <UserText>{item.name}</UserText>
                                    </option>
                                  ))
                                ) : (
                                  choices.map((ch: any) => (
                                    <option
                                      key={String(ch.value)}
                                      value={String(ch.value)}
                                    >
                                      {label(ch)}
                                    </option>
                                  ))
                                )}
                              </select>
                            ) : o.name === "names" ? (
                              <textarea
                                disabled={busy}
                                value={String(current || "")}
                                onChange={(e) => set(e.target.value)}
                                placeholder="Her satıra bir kanal adı"
                                rows={5}
                              />
                            ) : (
                              <input
                                disabled={busy}
                                type={
                                  [4, 10].includes(o.type) ? "number" : "text"
                                }
                                value={String(current ?? "")}
                                placeholder={label(o, "description")}
                                onChange={(e) =>
                                  set(
                                    [4, 10].includes(o.type)
                                      ? Number(e.target.value)
                                      : e.target.value,
                                  )
                                }
                              />
                            )}
                          </label>
                        );
                      })}
                    </div>
                    {readOnly ? (
                      <div className="managerReport" aria-live="polite">
                        {report === null ? (
                          <p>
                            Seçimlerin tamamlandığında rapor otomatik görünür.
                          </p>
                        ) : (
                          <ManagerReadout
                            value={report}
                            onBackup={(code) => {
                              setCommand("backup-load");
                              setValues({ code });
                            }}
                          />
                        )}
                      </div>
                    ) : (
                      <button
                        className="primary"
                        disabled={busy}
                        onClick={() => void review()}
                      >
                        Hedefleri incele <ArrowUpRight size={17} />
                      </button>
                    )}
                    <p className="managerFootnote">
                      İnceleme sunucuda değişiklik yapmaz. Uygulamadan önce
                      somut hedef listesi ve onay gösterilir.
                    </p>
                  </>
                )}
              </div>
            </div>
          )}
        </>
      ) : null}
      {status && (
        <div className="workspaceStatus" role="alert">
          {status}
          {!ctx && (
            <button
              className="textButton"
              disabled={busy}
              onClick={() => void load()}
            >
              Tekrar dene
            </button>
          )}
        </div>
      )}
      {receipt && (
        <details className="managerReceipt" open>
          <summary>
            Son işlem · {receipt.processed}/{receipt.total}
          </summary>
          <p role="status">{receipt.message}</p>
          <ul>
            {receipt.results.map((r, i) => (
              <li key={i}>{r}</li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}
function ManagerReadout({
  value,
  onBackup,
}: {
  value: unknown;
  onBackup: (code: string) => void;
}) {
  const data = value as any;
  if (Array.isArray(data))
    return data.length ? (
      <div>
        {data.map((r, i) => (
          <div className="resourceRow" key={r.code || r.id || i}>
            <div>
              <strong>{r.name || "Otomatik rol kuralı"}</strong>
              <small>
                {r.code
                  ? `${r.roles} rol · ${r.channels} kanal`
                  : r.enabled
                    ? "Etkin"
                    : "Duraklatıldı"}
              </small>
            </div>
            {r.code && (
              <button className="textButton" onClick={() => onBackup(r.code)}>
                Geri yükleme için seç
              </button>
            )}
          </div>
        ))}
      </div>
    ) : (
      <p>Bu kapsamda kayıt bulunamadı.</p>
    );
  if (data?.first && data?.second) {
    const labels: Record<number, string> = {
      0: "Davet oluşturma",
      1: "Üyeleri atma",
      2: "Yasaklama",
      3: "Yönetici",
      4: "Kanalları yönetme",
      5: "Sunucuyu yönetme",
      6: "Tepki ekleme",
      10: "Kanalları görme",
      11: "Mesaj gönderme",
      13: "Mesajları yönetme",
      14: "Embed bağlantıları",
      15: "Dosya ekleme",
      16: "Geçmişi görme",
      20: "Sese bağlanma",
      21: "Konuşma",
      28: "Rolleri yönetme",
      29: "Webhook yönetme",
      34: "Konuları yönetme",
      40: "Üyeleri zaman aşımına alma",
    };
    const describe = (n: string) => {
      const bits = BigInt(n || "0");
      const names = Array.from({ length: 64 }, (_, i) => i)
        .filter((i) => bits & (1n << BigInt(i)))
        .map((i) => labels[i] || `İzin ${i}`);
      return names.join(", ") || "Ek izin yok";
    };
    return (
      <div className="templateGrid">
        {[
          [data.first, data.only_first],
          [data.second, data.only_second],
        ].map(([role, bits]) => (
          <article key={role.id}>
            <h4><UserText>{role.name}</UserText></h4>
            <p className="resourceHint">
              Diğer rolden farklı olarak: {describe(bits)}
            </p>
            <small>Rol sırası: {role.position}</small>
          </article>
        ))}
      </div>
    );
  }
  if (Array.isArray(data?.roles) && Array.isArray(data?.channels))
    return (
      <>
        <h4>{data.name}</h4>
        <p>
          {data.roles.length} rol · {data.channels.length} kanal
        </p>
        <div className="templateList">
          {data.channels.map((c: any) => (
            <div className="resourceRow" key={c.id}>
              <span>{c.type === 4 ? "Kategori" : "Kanal"}</span>
              <strong><UserText>{c.name}</UserText></strong>
            </div>
          ))}
        </div>
      </>
    );
  return (
    <details>
      <summary>Rapor verisi</summary>
      <pre>{JSON.stringify(value, null, 2)}</pre>
    </details>
  );
}
