import { managerSchema } from "./manager-schema.ts";
import { id } from "./discord.ts";
export type ManagerDraft = {
  guild: string;
  command: string;
  values: Record<string, string | number | boolean>;
};
export function commandTokens(line: string): string[] {
  const parts: string[] = [];
  let value = "",
    quote = "",
    started = false;
  const input = line.trim();
  for (let i = 0; i < input.length; i++) {
    const c = input[i];
    if (c === "\\" && ["\"", "'"].includes(input[i + 1])) {
      value += input[++i]; started = true; continue;
    }
    if (quote) {
      if (c === quote) quote = "";
      else value += c;
      started = true;
    } else if (c === '"' || c === "'") {
      quote = c;
      started = true;
    } else if (/\s/.test(c)) {
      if (started) {
        parts.push(value);
        value = "";
        started = false;
      }
    } else {
      value += c;
      started = true;
    }
  }
  if (quote) throw Error("Tırnak kapatılmamış.");
  if (started) parts.push(value);
  if (parts[0]) parts[0] = parts[0].replace(/^\//, "").toLocaleLowerCase("en-US");
  return parts;
}
export function parseManagerCommand(line: string): ManagerDraft | null {
  const parts = commandTokens(line);
  const schema = managerSchema.find((c) => c.name === parts[0]);
  if (!schema) return null;
  if (!parts[1] || parts.length > schema.options.length + 2)
    throw Error(
      "Kullanım: " +
        schema.name +
        " SUNUCU_ID " +
        schema.options
          .map((o) => o.name + ("required" in o && o.required ? "" : "(-)"))
          .join(" "),
    );
  const values: ManagerDraft["values"] = {};
  schema.options.forEach((o, i) => {
    const raw = parts[i + 2];
    if (raw === undefined || raw === "-") {
      if ("required" in o && o.required) throw Error("Eksik alan: " + o.name);
      return;
    }
    if ([6, 7, 8].includes(o.type)) id(raw);
    if (o.type === 5) {
      if (!["true", "false"].includes(raw))
        throw Error(o.name + ": true veya false gir.");
      values[o.name] = raw === "true";
    } else if ([4, 10].includes(o.type)) {
      const n = Number(raw);
      if (!Number.isFinite(n) || (o.type === 4 && !Number.isInteger(n)))
        throw Error(o.name + ": geçerli sayı gir.");
      values[o.name] = n;
    } else values[o.name] = raw;
    if ("choices" in o && !o.choices.some(choice => choice.value === values[o.name]))
      throw Error(o.name + ": desteklenen seçeneklerden birini gir.");
  });
  return { guild: id(parts[1]), command: schema.name, values };
}
export const destinations = {
  genel: "Genel bakış",
  arşivler: "Arşivler",
  yedekler: "Yedek kasası",
  kütüphane: "Kütüphane",
  metin: "Metin & Markdown Stüdyosu",
  webhook: "Webhook Studio",
  discord: "Discord",
  ai: "AI Asistan",
  rpc: "Rich Presence",
  vencord: "Vencord Studio",
  işler: "İşlem merkezi",
  dm: "Toplu DM",
  çıkış: "Sunucu çıkıcı",
  kopyala: "Kopyalayıcı",
  yönetim: "Sunucu Yönetimi",
  şablonlar: "Kopyalayıcı",
  arkadaşlar: "Dm Temizleyici",
  emojiler: "Emojiler",
  embed: "Embed çıkarıcı",
  güvenlik: "Güvenlik",
  profil: "Profil & ID",
  medya: "Sunucu medyası",
  ayarlar: "Ayarlar",
  konuşmalar: "Konuşmalar",
} as const;
export type CommandServices = {
  archives: () => Promise<{ name: string; count: number }[]>;
  backups: () => Promise<
    { guild: { name: string }; channels: { messages: number }[] }[]
  >;
  jobs: () => { title: string; outcome: string; message: string }[];
  rpc: () => Promise<{ connected: boolean; application_id: string | null }>;
  tool?: (command: string, args: string[]) => Promise<string>;
};
export const terminalTools: Record<string, { page: string; usage?: string; choices?: Record<number, string[]> }> = {
  messagecleaner: {page: "Dm Temizleyici"}, friends: {page: "Dm Temizleyici", usage: "friends list", choices: {0: ["list"]}},
  serverleaver: {page: "Sunucu çıkıcı", usage: "serverleaver list", choices: {0: ["list"]}},
  servercloner: {page: "Kopyalayıcı"}, transcript: {page: "Konuşmalar"},
  emoji: {page: "Emojiler"}, webhook: {page: "Webhook Studio"},
  embed: {page: "Embed çıkarıcı", usage: "embed MESAJ_BAĞLANTISI"},
  bulkdm: {page: "Toplu DM"}, template: {page: "Kopyalayıcı"},
  ai: {page: "AI Asistan"},
  vencord: {page: "Vencord Studio", usage: "vencord status", choices: {0: ["status"]}},
  settings: {page: "Ayarlar", usage: "settings status|dark|light|system", choices: {0: ["status", "dark", "light", "system"]}},
  lookup: {page: "Profil & ID", usage: "lookup snowflake|user|invite ID_VEYA_KOD", choices: {0: ["snowflake", "user", "invite"]}},
  security: {page: "Güvenlik"},
  members: {page: "Sunucu Yönetimi", usage: "members SUNUCU_ID json|md|txt|csv all|humans|bots|no-role", choices: {1: ["json", "md", "txt", "csv"], 2: ["all", "humans", "bots", "no-role"]}},
  roles: {page: "Sunucu Yönetimi", usage: "roles SUNUCU_ID json|md|txt|csv", choices: {1: ["json", "md", "txt", "csv"]}},
  media: {page: "Sunucu medyası"},
};
export function safeCommandHistory(line: string) {
  return /^\s*\/?webhook(?:\s|$)/i.test(line) ? "webhook [gizli parametreler]" : line;
}
export function commandSuggestions(line: string): string[] {
  const prefix = line.trimStart().toLocaleLowerCase("tr-TR");
  if (!prefix || prefix.length > 160) return [];
  const pieces = prefix.replace(/^\//, "").split(/\s+/);
  if (pieces.length > 1 && pieces[0] !== "git") {
    const index = pieces.length - 2;
    let choices = terminalTools[pieces[0]]?.choices?.[index] || [];
    const option = managerSchema.find(command => command.name === pieces[0])?.options[index - 1];
    if (option && "choices" in option) choices = option.choices.map(choice => String(choice.value));
    if (option?.type === 5) choices = ["true", "false"];
    const begin = line.slice(0, line.length - pieces.at(-1)!.length);
    return choices.filter(choice => choice.startsWith(pieces.at(-1)!) && choice !== pieces.at(-1)).map(choice => begin + choice);
  }
  const options = [
    "yardım", "durum", "arşivler", "yedekler", "işler", "rpc", "git ", "temizle",
    ...Object.keys(destinations).map((name) => "git " + name),
    ...managerSchema.map((command) => command.name),
    ...Object.keys(terminalTools), "help", "jobs", "clear", "stop", "studio", "cancel", "rpc stop",
  ];
  return options.filter((option) => option.startsWith(prefix.replace(/^\//, "")) && option !== prefix).map(option => line.trimStart().startsWith("/") ? "/" + option : option);
}
export const commandHelp =
  "yardım [komut] · durum · arşivler · yedekler · işler/jobs · rpc · stop · studio · temizle/clear\nAraç adı ilgili ekranı açar. Parametreli sorgular: friends list · serverleaver list · lookup · embed · members · roles · settings · vencord status · rpc stop. Kullanım için yardım KOMUT yaz.\nBölümler: " +
  Object.keys(destinations).join(", ") +
  "\nSunucu Yönetimi: KOMUT SUNUCU_ID alanlar… (çok sözcüklü değerleri tırnakla, isteğe bağlı alanı - ile atla)\n" +
  managerSchema
    .map(
      (c) =>
        c.name +
        " SUNUCU_ID " +
        c.options
          .map((o) => o.name + ("required" in o && o.required ? "" : "?"))
          .join(" "),
    )
    .join("\n") + "\nAraçlar: " + Object.keys(terminalTools).join(", ");
export async function executeCommand(
  line: string,
  services: CommandServices,
): Promise<{
  text: string;
  navigate?: string;
  clear?: boolean;
  managerDraft?: ManagerDraft;
}> {
  if (line.length > 12000) throw Error("Komut çok uzun.");
  const [name, ...args] = commandTokens(line);
  if (["yardım", "help"].includes(name) && args.length) {
    if (args.length !== 1) throw Error("Kullanım: yardım KOMUT");
    const command = managerSchema.find(command => command.name === args[0]);
    const tool = terminalTools[args[0]];
    if (command) return {text: command.description + "\n" + command.name + " SUNUCU_ID " + command.options.map(option => option.name + ("required" in option && option.required ? "" : "(-)") + ("choices" in option ? " [" + option.choices.map(choice => choice.value).join("|") + "]" : "")).join(" ")};
    if (tool) return {text: (tool.usage || tool.page + " ekranında hedefleri seçip işlemi incele.") + "\n" + args[0] + " — " + tool.page + " ekranını açar."};
    throw Error("Komut bulunamadı. yardım yazarak listeyi aç.");
  }
  if (name === "stop" || name === "durdur" || (name === "rpc" && args.length)) {
    if ((name === "rpc" && (args[0] !== "stop" || args.length !== 1)) || (name !== "rpc" && args.length)) throw Error(name === "rpc" ? "Kullanım: rpc veya rpc stop" : "Kullanım: stop");
    if (!services.tool) throw Error("Bu komut bu oturumda kullanılamıyor.");
    return {text: await services.tool(name, args)};
  }
  if (name === "studio" && !args.length) return {text: "Genel bakış açılıyor.", navigate: "Genel bakış"};
  if (name === "cancel" && !args.length) return {text: "Komut satırı temizlendi. Devam eden işleri durdurmak için stop yaz."};
  const tool = terminalTools[name];
  if (tool) {
    if (!args.length) return {text: tool.page + " açılıyor.", navigate: tool.page};
    if (!tool.usage) throw Error("Bu araçta hedef ve onay seçimi " + tool.page + " ekranında yapılır. Ekranı açmak için yalnız " + name + " yaz.");
    if (!services.tool) throw Error("Bu komut bu oturumda kullanılamıyor.");
    return {text: await services.tool(name, args)};
  }
  const managerDraft = parseManagerCommand(line);
  if (managerDraft)
    return {
      text: "Yönetim alanları hazır. Güncel hedefleri Sunucu Yönetimi ekranında incele; işlem başlatılmadı.",
      navigate: "Sunucu Yönetimi",
      managerDraft,
    };
  const input = line.trim().replace(/^\//, "").toLocaleLowerCase("tr").replace(/\s+/g, " ");
  if (input.length > 160) throw Error("Komut en fazla 160 karakter olabilir.");
  if (input === "temizle" || input === "clear") return { text: "", clear: true };
  if (input === "yardım" || input === "help") return { text: commandHelp };
  if (input.startsWith("git ")) {
    const target = destinations[input.slice(4) as keyof typeof destinations];
    if (!target) throw Error("Bölüm bulunamadı. " + commandHelp);
    return { text: target + " açılıyor.", navigate: target };
  }
  if (input === "arşivler") {
    const rows = await services.archives();
    return {
      text:
        rows.length +
        " arşiv\n" +
        rows.map((r) => r.name + " · " + r.count + " mesaj").join("\n"),
    };
  }
  if (input === "yedekler") {
    const rows = await services.backups();
    return {
      text:
        rows.length +
        " kanal yedeği\n" +
        rows
          .map(
            (r) =>
              r.guild.name +
              " · " +
              r.channels.reduce((n, c) => n + c.messages, 0) +
              " mesaj",
          )
          .join("\n"),
    };
  }
  if (input === "işler" || input === "jobs") {
    const rows = services.jobs().slice(0, 20);
    return {
      text: rows.length
        ? "Son işlemler\n" +
          rows
            .map(
              (r) =>
                r.title +
                " · " +
                ({
                  completed: "Tamamlandı",
                  failed: "Kontrol gerekli",
                  running: "Sürüyor",
                }[r.outcome] || r.outcome) +
                " · " +
                r.message,
            )
            .join("\n")
        : "Kayıtlı işlem yok.",
    };
  }
  if (input === "rpc") {
    const value = await services.rpc();
    return {
      text: value.connected
        ? "Discord RPC bağlı · " + value.application_id
        : "Discord RPC yayını kapalı.",
    };
  }
  if (input === "durum") {
    const [archives, backups] = await Promise.all([
      services.archives(),
      services.backups(),
    ]);
    return {
      text:
        archives.length +
        " metin arşivi · " +
        backups.length +
        " kanal yedeği · " +
        services.jobs().length +
        " kayıtlı işlem",
    };
  }
  throw Error("Komut tanınmadı. Kullanılabilir komutlar için yardım yaz.");
}
