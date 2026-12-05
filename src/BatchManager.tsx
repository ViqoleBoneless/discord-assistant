import { UserText } from "./UserText";
import { notificationGuilds, type GuildNotification } from "./guild-notifications";
import { useState, useEffect, useMemo } from "react";
import { id, type DiscordClient, type Guild, type Role } from "./discord";
import { memberIds, changeRoles, leaveGuilds, type BatchResult } from "./batch";
import type { Operation, OperationJob } from "./OperationDialog";
import { accountOperation } from "./native-operations";
import { Avatar, SelectionToolbar } from "./Pickers";
import { searchMatch } from "./ui-utils";
export function BatchManager({
  client,
  mode,
  seedUser,
  actor,
  guilds,
  busy,
  onBusy,
  onOperation,
  onJob,
  onGuilds,
}: {
  client: DiscordClient;
  mode?: "leave" | "roles";
  seedUser?: string;
  actor?:string;
  guilds: Guild[];
  busy: boolean;
  onBusy: (b: boolean) => void;
  onOperation: (operation: Operation) => void;
  onJob: (job: OperationJob) => void;
  onGuilds: (guilds: Guild[]) => void;
}) {
  const [selected, setSelected] = useState(new Set<string>()),
    [guild, setGuild] = useState(guilds[0]?.id || ""),
    [roles, setRoles] = useState<Role[]>([]),
    [role, setRole] = useState(""),
    [users, setUsers] = useState(""),
    [add, setAdd] = useState(true),
    [error, setError] = useState(""),
    [search, setSearch] = useState(""),
    [accountAction,setAccountAction]=useState<"guilds-leave"|"guilds-mute"|"guilds-unmute">("guilds-leave");
  const [notificationRevision, setNotificationRevision] = useState(0);
  const notificationRequest = useMemo(
    () => mode === "roles" || accountAction === "guilds-leave"
      ? null
      : { client, action: accountAction, revision: notificationRevision },
    [client, mode, accountAction, notificationRevision],
  );
  const [notificationResult, setNotificationResult] = useState<{
    request: NonNullable<typeof notificationRequest>;
  } & ({ rows: GuildNotification[] } | { error: string })>();
  const currentResult = notificationResult?.request === notificationRequest ? notificationResult : undefined;
  const notificationLoading = !!notificationRequest && !currentResult;
  const notifications = currentResult && "rows" in currentResult ? currentResult.rows : null;
  const notificationError = currentResult && "error" in currentResult ? currentResult.error : "";

  useEffect(() => {
    if (!notificationRequest) return;
    const stop = new AbortController();
    setSelected(new Set());
    setError("");
    void notificationRequest.client.guildNotifications(stop.signal)
      .then(rows => {
        if (!stop.signal.aborted) setNotificationResult({ request: notificationRequest, rows });
      })
      .catch(error => {
        if (!stop.signal.aborted) {
          setNotificationResult({
            request: notificationRequest,
            error: error instanceof Error ? error.message : String(error),
          });
        }
      });
    return () => stop.abort();
  }, [notificationRequest]);
  const filteredGuilds = accountAction === "guilds-leave" ? guilds : notifications ? notificationGuilds(guilds, notifications, accountAction) : [];
  const visibleGuilds = filteredGuilds.filter(g=>searchMatch(g.name+" "+g.id,search));
  const eligible = visibleGuilds.filter(g=>accountAction!=="guilds-leave"||!g.owner);
  useEffect(()=>{if(seedUser)setUsers(seedUser)},[seedUser]);
  useEffect(()=>{if(mode!=="roles"||!guild)return;let active=true;client.get<Role[]>("/guilds/"+id(guild)+"/roles").then(rows=>{if(active){if(!Array.isArray(rows))throw Error("Rol listesi okunamadı.");setRoles(rows);}}).catch(e=>{if(active)setError(String(e));});return()=>{active=false};},[client,guild,mode]);
  function receipt(title: string, detail: string) {
    const at = Date.now(),
      key = crypto.randomUUID();
    return (r: BatchResult) =>
      onJob({
        key: key + ":" + r.id,
        at,
        title,
        detail: detail + " / " + r.id,
        outcome: "completed",
        message: r.message,
      });
  }
  return (
    <section
      className="batchManager"
      aria-label={mode === "leave" ? "Toplu Sunucu İşlemleri" : "Toplu rol işlemleri"}
    >
      {!mode && <h2>Toplu hesap ve rol işlemleri</h2>}
      <p className="resourceHint">
        Her işlem alıcılarıyla önizlenir ve ONAYLA ile başlar. Durdur, devam
        eden isteğin sonucundan sonra sırayı keser. Başarısız veya belirsiz
        sonuçta sıra durur; otomatik tekrar yapılmaz.
      </p>
      {mode !== "roles" && (
        <details open>
          <summary>Sunucularım</summary><div className="managerTabs">{[["guilds-leave","Sunucudan ayrıl"],["guilds-mute","Bildirimleri sessize al"],["guilds-unmute","Bildirimleri aç"]].map(([action,title])=><button key={action} aria-pressed={accountAction===action} disabled={busy} onClick={()=>{setAccountAction(action as typeof accountAction);setSelected(new Set());}}>{title}</button>)}</div>
          <div role="status" aria-atomic="true">
            {notificationLoading && (
              <div className="notificationRead">
                <strong>Sunucuların bildirim ayarları yükleniyor…</strong>
                <div className="notificationReadTrack" aria-hidden="true" />
                <p>Discord’dan bildirim ayarları bekleniyor. Bu işlem 20 saniyeye kadar sürebilir.</p>
              </div>
            )}
            {notificationError && (
              <div className="notificationRead">
                <strong>Bildirim durumları yüklenemedi.</strong>
                <p>{notificationError}</p>
              </div>
            )}
          </div>
          <label className="entitySearch" hidden={notificationLoading || !!notificationError}>
            Sunucu ara
            <input aria-label="Sunucu adı veya kimliği ara" placeholder="Sunucu adı veya kimliği" value={search} disabled={busy} onChange={e=>setSearch(e.target.value)}/>
          </label>
          {accountAction !== "guilds-leave" && !notificationLoading && (
            <div className="fieldTools">
              <button className="textButton" disabled={busy} onClick={() => setNotificationRevision(n => n + 1)}>
                Bildirim durumlarını yenile
              </button>
              {notifications && <span role="status">{visibleGuilds.length} uygun sunucu</span>}
            </div>
          )}
          <div hidden={notificationLoading || !!notificationError}>
            <SelectionToolbar selected={selected} ids={eligible.map(g=>g.id)} onChange={setSelected} disabled={busy}/>
            <div className="dmRecipients batchGuildPicker">
              {visibleGuilds.map((g) => (
                <label key={g.id} className="entityRow">
                  <input
                    type="checkbox"
                    disabled={
                      busy || (accountAction === "guilds-leave" && !!g.owner)
                    }
                    checked={selected.has(g.id)}
                    onChange={() =>
                      setSelected((old) => {
                        const next = new Set(old);
                        next.has(g.id) ? next.delete(g.id) : next.add(g.id);
                        return next;
                      })
                    }
                  />
                  <Avatar item={g}/>
                  <span>
                    <UserText>{g.name}</UserText>
                    <small>{g.owner ? (accountAction === "guilds-leave"?"Sunucu sahibi · ayrılma kapalı":"Sunucu sahibi") : g.id}</small>
                  </span>
                </label>
              ))}
            </div>
            <button
              className="primary"
              disabled={busy || notificationLoading || (accountAction !== "guilds-leave" && !notifications) || !selected.size}
              onClick={async () => {
                onBusy(true);setError("");
                try{const who=actor||(await client.get<{id:string}>("/users/@me")).id;const op=await accountOperation(client,who,accountAction,[...selected]);op.after=()=>{setSelected(new Set());setNotificationRevision(n=>n+1);void client.guilds().then(onGuilds).catch(e=>setError(String(e)));};onOperation(op);}catch(e){setError(String(e));}finally{onBusy(false);}
              }}
            >
              {accountAction==="guilds-leave"?"Ayrılmayı incele":"Bildirim değişikliğini incele"} · {selected.size}
            </button>
          </div>
        </details>
      )}
      {mode !== "leave" && (
        <details open={mode === "roles"}>
          <summary>Birden fazla üyeye rol ver / kaldır</summary>
          <div className="templateGrid">
            <label className="hookInput">
              Sunucu
              <select
                value={guild}
                disabled={busy}
                onChange={(e) => {
                  setGuild(e.target.value);
                  setRoles([]);
                  setRole("");
                }}
              >
                {guilds.map((g) => (
                  <option key={g.id} value={g.id}>
                    <UserText>{g.name}</UserText>
                  </option>
                ))}
              </select>
            </label>
            <button
              className="textButton"
              disabled={busy || !guild}
              onClick={async () => {
                onBusy(true);
                setError("");
                try {
                  const rows = await client.get<Role[]>(
                    "/guilds/" + id(guild) + "/roles",
                  );
                  if (!Array.isArray(rows))
                    throw Error("Rol listesi geçersiz.");
                  setRoles(rows);
                } catch (e) {
                  setError((e as Error).message);
                } finally {
                  onBusy(false);
                }
              }}
            >
              Rolleri oku
            </button>
          </div>
          <label className="hookInput">
            Rol
            <select
              disabled={busy}
              value={role}
              onChange={(e) => setRole(e.target.value)}
            >
              <option value="">Rol seç</option>
              {roles
                .filter(
                  (r) =>
                    r.id !== guild &&
                    !(r as Role & { managed?: boolean }).managed,
                )
                .map((r) => (
                  <option key={r.id} value={r.id}>
                    <UserText>{r.name}</UserText>
                  </option>
                ))}
            </select>
          </label>
          <label className="hookInput">
            Üye kimlikleri · her satıra bir kimlik
            <textarea
              rows={5}
              value={users}
              disabled={busy}
              onChange={(e) => setUsers(e.target.value)}
            />
          </label>
          <label className="hookInput">
            İşlem
            <select
              value={add ? "add" : "remove"}
              disabled={busy}
              onChange={(e) => setAdd(e.target.value === "add")}
            >
              <option value="add">Rol ver</option>
              <option value="remove">Rol kaldır</option>
            </select>
          </label>
          <button
            className="primary"
            disabled={busy || !role || !users.trim()}
            onClick={() => {
              try {
                const targets = memberIds(users);
                const roleName = roles.find((r) => r.id === role)?.name || role;
                onOperation({
                  title: add
                    ? "Seçilen üyelere rol ver"
                    : "Seçilen üyelerden rol kaldır",
                  stoppable: true,
                  detail:
                    "Sunucu " +
                    guild +
                    " / Rol " +
                    roleName +
                    " / Üyeler: " +
                    targets.join(", ") +
                    ". Bütün üyeler yazma başlamadan önce doğrulanır; her üye uygulanmadan hemen önce tekrar okunur.",
                  run: async (signal) => {
                    const results = await changeRoles(
                      client,
                      guild,
                      role,
                      targets,
                      add,
                      signal,
                      receipt("Toplu rol değişikliği", roleName),
                    );
                    return (
                      results.length +
                      "/" +
                      targets.length +
                      " üye sonucu doğrulandı." +
                      (signal.aborted ? " Durduruldu." : "")
                    );
                  },
                });
              } catch (e) {
                setError((e as Error).message);
              }
            }}
          >
            Rol değişikliğini incele
          </button>
        </details>
      )}
      <p className="workspaceStatus" role="status">
        {error}
      </p>
    </section>
  );
}
