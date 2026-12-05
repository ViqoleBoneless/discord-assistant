import { id, type DiscordClient, type Channel } from "./discord.ts";
export function normalizeChannels(value: unknown): Channel[] {
  if (!Array.isArray(value) || value.length > 20000)
    throw Error("Konuşma listesi geçersiz.");
  const seen = new Set<string>();
  return value.map((c) => {
    if (!c || typeof c !== "object") throw Error("Konuşma kaydı geçersiz.");
    id(c.id);
    if (seen.has(c.id) || !Number.isInteger(c.type))
      throw Error("Yinelenen veya geçersiz konuşma.");
    seen.add(c.id);
    let name = c.name;
    if (typeof name !== "string" || !name.trim())
      name = Array.isArray(c.recipients)
        ? c.recipients
            .map((u: any) =>
              typeof u.global_name === "string"
                ? u.global_name
                : typeof u.username === "string"
                  ? u.username
                  : u.id,
            )
            .join(", ")
        : c.id;
    if (name.length > 1000) throw Error("Konuşma adı çok uzun.");
    return { ...c, name };
  });
}
export async function privateChannels(api: Pick<DiscordClient, "get">) {
  return normalizeChannels(await api.get("/users/@me/channels")).filter(
    (c) => c.type === 1 || c.type === 3,
  );
}
export async function activeThreads(
  api: Pick<DiscordClient, "get">,
  guild: string,
) {
  const value = await api.get<{ threads: unknown }>(
    "/guilds/" + id(guild) + "/threads/active",
  );
  const channels = normalizeChannels(value?.threads);
  if (
    channels.some((c) => ![10, 11, 12].includes(c.type) || c.guild_id !== guild)
  )
    throw Error("Konu sunucusu doğrulanamadı.");
  return channels;
}
export async function archivedThreads(
  api: Pick<DiscordClient, "get">,
  parent: string,
  guild: string,
  kind: "public" | "private",
  signal: AbortSignal,
  progress: (n: number) => void = () => {},
) {
  let before = "",
    all: Channel[] = [];
  const seen = new Set<string>();
  for (let page = 0; page < 200; page++) {
    signal.throwIfAborted();
    const result = await api.get<{ threads: unknown; has_more: boolean }>(
      "/channels/" +
        id(parent) +
        "/threads/archived/" +
        kind +
        "?limit=100" +
        (before ? "&before=" + encodeURIComponent(before) : ""),
    );
    const rows = normalizeChannels(result?.threads);
    if (
      typeof result?.has_more !== "boolean" ||
      rows.some(
        (c) =>
          c.guild_id !== guild ||
          c.parent_id !== parent ||
          ![10, 11, 12].includes(c.type),
      )
    )
      throw Error("Arşivlenmiş konu yanıtı geçersiz.");
    for (const c of rows) {
      if (!seen.has(c.id)) {
        seen.add(c.id);
        all.push(c);
      }
    }
    progress(all.length);
    if (!result.has_more) return all;
    const next = rows.at(-1)?.thread_metadata?.archive_timestamp;
    if (
      !next ||
      !Number.isFinite(Date.parse(next)) ||
      (before && Date.parse(next) >= Date.parse(before))
    )
      throw Error("Konu sayfalaması ilerlemiyor.");
    before = next;
  }
  throw Error(
    "Konu keşfi 20.000 kayıt sınırını aşıyor; daha dar bir kanal seç.",
  );
}
export async function discoverBackupThreads(api:Pick<DiscordClient,"get">,guild:string,parents:Channel[],signal:AbortSignal,progress:(n:number)=>void=()=>{}){
 const found=new Map<string,Channel>(),issues:string[]=[];
 try{for(const c of await activeThreads(api,guild))found.set(c.id,c);}catch(e){if(signal.aborted||[401,429].includes((e as {status?:number}).status||0))throw e;issues.push("Aktif konular: "+String(e));}
 for(const parent of parents.filter(c=>[0,5,15,16].includes(c.type))){
  for(const kind of (parent.type===0?["public","private"]:["public"]) as ("public"|"private")[]){signal.throwIfAborted();try{for(const c of await archivedThreads(api,parent.id,guild,kind,signal))found.set(c.id,c);}catch(e){if(signal.aborted)throw e;const status=(e as {status?:number}).status;if(status===401||status===429)throw e;issues.push(parent.name+" / "+kind+": "+String(e));}}
  // Joined private archives remain accessible without Manage Threads.
  let before="";try{if(parent.type===0)for(let page=0;page<200;page++){signal.throwIfAborted();const result=await api.get<{threads:unknown;has_more:boolean}>("/channels/"+id(parent.id)+"/users/@me/threads/archived/private?limit=100"+(before?"&before="+before:""));const rows=normalizeChannels(result.threads);if(typeof result.has_more!=="boolean"||rows.some(c=>c.guild_id!==guild||c.parent_id!==parent.id||c.type!==12))throw Error("Özel konu kapsamı doğrulanamadı.");for(const c of rows)found.set(c.id,c);if(!result.has_more)break;const next=rows.map(c=>c.id).sort((a,b)=>BigInt(a)<BigInt(b)?-1:1)[0];if(!next||before&&BigInt(next)>=BigInt(before))throw Error("Özel konu sayfalaması ilerlemiyor.");before=next;if(page===199)issues.push(parent.name+": Özel konular 20.000 kayıtta sınırlandı.");}}catch(e){if(signal.aborted)throw e;const status=(e as {status?:number}).status;if(status===401||status===429)throw e;issues.push(parent.name+" / katıldığın özel konular: "+String(e));}
  progress(found.size);
 }
 return{threads:[...found.values()],issues};
}
export async function scanHistory(
  api: Pick<DiscordClient, "messages">,
  channel: string,
  signal: AbortSignal,
  onPage: (rows: Awaited<ReturnType<DiscordClient["messages"]>>) => void,
  initialBefore = "",
  initialBytes = 0,
) {
  let before = initialBefore,
    bytes = initialBytes,
    count = 0;
  while (!signal.aborted) {
    const rows = await api.messages(id(channel), before);
    const seen = new Set<string>();
    for (const row of rows) {
      id(row.id);
      if (seen.has(row.id) || (before && BigInt(row.id) >= BigInt(before)))
        throw Error("Mesaj sayfalaması ilerlemiyor.");
      seen.add(row.id);
    }
    bytes += new TextEncoder().encode(JSON.stringify(rows)).length;
    if (bytes > 16 * 1024 * 1024)
      throw Error(
        "Bu görünüm 16 MB sınırına ulaştı. Tam geçmişi Yedekler bölümünde kaydet.",
      );
    onPage(rows);
    count += rows.length;
    if (rows.length < 100) return { complete: true, count };
    before = rows
      .map((r) => r.id)
      .sort((a, b) => (BigInt(a) > BigInt(b) ? 1 : -1))[0];
    if (!signal.aborted)
      await new Promise((resolve) => setTimeout(resolve, 350));
  }
  return { complete: false, count };
}
