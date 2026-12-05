import type { Guild } from "./discord.ts";
export type GuildNotification = {guild_id: string; muted: boolean; mute_config?: {end_time?: string | null} | null};
export function isGuildMuted(setting: GuildNotification, now = Date.now()) {
  if (!setting.muted) return false;
  const end = setting.mute_config?.end_time;
  return !end || !Number.isFinite(Date.parse(end)) || Date.parse(end) > now;
}
export function notificationEntries(value: unknown): GuildNotification[] {
  const list = Array.isArray(value) ? value : (value as {entries?: unknown; partial?: boolean})?.partial === false ? (value as {entries: unknown}).entries : null;
  if (!Array.isArray(list) || list.some(s => !s || (s.guild_id !== null && typeof s.guild_id !== "string") || typeof s.muted !== "boolean")) throw Error("Sunucu bildirim durumları okunamadı.");
  return list.filter(s => s.guild_id !== null);
}
// Guild notification settings are delivered in Gateway READY, not a REST GET endpoint.
export function readGuildNotifications(token: string, signal: AbortSignal, create = (url: string) => new WebSocket(url)): Promise<GuildNotification[]> {
  return new Promise((resolve, reject) => {
    signal.throwIfAborted();
    const socket = create("wss://gateway.discord.gg/?v=10&encoding=json");
    let heartbeat: ReturnType<typeof setInterval> | undefined;
    let sequence: number | null = null, done = false;
    const finish = (error?: Error, rows?: GuildNotification[]) => {
      if (done) return; done = true;
      clearTimeout(timeout); clearInterval(heartbeat); signal.removeEventListener("abort", abort);
      socket.close(); error ? reject(error) : resolve(rows!);
    };
    const abort = () => finish(new Error("Bildirim durumlarını okuma durduruldu."));
    const timeout = setTimeout(() => finish(new Error("Bildirim durumları okunurken zaman aşımı. Yeniden dene.")), 20000);
    signal.addEventListener("abort", abort, {once:true});
    socket.onerror = () => finish(new Error("Discord bildirim bağlantısı kurulamadı."));
    socket.onclose = () => { if (!done) finish(new Error("Discord bildirim bağlantısı kapandı.")); };
    socket.onmessage = event => {
      if (done) return;
      try {
        const payload = JSON.parse(event.data);
        if (typeof payload.s === "number") sequence = payload.s;
        if (payload.op === 10) {
          const interval = payload.d?.heartbeat_interval;
          if (!Number.isFinite(interval) || interval < 1000) throw Error("Discord bağlantı aralığı geçersiz.");
          clearInterval(heartbeat);
          heartbeat = setInterval(() => socket.send(JSON.stringify({op:1,d:sequence})), interval);
          socket.send(JSON.stringify({op:2,d:{token,capabilities:0,properties:{os:"Windows",browser:"DiscordAsistan",device:"DiscordAsistan"},compress:false}}));
        } else if (payload.op === 1) socket.send(JSON.stringify({op:1,d:sequence}));
        else if (payload.op === 9 || payload.op === 7) throw Error("Discord bildirim oturumunu kabul etmedi. Yeniden dene.");
        else if (payload.t === "READY") finish(undefined, notificationEntries(payload.d?.user_guild_settings));
      } catch (error) { finish(error instanceof Error ? error : new Error("Bildirim verisi okunamadı.")); }
    };
    if (signal.aborted) abort();
  });
}
export function notificationGuilds(guilds: Guild[], settings: GuildNotification[], action: string, now = Date.now()) {
  const states = new Map(settings.map(s => [s.guild_id, isGuildMuted(s, now)]));
  return guilds.filter(g => action === "guilds-leave" || (states.get(g.id) ?? false) === (action === "guilds-unmute"));
}
