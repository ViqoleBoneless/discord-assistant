import {
  id,
  DiscordError,
  type DiscordClient,
  type Guild,
  type Channel,
  type Role,
  type Member,
  type Message,
} from "./discord.ts";
export const aiPlanKey = "discordasistan.ai-plan.v1";
import { managerSchema } from "./manager-schema.ts";
export type ToolCall = {
  name: string;
  args: Record<string, unknown>;
  id?: string;
};
export const aiModules = [
  "Şablonlar",
  "Yedekler",
  "Konuşmalar",
  "Vencord Studio",
  "Sunucu Yönetimi",
  "Embed çıkarıcı",
  "Emojiler",
  "Toplu DM",
  "Dm Temizleyici",
  "Güvenlik",
  "Kopyalayıcı",
  "Sunucu çıkıcı",
] as const;
export const declarations = [
  {
    name: "server_operation",
    description:
      "Sunucu Yönetimi için Rust motoruyla hedefleri önceden doğrulanacak tek işlem öner. Kullanıcı somut hedefleri onaylamadan değişiklik yapılmaz. parameters_json seçilen komutun alanlarını içeren JSON nesnesidir. Katalog: " +
      managerSchema
        .map((c) => c.name + " " + JSON.stringify(c.options))
        .join("; "),
    parameters: {
      type: "OBJECT",
      properties: {
        command: { type: "STRING", enum: managerSchema.map((c) => c.name) },
        parameters_json: { type: "STRING" },
      },
      required: ["command", "parameters_json"],
    },
  },
  {
    name: "inspect_guild",
    description:
      "Seçilen sunucunun kanal, rol veya emoji listesini oku. Kullanıcı inceleyip onaylamadan çalışmaz.",
    parameters: {
      type: "OBJECT",
      properties: {
        kind: { type: "STRING", enum: ["channels", "roles", "emojis"] },
      },
      required: ["kind"],
    },
  },
  {
    name: "send_message",
    description:
      "Seçilen sunucudaki tek kanala bir mesaj öner. Gerçek kanal kimliği gerekli. Kullanıcı onaylamadan gönderilmez.",
    parameters: {
      type: "OBJECT",
      properties: { channel: { type: "STRING" }, content: { type: "STRING" } },
      required: ["channel", "content"],
    },
  },
  {
    name: "set_member_role",
    description:
      "Seçilen sunucudaki bir üyeye normal rol verme veya kaldırma öner.",
    parameters: {
      type: "OBJECT",
      properties: {
        user: { type: "STRING" },
        role: { type: "STRING" },
        add: { type: "BOOLEAN" },
      },
      required: ["user", "role", "add"],
    },
  },
  {
    name: "leave_guild",
    description:
      "Yalnız seçilen sunucudan ayrılmayı öner. Başka araçla aynı plana eklenemez.",
    parameters: { type: "OBJECT", properties: {} },
  },
  {
    name: "open_module",
    description:
      "Klonlama, yedek, DM temizleme veya Vencord işlemi için ilgili modülü açma bağlantısı hazırla. Bu araç o işlemi başlatmaz.",
    parameters: {
      type: "OBJECT",
      properties: { module: { type: "STRING", enum: [...aiModules] } },
      required: ["module"],
    },
  },
];
export type AiStep = {
  call: ToolCall;
  state: "pending" | "running" | "done" | "failed" | "unknown";
  nonce: string;
  result?: Record<string, unknown>;
  prepared?: { ticket: string; title: string; steps: { label: string }[] };
};
export type AiPlan = {
  version: 1;
  key: string;
  actor: string;
  guild: Guild;
  at: number;
  steps: AiStep[];
};
export type AiSession = {
  api: DiscordClient;
  actor: string;
  guilds: Guild[];
  isBusy: () => boolean;
};
export function validateCall(call: ToolCall): ToolCall {
  if (
    !call ||
    typeof call.name !== "string" ||
    !call.args ||
    typeof call.args !== "object" ||
    Array.isArray(call.args) ||
    JSON.stringify(call.args).length > 16000 ||
    (call.id !== undefined &&
      (typeof call.id !== "string" || call.id.length > 200))
  )
    throw Error("AI araç çağrısı geçersiz.");
  const a = call.args;
  const keys: Record<string, string[]> = {
    server_operation: ["command", "parameters_json"],
    inspect_guild: ["kind"],
    send_message: ["channel", "content"],
    set_member_role: ["user", "role", "add"],
    leave_guild: [],
    open_module: ["module"],
  };
  if (
    !Object.hasOwn(keys, call.name) ||
    Object.keys(a).some((k) => !keys[call.name].includes(k)) ||
    keys[call.name].some((k) => !Object.hasOwn(a, k))
  )
    throw Error("Desteklenmeyen AI aracı veya alanı.");
  if (call.name === "server_operation") {
    const schema = managerSchema.find((c) => c.name === a.command);
    if (!schema || typeof a.parameters_json !== "string")
      throw Error("Sunucu yönetim komutu geçersiz.");
    const values = JSON.parse(a.parameters_json);
    if (
      !values ||
      typeof values !== "object" ||
      Array.isArray(values) ||
      Object.entries(values).some(
        ([k, v]) =>
          !schema.options.some((o) => o.name === k) ||
          !["string", "number", "boolean"].includes(typeof v),
      )
    )
      throw Error("Yönetim parametreleri geçersiz.");
    for (const o of schema.options) {
      if ("required" in o && o.required && !Object.hasOwn(values, o.name))
        throw Error("Zorunlu yönetim alanı eksik: " + o.name);
    }
  }
  if (
    call.name === "inspect_guild" &&
    (typeof a.kind !== "string" ||
      !["channels", "roles", "emojis"].includes(a.kind))
  )
    throw Error("Envanter türü geçersiz.");
  if (call.name === "send_message") {
    id(a.channel as string);
    if (
      typeof a.content !== "string" ||
      !a.content.trim() ||
      a.content.length > 2000
    )
      throw Error("AI mesajı 1–2000 karakter olmalı.");
  }
  if (call.name === "set_member_role") {
    id(a.user as string);
    id(a.role as string);
    if (typeof a.add !== "boolean") throw Error("Rol işlemi geçersiz.");
  }
  if (
    call.name === "open_module" &&
    !aiModules.includes(a.module as (typeof aiModules)[number])
  )
    throw Error("AI bölüm bağlantısı geçersiz.");
  return {
    ...structuredClone(call),
    args: Object.fromEntries(
      keys[call.name].map((k) => [k, structuredClone(a[k])]),
    ),
  };
}
export function makeAiPlan(
  actor: string,
  guild: Guild,
  calls: ToolCall[],
): AiPlan {
  id(actor);
  id(guild.id);
  if (
    typeof guild.name !== "string" ||
    !guild.name ||
    guild.name.length > 200 ||
    !calls.length ||
    calls.length > 6
  )
    throw Error("AI planı 1–6 adım ve bir sunucu içermeli.");
  const checked = calls.map(validateCall);
  if (
    checked.some((c) => c.name === "server_operation") &&
    checked.length !== 1
  )
    throw Error("Sunucu yönetim işlemi tek başına incelenmeli.");
  if (checked.some((c) => c.name === "leave_guild") && checked.length !== 1)
    throw Error("Sunucudan ayrılma ayrı bir plan olmalı.");
  const ids = checked.flatMap((c) => (c.id ? [c.id] : []));
  if (new Set(ids).size !== ids.length)
    throw Error("AI araç çağrısı kimlikleri yineleniyor.");
  const roleTargets = checked
    .filter((c) => c.name === "set_member_role")
    .map((c) => c.args.user + ":" + c.args.role);
  if (new Set(roleTargets).size !== roleTargets.length)
    throw Error("Aynı üye/rol için bir planda tek işlem kullanılabilir.");
  if (
    new Set(checked.map((c) => JSON.stringify([c.name, c.args]))).size !==
    checked.length
  )
    throw Error("AI yinelenen işlem önerdi.");
  return {
    version: 1,
    key: crypto.randomUUID(),
    actor,
    guild: { id: guild.id, name: guild.name },
    at: Date.now(),
    steps: checked.map((call) => ({
      call,
      state: "pending",
      nonce: crypto.randomUUID().replaceAll("-", "").slice(0, 24),
    })),
  };
}
export function parseAiPlan(raw: string | null): AiPlan | null {
  if (!raw) return null;
  if (raw.length > 512000) throw Error("AI işlem kaydı çok büyük.");
  const p = JSON.parse(raw) as AiPlan;
  if (
    p?.version !== 1 ||
    !/^[-a-f0-9]{36}$/.test(p.key) ||
    !Number.isSafeInteger(p.at) ||
    !Array.isArray(p.steps)
  )
    throw Error("AI işlem kaydı okunamadı.");
  makeAiPlan(
    p.actor,
    p.guild,
    p.steps.map((s) => s.call),
  );
  for (const s of p.steps) {
    if (
      !["pending", "running", "done", "failed", "unknown"].includes(s.state) ||
      !/^[a-z0-9]{24}$/.test(s.nonce) ||
      (s.result !== undefined &&
        (!s.result || typeof s.result !== "object" || Array.isArray(s.result)))
    )
      throw Error("AI adım kaydı geçersiz.");
    if (s.state === "running") {
      s.state = "unknown";
      s.result = {
        error:
          "Önceki oturum kesildi. Durumu Discord’dan kontrol et; bu adım yeniden yürütülmez.",
      };
    }
  }
  return p;
}
type API = Pick<
  DiscordClient,
  "get" | "guilds" | "sendDM" | "memberRole" | "leaveGuild"
