import {lookupUserProfile} from "./user-profile.ts";
import { id, type DiscordClient, type Role, type Member } from "./discord.ts";
import { relationships, memberPage } from "./people.ts";
import { readLinkedMessage, extractCard } from "./content-tools.ts";
import { tableText } from "./table-export.ts";
import { taskControls } from "./task-control.ts";

export async function terminalTool(command: string, args: string[], context: {
  client?: DiscordClient;
  theme?: string;
  setTheme?: (theme: "light" | "dark" | "system") => void;
  native: (command: string) => Promise<unknown>;
}): Promise<string> {
  const json = (value: unknown) => JSON.stringify(value, null, 2);
  const requireArgs = (valid: boolean, usage: string) => { if (!valid) throw Error("Kullanım: " + usage); };
  if (["stop", "durdur"].includes(command)) {
    const tasks = taskControls.snapshot().filter(task => task.stop && !task.stopping);
    tasks.forEach(task => taskControls.stop(task.key));
    return tasks.length ? `${tasks.length} işlem için durdurma istendi. Sonuçları İşlem merkezinden izle.` : "Durdurulabilir etkin işlem yok.";
  }
  if (command === "settings") {
    requireArgs(args.length === 1 && ["status", "dark", "light", "system"].includes(args[0]), "settings status|dark|light|system");
    if (args[0] !== "status") {
      if (!context.setTheme) throw Error("Görünüm ayarları kullanılamıyor.");
      context.setTheme(args[0] as "light" | "dark" | "system");
    }
    return "Tema: " + (args[0] === "status" ? context.theme : args[0]);
  }
  if (command === "vencord") {
    requireArgs(args.length === 1 && args[0] === "status", "vencord status");
    return json(await context.native("vencord_profiles"));
  }
  if (command === "rpc") {
    requireArgs(args.length === 1 && args[0] === "stop", "rpc stop");
    await context.native("presence_clear"); return "RPC yayını durduruldu.";
  }
  if (command === "lookup" && args[0] === "snowflake") {
    requireArgs(args.length === 2, "lookup snowflake ID");
    const value = BigInt(id(args[1]));
    return json({id: args[1], created: new Date(Number((value >> 22n) + 1420070400000n)).toISOString()});
  }
  const client = context.client;
  if (!client) throw Error("Bu sorgu için Discord hesabını bağla.");
  if (command === "friends") {
    requireArgs(args.length === 1 && args[0] === "list", "friends list");
    return json(relationships(await client.get("/users/@me/relationships")));
  }
  if (command === "serverleaver") {
    requireArgs(args.length === 1 && args[0] === "list", "serverleaver list");
    return json(await client.guilds());
  }
  if (command === "embed") {
    requireArgs(args.length === 1, "embed MESAJ_BAĞLANTISI");
    return json(extractCard((await readLinkedMessage(client, args[0])).message));
  }
  if (command === "lookup") {
    requireArgs(args.length === 2 && ["user", "invite"].includes(args[0]), "lookup snowflake|user|invite ID_VEYA_KOD");
    if (args[0] === "user") return json(await lookupUserProfile(client,args[1]));
    requireArgs(/^[A-Za-z0-9_-]{2,100}$/.test(args[1]), "lookup invite DAVET_KODU");
    return json(await client.get("/invites/" + args[1] + "?with_counts=true&with_expiration=true"));
  }
  if (command === "roles" || command === "members") {
    const members = command === "members";
    requireArgs(args.length === (members ? 3 : 2) && ["json", "md", "txt", "csv"].includes(args[1]) && (!members || ["all", "humans", "bots", "no-role"].includes(args[2])), members ? "members SUNUCU_ID json|md|txt|csv all|humans|bots|no-role" : "roles SUNUCU_ID json|md|txt|csv");
    const guild = id(args[0]);
    let columns: string[], rows: unknown[][], data: unknown;
    if (members) {
      const all: Member[] = []; let after = "";
      for (;;) {
        const page = await memberPage(client, guild, after); all.push(...page.rows);
        if (page.complete) break;
        if (all.length >= 10000) throw Error("Terminal üye sorgusu 10.000 kayıt sınırında durdu. Üye dizini ekranını kullan.");
        after = page.next;
      }
      const selected = all.filter(m => args[2] === "all" || (args[2] === "bots" ? !!m.user.bot : args[2] === "humans" ? !m.user.bot : !m.roles.length));
      data = selected; columns = ["Kimlik", "Kullanıcı", "Roller"];
      rows = selected.map(m => [m.user.id, m.user.username, m.roles.join(", ")]);
    } else {
      const roles = await client.get<Role[]>("/guilds/" + guild + "/roles");
      data = roles; columns = ["Kimlik", "Rol", "İzinler"]; rows = roles.map(r => [r.id, r.name, r.permissions]);
    }
    return args[1] === "json" ? json(data) : tableText(columns, rows, args[1] as "md" | "txt" | "csv");
  }
  throw Error("Bu komut desteklenmiyor. yardım yaz.");
}
