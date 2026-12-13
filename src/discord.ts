import {canonical,roleFields,channelFields,type SnapshotChange} from "./snapshot-diff.ts";
import { readGuildNotifications } from "./guild-notifications.ts";
import { saveBlob } from "./file-save.ts";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { appFetch } from "./network.ts";
import { customStatusPayload } from "./custom-status.ts";
import { RateLimits } from "./rate-limit.ts";
import { PendingReads } from "./pending-reads.ts";
import { readOnlineMembers } from "./online-recipients.ts";
export class DiscordError extends Error {
  status: number;
  code?: number;
  constructor(message: string, status: number, code?:number) {
    super(message);
    this.status = status;
    this.code = code;
  }
}
export type User = {
  id: string;
  username: string;
  global_name?: string | null;
  bot?: boolean;
  discriminator?: string;
  avatar?: string | null;
};
export type Guild = { id: string; name: string; icon?: string | null; owner?: boolean; permissions?: string };
export type Member = { user: User; nick?: string | null; roles: string[] };
export type Relationship = { id: string; type: number; user: User };
export type Channel = {
  id: string;
  name: string;
  type: number;
  position?: number;
  topic?: string | null;
  guild_id?: string;
  parent_id?: string | null;
  recipients?: User[];
  thread_metadata?: { archived: boolean; archive_timestamp: string };
};
export type Role = {
  id: string;
  name: string;
  color: number;
  permissions: string;
  position: number;
};
export type Emoji = { id: string; name: string; animated?: boolean };
export type Message = {
  id: string;
  content: string;
  timestamp: string;
  author: User;
  [key: string]: unknown;
};
export type GuildImageSearchPage =
  | { indexing: true; retryAfter: number }
  | { indexing: false; messages: Message[]; historicalIndexing: boolean };
