import { privateChannels } from "./discovery.ts";
import { DiscordError, id, type Channel, type DiscordClient, type Message, type User } from "./discord.ts";
import { resolveDmTarget } from "./dm-target.ts";
import { relationships } from "./people.ts";

type IncidentClient = Pick<DiscordClient, "get" | "guilds" | "messages" | "openDM" | "searchGuildImages">;
export type IncidentMatch = { message: Message; channel: string; location: string };
export type IncidentSearchStage = "dm" | "friend" | "guild" | "index" | "lookup";

const discordEpoch = 1_420_070_400_000;
const snowflakeAt = (time: number) => BigInt(time - discordEpoch) << 22n;

async function waitForIndex(seconds: number, signal: AbortSignal) {
  signal.throwIfAborted();
  await new Promise<void>((resolve, reject) => {
    const cancel = () => {
      clearTimeout(timer);
      reject(signal.reason);
    };
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", cancel);
      resolve();
    }, Math.ceil(seconds * 1000));
    signal.addEventListener("abort", cancel, { once: true });
  });
}

export function incidentRange(from: string, to: string) {
  const start = new Date(from).getTime();
  const end = new Date(to).getTime() + 60_000;
  if (!Number.isFinite(start) || !Number.isFinite(end) || start < discordEpoch || start >= end)
    return null;
  return { start, end };
}

export type ImageAttachment = { filename?: string; url?: string; size?: number; width?: number; height?: number };

export function imageAttachments(message: Message) {
  if (!Array.isArray(message.attachments)) return [];
  return message.attachments.filter((file): file is ImageAttachment => {
    if (!file || typeof file !== "object") return false;
    if (typeof file.content_type === "string" && file.content_type !== "application/octet-stream")
      return /^image\//i.test(file.content_type);
    return typeof file.filename === "string" && /\.(?:apng|avif|bmp|gif|heic|heif|ico|jpe?g|png|svg|tiff?|webp)$/i.test(file.filename);
  });
}

export function imagePreviewUrl(value: unknown) {
  if (typeof value !== "string") return undefined;
  try {
    const url = new URL(value);
    if (url.origin === "https://cdn.discordapp.com" || url.origin === "https://media.discordapp.net") {
      if (!url.username && !url.password && url.pathname.startsWith("/attachments/")) return url.href;
    }
  } catch { /* Invalid attachment URL. */ }
  return undefined;
}

export async function scanIncident(
  api: IncidentClient,
  actor: string,
  range: NonNullable<ReturnType<typeof incidentRange>>,
  signal: AbortSignal,
  report: (stage: IncidentSearchStage, location: string) => void,
) {
  id(actor);
  const matches = new Map<string, IncidentMatch>();
  const visited = new Set<string>();
  const listedFriends = new Set<string>();
  let knownChannels: Channel[] = [];
  let remainingFriends: User[] = [];
  const issues: string[] = [];
  let scanned = 0;
  let searchedGuilds = 0;
  const oldest = snowflakeAt(range.start);
  const newest = snowflakeAt(range.end);
  const minId = (oldest > 1n ? oldest - 1n : 1n).toString();
  function recordError(location: string, error: unknown) {
    signal.throwIfAborted();
    const status = (error as { status?: number })?.status;
    if (status === 401 || status === 429) throw error;
    issues.push(`${location} · ${error instanceof Error ? error.message : String(error)}`);
  }
  function addMatch(message: Message, channel: string, location: string) {
    const time = Date.parse(message.timestamp);
    if (message.author.id === actor && time >= range.start && time < range.end && imageAttachments(message).length)
      matches.set(message.id, { channel, location, message: { ...message, channel_id: channel } });
  }
  async function scanDm(channel: string, location: string) {
    if (visited.has(channel)) return;
    visited.add(channel);
    signal.throwIfAborted();
    report("dm", location);
    let before = newest;
    while (true) {
      const rows = await api.messages(channel, before.toString(), signal);
      signal.throwIfAborted();
      let next = before;
      for (const message of rows) {
        const snowflake = BigInt(id(message.id));
        if (snowflake >= before || (message.channel_id !== undefined && message.channel_id !== channel))
          throw Error("Mesaj sayfası doğrulanamadı.");
        if (snowflake < next) next = snowflake;
        addMatch(message, channel, location);
      }
      if (rows.length < 100 || next <= oldest) break;
      before = next;
    }
    scanned++;
  }

  try {
    report("lookup", "DM listesi");
    knownChannels = await privateChannels(api);
    for (const channel of knownChannels) {
      if (channel.type === 1) channel.recipients?.forEach(recipient => listedFriends.add(recipient.id));
      const location = `DM · ${channel.name}`;
      try { await scanDm(channel.id, location); } catch (error) { recordError(location, error); }
    }
  } catch (error) { recordError("DM", error); }

  try {
    report("lookup", "Arkadaş listesi");
    remainingFriends = relationships(await api.get("/users/@me/relationships"))
      .filter(row => row.type === 1 && !listedFriends.has(row.id)).map(row => row.user);
  } catch (error) { recordError("Arkadaş listesi", error); }

  signal.throwIfAborted();
  report("lookup", "Sunucu listesi");
  const guilds = await api.guilds();
  for (const guild of guilds) {
    signal.throwIfAborted();
    try {
      let before = newest;
      let waitedForIndex = false;
      let historicalIndexing = false;
      while (before > oldest) {
        report("guild", guild.name);
        const page = await api.searchGuildImages(guild.id, actor, minId, before.toString(), signal);
        signal.throwIfAborted();
        if (page.indexing) {
          if (waitedForIndex || page.retryAfter > 4) throw Error("Discord arama dizini henüz hazır değil.");
          waitedForIndex = true;
          report("index", guild.name);
          await waitForIndex(page.retryAfter, signal);
          continue;
        }
        historicalIndexing ||= page.historicalIndexing;
        if (!page.messages.length) break;
        let next = before;
        for (const message of page.messages) {
          const key = BigInt(id(message.id));
          if (key >= before) throw Error("Sunucu arama sayfası ilerlemedi.");
          if (key < next) next = key;
          const channel = id(message.channel_id as string);
          addMatch(message, channel, `${guild.name} · #${channel}`);
        }
        before = next;
      }
      if (historicalIndexing) issues.push(`${guild.name} · Discord eski mesajları dizine ekliyor. Sonuçlar eksik olabilir.`);
      searchedGuilds++;
    } catch (error) { recordError(guild.name, error); }
  }

  for (const [index, friend] of remainingFriends.entries()) {
    signal.throwIfAborted();
    const location = `DM · ${friend.global_name || friend.username}`;
    report("friend", location);
    try {
      const { channel } = await resolveDmTarget(api, friend.id, actor, signal, knownChannels);
      await scanDm(channel.id, `DM · ${channel.name}`);
    } catch (error) {
      signal.throwIfAborted();
      if (error instanceof DiscordError && error.status === 429) {
        issues.push(`${location} · Discord hız sınırı nedeniyle ${remainingFriends.length - index} arkadaş DM’i taranamadı.`);
        break;
      }
      recordError(location, error);
    }
  }
  signal.throwIfAborted();
  return {
    matches: [...matches.values()].sort((a, b) => Date.parse(b.message.timestamp) - Date.parse(a.message.timestamp)),
    scanned,
    searchedGuilds,
    issues,
  };
}