> &
  Partial<Pick<DiscordClient, "manager">>;
async function preflight(api: API, p: AiPlan, step: AiStep) {
  if (
    step.call.name === "server_operation" &&
    (!api.manager || !step.prepared?.ticket)
  )
    throw Error("Rust hedef önizlemesini yeniden hazırla.");
  const a = step.call.args;
  if (step.call.name === "send_message") {
    const c = await api.get<Channel>("/channels/" + id(a.channel as string));
    if (
      c.id !== a.channel ||
      c.guild_id !== p.guild.id ||
      ![0, 5, 10, 11, 12].includes(c.type)
    )
      throw Error(
        "Mesaj kanalı seçilen sunucuya ait değil veya desteklenmiyor.",
      );
  }
  if (step.call.name === "set_member_role") {
    const roles = await api.get<(Role & { managed?: boolean })[]>(
        "/guilds/" + p.guild.id + "/roles",
      ),
      m = await api.get<Member>(
        "/guilds/" + p.guild.id + "/members/" + id(a.user as string),
      );
    if (
      !Array.isArray(roles) ||
      !roles.some(
        (r) => r.id === a.role && !r.managed && r.id !== p.guild.id,
      ) ||
      m.user?.id !== a.user ||
      !Array.isArray(m.roles)
    )
      throw Error("Üye veya normal rol kapsamı doğrulanamadı.");
  }
}
export async function runAiPlan(
  api: API,
  plan: AiPlan,
  actor: string,
  signal: AbortSignal,
  save: (p: AiPlan) => void,
) {
  if (plan.actor !== actor) throw Error("AI planı başka hesaba ait.");
  makeAiPlan(
    plan.actor,
    plan.guild,
    plan.steps.map((s) => s.call),
  );
  if (
    plan.steps.some(
      (s) =>
        s.state === "running" || s.state === "unknown" || s.state === "failed",
    )
  )
    throw Error(
      "Başarısız veya belirsiz AI planı otomatik devam edemez. Sonuçları kontrol et.",
    );
  const me = await api.get<{ id: string }>("/users/@me");
  if (me.id !== actor) throw Error("AI hesabı değişti.");
  const guilds = await api.guilds();
  if (!guilds.some((g) => g.id === plan.guild.id))
    throw Error("Seçilen sunucu üyeliği doğrulanamadı.");
  for (const step of plan.steps.filter((s) => s.state === "pending")) {
    signal.throwIfAborted();
    await preflight(api, plan, step);
  }
  for (const step of plan.steps) {
    if (step.state === "done") continue;
    if (signal.aborted) break;
    await preflight(api, plan, step);
    signal.throwIfAborted();
    step.state = "running";
    save(structuredClone(plan));
    try {
      const a = step.call.args;
      let result: Record<string, unknown> = {};
      if (step.call.name === "server_operation") {
        const job = await api.manager!<string>("manager_execute", {
          actor,
          ticket: step.prepared!.ticket,
        });
        const cancel = () => {
          void api.manager!("manager_cancel", { id: job }).catch(() => {});
        };
        signal.addEventListener("abort", cancel, { once: true });
        if (signal.aborted) cancel();
        try {
          for (;;) {
            const r = await api.manager!<{
              state: string;
              processed: number;
              total: number;
              message: string;
            }>("manager_status", { actor, id: job });
            if (r.state !== "running") {
              if (r.state !== "succeeded") throw Error(r.message);
              result = {
                job,
                processed: r.processed,
                total: r.total,
                message: r.message,
              };
              break;
            }
            await new Promise((resolve) => setTimeout(resolve, 400));
          }
        } finally {
          signal.removeEventListener("abort", cancel);
        }
      } else if (step.call.name === "inspect_guild") {
        const rows = await api.get<Record<string, unknown>[]>(
          "/guilds/" + plan.guild.id + "/" + a.kind,
        );
        if (
          !Array.isArray(rows) ||
          rows.length > 1000 ||
          rows.some(
            (r) => !r || typeof r.id !== "string" || typeof r.name !== "string",
          )
        )
          throw Error(
            "Envanter yanıtı geçersiz veya 1.000 kayıt sınırını aşıyor.",
          );
        result = {
          kind: a.kind,
          rows: rows.map((r) => ({
            id: id(r.id as string),
            name: String(r.name),
            ...(a.kind === "channels" ? { type: r.type } : {}),
            ...(a.kind === "roles" ? { permissions: r.permissions } : {}),
          })),
        };
      } else if (step.call.name === "send_message") {
        const m = await api.sendDM(
          a.channel as string,
          a.content as string,
          step.nonce,
          signal,
        );
        if (
          m?.author?.id !== actor ||
          m.channel_id !== a.channel ||
          m.content !== a.content ||
          String(m.nonce) !== step.nonce
        )
          throw Error("Mesaj makbuzu eşleşmedi. Discord’dan kontrol et.");
        id(m.id);
        result = { channel: a.channel, message: m.id, content: m.content };
      } else if (step.call.name === "set_member_role") {
        const m = await api.get<Member>(
          "/guilds/" + plan.guild.id + "/members/" + a.user,
        );
        if (m.user?.id !== a.user || !Array.isArray(m.roles))
          throw Error("Üye durumu değişti.");
        if (m.roles.includes(a.role as string) !== a.add)
          await api.memberRole(
            plan.guild.id,
            a.user as string,
            a.role as string,
            a.add as boolean,
            signal,
          );
        result = { user: a.user, role: a.role, add: a.add };
      } else if (step.call.name === "leave_guild") {
        const current = await api.guilds();
        if (!current.some((g) => g.id === plan.guild.id))
          throw Error("Sunucu üyeliği değişti.");
        await api.leaveGuild(plan.guild.id, signal);
        result = { left: plan.guild.id };
      } else
        result = {
          module: a.module,
          notice: "Bölüm bağlantısı hazır. İşlem başlamadı.",
        };
      if (JSON.stringify(result).length > 60000)
        throw Error(
          "AI araç raporu 60.000 karakter sınırını aştı. Tam envanter için Discord bölümünü kullan.",
        );
      step.result = result;
      step.state = "done";
      save(structuredClone(plan));
    } catch (error) {
      step.state =
        step.call.name === "inspect_guild" ||
        step.call.name === "open_module" ||
        (error instanceof DiscordError &&
          error.status >= 400 &&
          error.status < 500 &&
          error.status !== 408)
          ? "failed"
          : "unknown";
      step.result = { error: (error as Error).message };
      save(structuredClone(plan));
      throw error;
    }
  }
  return plan;
}
export function describeCall(call: ToolCall) {
  const a = call.args;
  switch (call.name) {
    case "inspect_guild":
      return "Envanter oku · " + a.kind;
    case "server_operation":
      return "Sunucu Yönetimi · " + a.command + "\n" + a.parameters_json;
    case "send_message":
      return "Kanala mesaj · " + a.channel + "\n" + a.content;
    case "set_member_role":
      return (
        "Üye " +
        a.user +
        " · Rol " +
        a.role +
        " · " +
        (a.add ? "Ver" : "Kaldır")
      );
    case "leave_guild":
      return "Seçilen sunucudan ayrıl";
    default:
      return "Bölüm bağlantısı · " + a.module;
  }
}