export function id(value: string) {
  if (typeof value !== "string") throw Error("Geçersiz Discord kimliği.");
  if (!/^[1-9]\d{0,19}$/.test(value) || BigInt(value) > 18446744073709551615n)
    throw Error("Geçersiz Discord kimliği.");
  return value;
}
export class DiscordClient {
  private token: string;
  private transport: typeof fetch;
  private controller = new AbortController();
  private tail: Promise<unknown> = Promise.resolve();
  private limits = new RateLimits();
  private reads = new PendingReads();
  constructor(token: string, transport: typeof fetch = appFetch) {
    this.token = token.trim();
    this.transport = transport;
    if (!this.token || /[\r\n]/.test(this.token))
      throw Error("Geçerli bir erişim anahtarı gir.");
  }
  close() {
    this.controller.abort();
    this.reads.clear();
    this.token = "";
  }
  async guildNotifications(signal: AbortSignal) {
    if (this.isBot) throw Error("Bildirim ayarları için kullanıcı hesabıyla giriş yap.");
    return readGuildNotifications(this.token, signal);
  }
  get isBot() { return /^Bot\s/i.test(this.token); }
  onlineMembers(account: string, guild: string, signal: AbortSignal) {
    if (!this.token || this.isBot) throw Error("Discord'daki kullanıcı hesabınla giriş yap.");
    return readOnlineMembers(this.token, account, guild, signal);
  }
  async manager<T>(command: "account_prepare"|"manager_context"|"manager_prepare"|"manager_execute"|"manager_status"|"manager_cancel"|"manager_report"|"manager_task"|"manager_tick"|"manager_automations",args:Record<string,unknown>):Promise<T>{
    this.reads.clear();
    if(!isTauri())throw Error("Sunucu yönetiminin Rust motoru Windows uygulamasında kullanılabilir.");
    if(!this.token)throw Error("Oturum kapalı.");
    return invoke<T>(command,{...args,authorization:this.token});
  }
  async get<T>(path: string): Promise<T> {
    if(/^\/channels\/[1-9]\d{0,19}\/users\/@me\/threads\/archived\/private\?limit=100(?:&before=[1-9]\d{0,19})?$/.test(path))return this.request<T>(path,"GET");
    if(/^\/invites\/[A-Za-z0-9_-]{2,100}\?with_counts=true&with_expiration=true$|^\/guilds\/[1-9]\d{0,19}\/(stickers|soundboard-sounds)$/.test(path))return this.request<T>(path,"GET");
    if(/^\/guilds\/[1-9]\d{0,19}\/(webhooks|invites|auto-moderation\/rules)$/.test(path))return this.request<T>(path,"GET");
    if (
      /^\/users\/[1-9]\d{0,19}(?:\/profile(?:\?with_mutual_guilds=false&with_mutual_friends_count=false)?)?$|^\/guilds\/[1-9]\d{0,19}(?:\?with_counts=true|\/members\?limit=1000(?:&after=[1-9]\d{0,19})?)?$/.test(
        path,
      )
    )
      return this.request<T>(path, "GET");
    if (
      /^\/users\/@me\/channels$|^\/channels\/[1-9]\d{0,19}$|^\/guilds\/[1-9]\d{0,19}\/threads\/active$|^\/channels\/[1-9]\d{0,19}\/threads\/archived\/(?:public|private)\?limit=100(?:&before=[0-9A-Fa-fTZ:.%+-]{1,64})?$/.test(
        path,
      )
    )
      return this.request<T>(path, "GET");
    if (
      /^\/users\/@me\/relationships$|^\/guilds\/[1-9]\d{0,19}\/members\/[1-9]\d{0,19}$/.test(
        path,
      )
    )
      return this.request<T>(path, "GET");
    if (
      !/^\/users\/@me(?:\/guilds\?limit=200(?:&after=[1-9]\d{0,19})?)?$|^\/guilds\/[1-9]\d{0,19}\/(?:channels|roles|emojis)$|^\/channels\/[1-9]\d{0,19}\/messages\?limit=100(?:&before=[1-9]\d{0,19})?$/.test(
        path,
      )
    )
      throw Error("Desteklenmeyen Discord isteği.");
    return this.request<T>(path, "GET");
  }
  auditPage<T>(guild: string, before: string, signal: AbortSignal) {
    return this.request<T>(`/guilds/${id(guild)}/audit-logs?limit=100${before?'&before='+id(before):''}`, 'GET', signal);
  }
  bansPage<T>(guild: string, after: string, signal: AbortSignal) {
    return this.request<T>(`/guilds/${id(guild)}/bans?limit=1000${after?'&after='+id(after):''}`, 'GET', signal);
  }
  guildBan(guild: string, user: string, signal: AbortSignal) {
    return this.request<{user:User;reason:string|null}|null>(`/guilds/${id(guild)}/bans/${id(user)}`, 'GET', signal);
  }
  async createBan(guild: string, user: string, reason: string, signal: AbortSignal) {
    await this.request(`/guilds/${id(guild)}/bans/${id(user)}`, 'PUT', signal, {delete_message_seconds:0}, reason);
    const result=await this.guildBan(guild,user,signal);
    if(result?.user.id!==user)throw Error('Ban sonucu doğrulanamadı. Hedef sunucudaki listeyi kontrol et.');
  }
  createSound<T>(guild: string, name: string, sound: string, volume: number, signal: AbortSignal) {
    if(name.trim().length<2||name.trim().length>32||!/^data:audio\/(mpeg|ogg);base64,[A-Za-z0-9+/]+=*$/.test(sound)||sound.length>700000||!Number.isFinite(volume)||volume<0||volume>1)throw Error('Soundboard dosyası veya adı geçersiz.');
    return this.request<T>(`/guilds/${id(guild)}/soundboard-sounds`, 'POST', signal, {name:name.trim(),sound,volume});
  }
  async message(channel: string, message: string) {
    return this.request<Message | null>(
      "/channels/" + id(channel) + "/messages/" + id(message),
      "GET",
    );
  }
  async customStatus(text: string, emoji: string, clear: boolean, signal: AbortSignal) {
    if (this.isBot) throw Error("Özel durum kullanıcı hesabı gerektirir.");
    return this.request<"updated">("/users/@me/settings", "PATCH", signal, customStatusPayload(text, emoji, clear));
  }
  async around(channel:string,message:string){return this.request<Message[]>("/channels/"+id(channel)+"/messages?around="+id(message)+"&limit=1","GET");}
  async deleteMessage(channel: string, message: string, signal: AbortSignal) {
    return this.request<"deleted" | "missing">(
      "/channels/" + id(channel) + "/messages/" + id(message),
      "DELETE",
      signal,
    );
  }
  async leaveGuild(guild: string, signal: AbortSignal) {
    return this.request<"deleted">(
      "/users/@me/guilds/" + id(guild),
      "DELETE",
      signal,
    );
  }
  async removeRelationship(user: string, signal: AbortSignal) {
    return this.request<"deleted">(
      "/users/@me/relationships/" + id(user),
      "DELETE",
      signal,
    );
  }
  async setRelationship(user: string, block: boolean, signal: AbortSignal) {
    return this.request<"updated">(
      "/users/@me/relationships/" + id(user),
      "PUT",
      signal,
      block ? { type: 2 } : {},
    );
  }
  async inviteFriend(
    username: string,
    discriminator: number | null,
    signal: AbortSignal,
  ) {
    return this.request<"updated">("/users/@me/relationships", "POST", signal, {
      username,
      discriminator,
    });
  }
  async memberRole(
    guild: string,
    user: string,
    role: string,
    add: boolean,
    signal: AbortSignal,
  ) {
    return this.request<"deleted" | "updated">(
      "/guilds/" + id(guild) + "/members/" + id(user) + "/roles/" + id(role),
      add ? "PUT" : "DELETE",
      signal,
    );
  }
  async createRole(
    guild: string,
    payload: Record<string, unknown>,
    signal: AbortSignal,
  ) {
    return this.request<Role>(
      "/guilds/" + id(guild) + "/roles",
      "POST",
      signal,
      payload,
    );
  }
  async restoreSnapshotFields(guild:string,row:SnapshotChange,signal:AbortSignal){
    id(guild);id(row.id);if(row.change!=="changed")throw Error("Yalnızca mevcut nesne ayarları geri yüklenebilir.");
    const allowed=row.kind==="role"?roleFields:channelFields;
    const fields=row.fields.filter(f=>f.restorable);if(!fields.length||fields.some(f=>!allowed.includes(f.key)||f.before===undefined))throw Error("Geri yükleme alanı geçersiz.");
    const path=row.kind==="role"?"/guilds/"+guild+"/roles/"+row.id:"/channels/"+row.id;
    const live:any=row.kind==="role"?(await this.get<Role[]>("/guilds/"+guild+"/roles")).find(r=>r.id===row.id):await this.get(path);
    if(!live||live.id!==row.id||row.kind==="role"&&live.managed||row.kind==="channel"&&live.guild_id!==guild)throw Error("Nesne bulunamadı veya hedef sunucu uyuşmuyor.");
    for(const f of fields)if(canonical(live[f.key])!==canonical(f.after))throw Error("Canlı değer değişti: "+row.name+" / "+f.key+". Yeni görüntü alıp karşılaştır.");
    const payload=Object.fromEntries(fields.map(f=>[f.key,f.before]));const receipt=await this.request<any>(path,"PATCH",signal,payload);
    if(receipt?.id!==row.id||fields.some(f=>canonical(receipt[f.key])!==canonical(f.before)))throw Error("Geri yükleme sonucu doğrulanamadı; canlı sunucuyu kontrol et. Otomatik tekrar yapılmadı.");
  }
  async updateEveryone(guild:string,permissions:string,signal:AbortSignal){
    if(!/^\d{1,20}$/.test(permissions)||BigInt(permissions)>18446744073709551615n||BigInt(permissions)&8n)throw Error("Temel izin değeri geçersiz.");
    const role = await this.request<Role>("/guilds/"+id(guild)+"/roles/"+id(guild),"PATCH",signal,{permissions});
    if (role?.id !== guild || role.permissions !== permissions) throw Error("Temel izin makbuzu doğrulanamadı.");
    return role;
  }
  async openDM(recipient: string, signal: AbortSignal) {
    return this.request<{ id: string; type: number; recipients: User[] }>(
      "/users/@me/channels",
      "POST",
      signal,
      { recipient_id: id(recipient) },
    );
  }
  async createEmoji(
    guild: string,
    name: string,
    image: string,
    signal: AbortSignal,
  ) {
    return this.request<Emoji>(
      "/guilds/" + id(guild) + "/emojis",
      "POST",
      signal,
      { name, image },
    );
  }
  async sendDM(
    channel: string,
    content: string,
    nonce: string,
    signal: AbortSignal,
  ) {
    if (
      !content.trim() ||
      content.length > 2000 ||
      !/^[a-zA-Z0-9_-]{1,25}$/.test(nonce)
    )
      throw Error("DM mesajı veya işlem kimliği geçersiz.");
    return this.request<Message>(
      "/channels/" + id(channel) + "/messages",
      "POST",
      signal,
      { content, nonce, enforce_nonce: true, allowed_mentions: { parse: [] } },
    );
  }
  async createChannel(
    guild: string,
    payload: Record<string, unknown>,
    signal: AbortSignal,
  ) {
    return this.request<Channel>(
      "/guilds/" + id(guild) + "/channels",
      "POST",
      signal,
      payload,
    );
  }
  private request<T>(
    path: string,
    method: "GET" | "DELETE" | "PUT" | "POST" | "PATCH",
    stop?: AbortSignal,
    payload?: Record<string, unknown>,
    reason?: string,
  ): Promise<T> {
    if (method !== "GET") this.reads.clear();
    // Keep history scans and individually cancellable operations independent.
    if (method === "GET" && !stop && !path.includes("/messages"))
      return this.reads.run(path, () => this.enqueueRequest<T>(path, method));
    return this.enqueueRequest<T>(path, method, stop, payload, reason);
  }

