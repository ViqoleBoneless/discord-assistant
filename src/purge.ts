import type { DiscordClient, Message } from "./discord";
import { readMessage, type MessageReader } from "./message-reader.ts";
export type Filters = {
  author: string;
  keyword: string;
  from: string;
  to: string;
  kind: "all" | "links" | "attachments" | "text";
  includePinned: boolean;
};
export type PurgeResult = {
  deleted: string[];
  missing: string[];
  changed: string[];
  remaining: number;
  error: string;
  stopped: boolean;
};
export function filterError(f: Filters) {
  const valid = (s: string) =>
    !s ||
    (/^\d{4}-\d\d-\d\d$/.test(s) &&
      Number.isFinite(Date.parse(s)) &&
      new Date(s).toISOString().slice(0, 10) === s);
  if (!valid(f.from) || !valid(f.to)) return "Geçerli bir takvim tarihi seç.";
  if (f.from && f.to && f.from > f.to)
    return "Başlangıç tarihi bitişten sonra olamaz.";
  if (f.author && !/^[1-9]\d{0,19}$/.test(f.author))
    return "Geçerli bir gönderen kimliği gir.";
  return "";
}
export function matches(m: Message, f: Filters) {
  if (filterError(f)) return false;
  if (!f.includePinned && m.pinned !== false) return false;
  if (f.author && m.author.id !== f.author) return false;
  if (
    !m.content
      .toLocaleLowerCase("tr")
      .includes(f.keyword.toLocaleLowerCase("tr"))
  )
    return false;
  const day = m.timestamp.slice(0, 10);
  if (
    (f.from || f.to) &&
    (!Number.isFinite(Date.parse(m.timestamp)) ||
      (f.from && day < f.from) ||
      (f.to && day > f.to))
  )
    return false;
  const attachments = Array.isArray(m.attachments) && m.attachments.length > 0;
  const embeds = Array.isArray(m.embeds) ? m.embeds : [];
  const links =
    /https?:\/\//i.test(m.content) ||
    embeds.some(
      (e) =>
        e &&
        typeof e === "object" &&
        "url" in e &&
        typeof e.url === "string" &&
        /^https?:\/\//i.test(e.url),
    );
  if (f.kind === "links") return links;
  if (f.kind === "attachments") return attachments;
  if (f.kind === "text")
    return (
      !!m.content &&
      !attachments &&
      !links &&
      !embeds.length &&
      !(Array.isArray(m.sticker_items) && m.sticker_items.length) &&
      !(Array.isArray(m.components) && m.components.length) &&
      !m.poll
    );
  return true;
}
export async function purge(
  api: MessageReader & Pick<DiscordClient, "deleteMessage">,
  channel: string,
  plan: Message[],
  signal: AbortSignal,
  onProgress: (r: PurgeResult) => void,
  delayMs=0,
  sameAttachments = (current: unknown, original: unknown) => JSON.stringify(current) === JSON.stringify(original),
): Promise<PurgeResult> {
  if(!Number.isInteger(delayMs)||delayMs<0||delayMs>60000)throw Error("Silme aralığı geçersiz.");
  const result: PurgeResult = {
    deleted: [],
    missing: [],
    changed: [],
    remaining: plan.length,
    error: "",
    stopped: false,
  };
  for (const original of plan) {
    if (signal.aborted) {
      result.stopped = true;
      break;
    }
    try {
      const current = await readMessage(api, channel, original.id, signal);
      if (signal.aborted) {
        result.stopped = true;
        break;
      }
      if (!current) {
        result.missing.push(original.id);
      } else if (
        current.id !== original.id ||
        current.channel_id!==undefined&&current.channel_id!==channel ||
        current.author.id !== original.author.id ||
        current.content !== original.content ||
        current.pinned !== original.pinned ||
        current.edited_timestamp !== original.edited_timestamp ||
        !sameAttachments(current.attachments, original.attachments) ||
        ["embeds", "sticker_items", "components", "poll"].some(
          (k) => JSON.stringify(current[k]) !== JSON.stringify(original[k]),
        )
      ) {
        result.changed.push(original.id);
      } else {
        const outcome = await api.deleteMessage(channel, original.id, signal);
        if (outcome === "deleted") result.deleted.push(original.id);
        else result.missing.push(original.id);
      }
      result.remaining--;
      onProgress({ ...result });
      if(delayMs&&!signal.aborted)await new Promise<void>(resolve=>{const done=()=>{clearTimeout(timer);signal.removeEventListener("abort",done);resolve()};const timer=setTimeout(done,delayMs);signal.addEventListener("abort",done,{once:true});if(signal.aborted)done();});
    } catch (e) {
      if (signal.aborted) result.stopped = true;
      else result.error = (e as Error).message;
      break;
    }
  }
  if (signal.aborted && result.remaining > 0) result.stopped = true;
  return { ...result };
}
export async function purgeMany(api:MessageReader & Pick<DiscordClient,"deleteMessage">,channels:string[],plan:Message[],signal:AbortSignal,onProgress:(r:PurgeResult)=>void,delayMs=1000,sameAttachments?:Parameters<typeof purge>[6]):Promise<PurgeResult>{
 const allowed=new Set(channels);if(!allowed.size||allowed.size!==channels.length||plan.some(m=>typeof m.channel_id!=="string"||!allowed.has(m.channel_id))||new Set(plan.map(m=>m.id)).size!==plan.length)throw Error("Çoklu temizleme hedefleri eşleşmedi.");
 const total:PurgeResult={deleted:[],missing:[],changed:[],remaining:plan.length,error:"",stopped:false};
 for(const channel of channels){if(signal.aborted){total.stopped=true;break;}const part=plan.filter(m=>m.channel_id===channel);if(!part.length)continue;const before=structuredClone(total);const merge=(r:PurgeResult)=>({...r,deleted:[...before.deleted,...r.deleted],missing:[...before.missing,...r.missing],changed:[...before.changed,...r.changed],remaining:before.remaining-part.length+r.remaining});const result=await purge(api,channel,part,signal,r=>onProgress(merge(r)),delayMs,sameAttachments);Object.assign(total,merge(result));if(result.error||result.stopped)break;}
 return total;
}
