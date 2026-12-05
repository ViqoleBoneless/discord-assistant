import {
  id,
  DiscordError,
  type DiscordClient,
  type Relationship,
} from "./discord.ts";
export const dmKey = "discordasistan.dm.v1";
export type Target = {
  id: string;
  name: string;
  nonce: string;
  state: "pending" | "opening" | "sending" | "sent" | "failed" | "unknown";
  channel?: string;
  message?: string;
  error?: string;
};
export type DMPlan = {
  version: 1;
  key: string;
  actor: string;
  at: number;
  content: string;
  targets: Target[];
  guild?: string;
  delayMs?: number;
};
export function makeDM(
  actor: string,
  content: string,
  users: { id: string; name: string }[],
  guild?: string,
  delayMs=3000,
): DMPlan {
  id(actor);
  if(guild)id(guild);
  if(!Number.isInteger(delayMs)||delayMs<1000||delayMs>60000)throw Error("Gönderim aralığı 1–60 saniye olmalı.");
  if (!content.trim() || content.length > 2000)
    throw Error("1–2000 karakter mesaj yaz.");
  if (
    !users.length ||
    users.length > 1000 ||
    new Set(users.map((u) => u.id)).size !== users.length
  )
    throw Error("1–1000 farklı alıcı seç.");
  users.forEach((u) => {
    id(u.id);
    if (u.id === actor || typeof u.name !== "string")
      throw Error("Alıcı geçersiz.");
  });
  return {
    ...(guild ? {guild} : {}),
    delayMs,
    version: 1,
    key: crypto.randomUUID(),
    actor,
    at: Date.now(),
    content,
    targets: users.map((u) => ({
      ...u,
      nonce: crypto.randomUUID().replaceAll("-", "").slice(0, 24),
      state: "pending",
    })),
  };
}
export function parseDM(raw: string | null): DMPlan | null {
  if (!raw) return null;
  if (raw.length > 1024 * 1024) throw Error("DM kaydı çok büyük.");
  const plan = JSON.parse(raw) as DMPlan;
  if (
    plan?.version !== 1 ||
    typeof plan.key !== "string" ||
    typeof plan.at !== "number" ||
    !Number.isFinite(plan.at) ||
    !Array.isArray(plan.targets)
  )
    throw Error("DM kaydı okunamadı.");
  makeDM(plan.actor, plan.content, plan.targets, plan.guild,plan.delayMs??3000);
  for (const target of plan.targets) {
    if (
      !/^[a-zA-Z0-9_-]{1,25}$/.test(target.nonce) ||
      !["pending", "opening", "sending", "sent", "failed", "unknown"].includes(
        target.state,
      )
    )
      throw Error("DM alıcı kaydı geçersiz.");
    if (target.channel) id(target.channel);
    if (target.message) id(target.message);
    if (target.state === "sent" && (!target.channel || !target.message))
      throw Error("DM makbuzu eksik.");
    if (target.state === "opening" || target.state === "sending") {
      target.state = "unknown";
      target.error =
        "Önceki oturum kesildi. Discord'dan kontrol et; bu alıcıya yeniden gönderilmeyecek.";
    }
  }
  return plan;
}
type API = Pick<DiscordClient, "get" | "openDM" | "sendDM">;
export async function runDM(
  input: DMPlan,
  actor: string,
  api: API,
  save: (plan: DMPlan) => void,
  signal: AbortSignal,
  progress: (plan: DMPlan) => void = () => {},
  wait: (signal: AbortSignal) => Promise<void> = (signal) =>
    new Promise((resolve) => {
      const timer = setTimeout(done, input.delayMs??3000);
      function done() {
        clearTimeout(timer);
        signal.removeEventListener("abort", done);
        resolve();
      }
      signal.addEventListener("abort", done, { once: true });
      if (signal.aborted) done();
    }),
) {
  const plan = parseDM(JSON.stringify(input))!;
  if (plan.actor !== actor) throw Error("DM kaydı başka hesaba ait.");
  if (plan.targets.some((t) => t.state === "unknown"))
    throw Error(
      "Belirsiz sonuç var. Makbuzu indirip Discord'daki durumu kontrol et; kayıt tekrar gönderilemez.",
    );
  if(plan.guild){
    const pending=plan.targets.filter(t=>t.state === "pending");
    for(const target of pending){signal.throwIfAborted();const m=await api.get<{user:{id:string}}>("/guilds/"+id(plan.guild)+"/members/"+target.id);if(m.user?.id!==target.id)throw Error("Alıcı artık seçili sunucuda değil. Gönderim başlamadı.");}
  }else{
  const current = await api.get<Relationship[]>("/users/@me/relationships");
  if (
    !Array.isArray(current) ||
    plan.targets
      .filter((t) => t.state === "pending")
      .some(
        (t) =>
          !current.some(
            (r) => r.type === 1 && r.id === t.id && r.user?.id === t.id,
          ),
      )
  )
    throw Error("Alıcıların arkadaşlık durumu değişti. Gönderim başlamadı.");
  }
  const commit = () => {
    save(structuredClone(plan));
    progress(structuredClone(plan));
  };
  commit();
  for (const target of plan.targets) {
    if (signal.aborted) break;
    if (target.state !== "pending") continue;
    let stage: "opening" | "sending" = "opening";
    try {
      target.state = "opening";
      commit();
      const channel = await api.openDM(target.id, signal);
      id(channel.id);
      if (
        channel.type !== 1 ||
        channel.recipients?.length !== 1 ||
        channel.recipients[0].id !== target.id
      )
        throw Error("Discord DM alıcısı doğrulanamadı.");
      target.channel = channel.id;
      if (signal.aborted) {
        target.state = "pending";
        commit();
        break;
      }
      stage = "sending";
      target.state = "sending";
      commit();
      const message = await api.sendDM(
        channel.id,
        plan.content,
        target.nonce,
        signal,
      );
      id(message.id);
      if (
        message.channel_id !== channel.id ||
        message.author?.id !== actor ||
        (message.nonce !== undefined && String(message.nonce) !== target.nonce)
      )
        throw Error("Gönderim makbuzu doğrulanamadı.");
      target.message = message.id;
      target.state = "sent";
      commit();
    } catch (error) {
      // A durable 'sending' entry remains ambiguous if saving the receipt fails.
      if (target.state === "sent") throw error;
      const definite =
        error instanceof DiscordError &&
        error.status >= 400 &&
        error.status < 500 &&
        error.status !== 408;
      target.state = definite ? "failed" : "unknown";
      target.error = error instanceof Error ? error.message : String(error);
      if (signal.aborted && stage === "opening" && !target.channel)
        target.error = "DM açma sonucu doğrulanamadı.";
      commit();
      break;
    }
    if (!signal.aborted) await wait(signal);
  }
  return plan;
}