  private async enqueueRequest<T>(
    path: string,
    method: "GET" | "DELETE" | "PUT" | "POST" | "PATCH",
    stop?: AbortSignal,
    payload?: Record<string, unknown>,
    reason?: string,
  ): Promise<T> {
    const task = this.tail.then(async () => {
      stop?.throwIfAborted();
      this.controller.signal.throwIfAborted();
      await this.limits.wait(method, path, [stop, this.controller.signal]);
      const abort = new AbortController();
      const cancelled = () => abort.abort();
      this.controller.signal.addEventListener("abort", cancelled, {
        once: true,
      });
      const timer = setTimeout(() => abort.abort(), 20000);
      let authenticationFailed = false;
      try {
        const r = await this.transport("https://discord.com/api/v10" + path, {
          method,
          headers: {
            Authorization: this.token,
            ...(payload ? { "Content-Type": "application/json" } : {}),
            ...(reason ? {'X-Audit-Log-Reason':encodeURIComponent(reason.slice(0,512))} : {}),
          },
          body: payload ? JSON.stringify(payload) : undefined,
          credentials: "omit",
          redirect: "error",
          referrerPolicy: "no-referrer",
          signal: abort.signal,
        });
        if (r.status !== 429) this.limits.observe(method, path, r.status, r.headers);
        if (r.status === 401) {
          authenticationFailed = true;
          this.close();
          throw Error("Oturum geçersiz. Yeniden bağlan.");
        }
        if (r.status === 403){const body=await r.json().catch(()=>null);throw new DiscordError("Bu işlem için erişim izni yok.",403,body?.code);}
        if (r.status === 400 && path.startsWith("/users/@me/relationships")) {
          const data = await r.json().catch(() => null);
          throw new DiscordError(
            data?.captcha_key
              ? "Discord ek doğrulama istiyor. İşlemi resmi Discord istemcisinde tamamla."
              : "Arkadaşlık işlemi reddedildi. Kullanıcı adını ve ilişki durumunu kontrol et.",
            400,
          );
        }
        if (r.status === 404 && /^\/guilds\/\d+\/bans\/\d+$/.test(path)) {
          const body=await r.json().catch(()=>null);
          if(method==='GET' && body?.code===10026)return null as T;
          throw new DiscordError('Ban kaydı bulunamadı veya sunucuya erişilemiyor.',404,body?.code);
        }
        if (r.status === 404 && /^\/channels\/\d+\/messages\/\d+$/.test(path)) {
          const body = await r.json().catch(() => null);
          if (body?.code === 10008)
            return (method === "DELETE" ? "missing" : null) as T;
          throw Error("Kanal veya mesaj bulunamadı.");
        }
        if (r.status === 429) {
          const data = await r.json().catch(() => null);
          this.limits.observe(method, path, r.status, r.headers, data);
          throw new DiscordError(
            "Discord hız sınırı. Bir süre sonra yeniden dene.",
            429,
          );
        }
        if (method !== "GET" && r.status >= 500)
          throw Error(
            "İşlem sonucu doğrulanamadı. Discord’daki durumu kontrol et.",
          );
        if (!r.ok)
          throw new DiscordError(
            "Discord kaynağı okunamadı (HTTP " + r.status + ").",
            r.status,
          );
        if (
          method === "POST" &&
          path === "/users/@me/relationships" &&
          r.status === 204
        )
          return "updated" as T;
        if (path === "/users/@me/settings" && method === "PATCH" && r.status === 200) {
          const response = await r.json();
          const actual = response?.custom_status, expected = payload?.custom_status as {text: string; emoji_name?: string} | null;
          if ((expected === null && actual === null) ||
              (expected && actual?.text === expected.text && (actual.emoji_name || "") === (expected.emoji_name || "")))
            return "updated" as T;
          throw Error("Durum değişikliği doğrulanamadı. Discord profilindeki sonucu kontrol et; otomatik tekrar yapılmadı.");
        }
        if (method === "PATCH" && /^(\/guilds\/[1-9]\d{0,19}\/roles\/[1-9]\d{0,19}|\/channels\/[1-9]\d{0,19})$/.test(path) && r.status === 200) {
          const role = await r.json();
          this.controller.signal.throwIfAborted();
          return role as T;
        }
        if (method !== "GET" && method !== "POST") {
          if (r.status === 204)
            return (method === "DELETE" ? "deleted" : "updated") as T;
          throw Error(
            "İşlem sonucu doğrulanamadı. Discord’daki durumu kontrol et.",
          );
        }
        const data = await r.json();
        this.controller.signal.throwIfAborted();
        return data as T;
      } catch (e) {
        if (authenticationFailed)
          throw new DiscordError(
            "Erişim anahtarı geçersiz veya süresi dolmuş. Bağlantı türünü ve tokeni kontrol et.",
            401,
          );
        if (this.controller.signal.aborted) throw Error("Oturum kapatıldı.");
        if (
          method !== "GET" &&
          (e instanceof TypeError || abort.signal.aborted)
        )
          throw Error(
            "İşlem sonucu doğrulanamadı. Discord’daki durumu kontrol et.",
          );
        if (e instanceof TypeError || abort.signal.aborted)
          throw Error("Bağlantı kurulamadı veya zaman aşımına uğradı.");
        throw e;
      } finally {
        clearTimeout(timer);
        this.controller.signal.removeEventListener("abort", cancelled);
      }
    });
    this.tail = task.catch(() => {});
    return task;
  }
  async guilds() {
    const all: Guild[] = [];
    let after = "";
    for (let i = 0; i < 50; i++) {
      const page = await this.get<Guild[]>(
        "/users/@me/guilds?limit=200" + (after ? "&after=" + after : ""),
      );
      if (
        !Array.isArray(page) ||
        page.some(
          (g) => !g || typeof g.name !== "string" || typeof g.id !== "string",
        )
      )
        throw Error("Sunucu yanıtı okunamadı.");
      page.forEach((g) => id(g.id));
      all.push(...page);
      if (page.length < 200) return all;
      const next = page
        .map((g) => id(g.id))
        .sort((a, b) => (BigInt(a) > BigInt(b) ? 1 : -1))
        .at(-1)!;
      if (after && BigInt(next) <= BigInt(after))
        throw Error("Sunucu listesi ilerlemiyor.");
      after = next;
    }
    throw Error("Sunucu listesi 10000 kayıt sınırını aştı.");
  }
  async searchGuildImages(guild: string, author: string, minId: string, maxId: string, signal: AbortSignal): Promise<GuildImageSearchPage> {
    const path = `/guilds/${id(guild)}/messages/search?author_id=${id(author)}&min_id=${id(minId)}&max_id=${id(maxId)}&has=image&sort_by=timestamp&sort_order=desc&limit=25`;
    const data = await this.request<{ code?: number; retry_after?: number; messages?: unknown; doing_deep_historical_index?: boolean }>(path, "GET", signal);
    if (data?.code === 110000) {
      const retry = data.retry_after;
      return { indexing: true, retryAfter: typeof retry === "number" && Number.isFinite(retry) && retry > 0 ? retry : 0.5 };
    }
    if (!Array.isArray(data?.messages) || data.messages.length > 25) throw Error("Sunucu arama yanıtı doğrulanamadı.");
    const messages: Message[] = data.messages.map(group => {
      if (!Array.isArray(group) || group.length === 0) throw Error("Sunucu arama sonucu doğrulanamadı.");
      const hits = group.length === 1 ? group : group.filter(message => message?.hit === true);
      const message = hits[0];
      if (hits.length !== 1 || !message?.author || typeof message.content !== "string" || typeof message.timestamp !== "string" ||
          (message.guild_id !== undefined && message.guild_id !== guild)) throw Error("Sunucu arama sonucu doğrulanamadı.");
      id(message.id);
      id(message.channel_id);
      id(message.author.id);
      return message;
    });
    return { indexing: false, messages, historicalIndexing: data.doing_deep_historical_index === true };
  }

  async messages(channel: string, before = "", signal?: AbortSignal) {
    const rows = await this.request<Message[]>(
      "/channels/" +
        id(channel) +
        "/messages?limit=100" +
        (before ? "&before=" + id(before) : ""),
      "GET",
      signal,
    );
    if (
      !Array.isArray(rows) ||
      rows.some(
        (m) =>
          !m ||
          typeof m.content !== "string" ||
          typeof m.timestamp !== "string" ||
          !m.author ||
          typeof m.author.username !== "string",
      )
    )
      throw Error("Mesaj yanıtı okunamadı.");
    rows.forEach((m) => id(m.id));
    return rows;
  }
}
export function downloadJson(name: string, data: unknown) {
  return saveBlob(name, new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
}
