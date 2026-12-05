export type Field = { name: string; value: string; inline?: boolean };
export type Embed = {
  title?: string;
  description?: string;
  url?: string;
  color?: number;
  timestamp?: string;
  author?: { name: string; url?: string; icon_url?: string };
  footer?: { text: string; icon_url?: string };
  image?: { url: string };
  thumbnail?: { url: string };
  fields?: Field[];
};
export type Draft = {
  content?: string;
  username?: string;
  avatar_url?: string;
  tts?: boolean;
  embeds?: Embed[];
  allowed_mentions?: {
    parse?: string[];
    users?: string[];
    roles?: string[];
    replied_user?: boolean;
  };
};
export const blank: Draft = { allowed_mentions: { parse: [] } };
function fail(message: string): never {
  throw new Error(message);
}
function object(
  value: unknown,
  keys: string[],
  label: string,
): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value))
    fail(label + " bir nesne olmalı.");
  for (const k of Object.keys(value))
    if (!keys.includes(k)) fail(label + " içinde desteklenmeyen alan: " + k);
  return value as Record<string, unknown>;
}
function chars(value: unknown, max: number, label: string, required = false) {
  if (value === undefined && !required) return 0;
  if (typeof value !== "string" || (required && !value.trim()))
    fail(label + " için metin gir.");
  if (/[\u0000\uD800-\uDFFF]/u.test(value))
    fail(label + " geçersiz bir karakter içeriyor.");
  const length = Array.from(value).length;
  if (length > max) fail(label + " en fazla " + max + " karakter olabilir.");
  return length;
}
function link(value: unknown, label: string, required = false) {
  if (value === undefined && !required) return;
  if (typeof value === "string" && !/\s/.test(value)) {
    try {
      const u = new URL(value);
      if (/^https?:$/.test(u.protocol) && u.host && !u.username && !u.password)
        return;
    } catch {
      /* Invalid URL */
    }
  }
  fail(label + " için geçerli bir HTTP veya HTTPS adresi gir.");
}
function list(value: unknown, limit: number, label: string): unknown[] {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > limit)
    fail(label + " en fazla " + limit + " öğelik bir liste olmalı.");
  return value;
}
function boolean(value: unknown, label: string) {
  if (value !== undefined && typeof value !== "boolean")
    fail(label + " true veya false olmalı.");
}
function mentions(value: unknown) {
  if (value === undefined) return;
  const m = object(
    value,
    ["parse", "users", "roles", "replied_user"],
    "allowed_mentions",
  );
  const parse = list(m.parse, 3, "parse");
  if (
    parse.some(
      (x) =>
        !["users", "roles", "everyone"].includes(String(x)) ||
        typeof x !== "string",
    ) ||
    new Set(parse).size !== parse.length
  )
    fail("Geçersiz mention ayarı.");
  for (const key of ["users", "roles"]) {
    const ids = list(m[key], 100, key);
    if (
      ids.some((x) => typeof x !== "string" || !/^\d{1,20}$/.test(x)) ||
      (ids.length && parse.includes(key))
    )
      fail("Geçersiz mention kimlikleri.");
  }
  boolean(m.replied_user, "replied_user");
}
function embedText(value: unknown, index: number) {
  const label = "Embed " + (index + 1);
  const e = object(
    value,
    [
      "title",
      "description",
      "url",
      "color",
      "timestamp",
      "author",
      "footer",
      "image",
      "thumbnail",
      "fields",
    ],
    label,
  );
  let n =
    chars(e.title, 256, "Başlık") + chars(e.description, 4096, "Açıklama");
  let visible = [e.title, e.description].some(
    (x) => typeof x === "string" && x.trim(),
  );
  link(e.url, "Başlık bağlantısı");
  if (
    e.color !== undefined &&
    (typeof e.color !== "number" ||
      !Number.isInteger(e.color) ||
      e.color < 0 ||
      e.color > 0xffffff)
  )
    fail("Renk 0–16777215 aralığında bir tamsayı olmalı.");
  if (e.timestamp !== undefined) {
    if (
      typeof e.timestamp !== "string" ||
      !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?(Z|[+-]\d\d:\d\d)$/.test(
        e.timestamp,
      ) ||
      !Number.isFinite(Date.parse(e.timestamp))
    )
      fail("Tarih saat dilimi içeren ISO biçiminde olmalı.");
    const day = e.timestamp.slice(0, 10);
    if (new Date(day + "T00:00:00Z").toISOString().slice(0, 10) !== day)
      fail("Takvim tarihi geçersiz.");
  }
  if (e.author !== undefined) {
    const a = object(e.author, ["name", "url", "icon_url"], "Yazar");
    n += chars(a.name, 256, "Yazar adı", true);
    link(a.url, "Yazar bağlantısı");
    link(a.icon_url, "Yazar simgesi");
    visible = true;
  }
  if (e.footer !== undefined) {
    const f = object(e.footer, ["text", "icon_url"], "Altbilgi");
    n += chars(f.text, 2048, "Altbilgi", true);
    link(f.icon_url, "Altbilgi simgesi");
    visible = true;
  }
  for (const k of ["image", "thumbnail"])
    if (e[k] !== undefined) {
      link(object(e[k], ["url"], "Görsel").url, "Görsel", true);
      visible = true;
    }
  for (const item of list(e.fields, 25, "Embed alanları")) {
    const f = object(item, ["name", "value", "inline"], "Alan");
    n +=
      chars(f.name, 256, "Alan adı", true) +
      chars(f.value, 1024, "Alan değeri", true);
    boolean(f.inline, "Yan yana");
    visible = true;
  }
  if (!visible)
    fail(label + " için bir başlık, açıklama, görsel veya alan ekle.");
  return n;
}
export function validate(value: unknown,options:{attachments?:boolean}={}): Draft {
  const d = object(
    value,
    ["content", "username", "avatar_url", "tts", "embeds", "allowed_mentions"],
    "Taslak",
  );
  chars(d.content, 2000, "Mesaj");
  chars(d.username, 80, "Gönderen adı");
  link(d.avatar_url, "Avatar");
  boolean(d.tts, "tts");
  mentions(d.allowed_mentions);
  const embeds = list(d.embeds, 10, "Embedler");
  const total = embeds.map(embedText).reduce((a, b) => a + b, 0);
  if (total > 6000) fail("Embedlerdeki toplam metin 6000 karakteri aşıyor.");
  if (!options.attachments && !embeds.length && !(typeof d.content === "string" && d.content.trim()))
    fail("Bir mesaj yaz veya embed ekle.");
  return d as Draft;
}
/** Discord adds read-only fields to fetched embeds; retain every writable field. */
export function editableWebhookMessage(message:{content?:string;embeds?:unknown[]}):Draft{
 const pick=(v:any,keys:string[])=>Object.fromEntries(keys.filter(k=>v?.[k]!==undefined).map(k=>[k,v[k]]));
 const embeds=(message.embeds||[]).map((raw:any)=>{if(raw.type&&raw.type!=="rich")throw Error("Bu mesajdaki embed türü düzenlenemiyor; yeni bir taslak kullan.");const e:any=pick(raw,["title","description","url","color","timestamp","fields"]);for(const key of ["image","thumbnail"])if(raw[key]?.url)e[key]={url:raw[key].url};if(raw.author)e.author=pick(raw.author,["name","url","icon_url"]);if(raw.footer)e.footer=pick(raw.footer,["text","icon_url"]);return e;});
 return{content:message.content||"",embeds,allowed_mentions:{parse:[]}};
}
export function parseDraft(source: string): Draft {
  if (source.length > 256 * 1024) fail("JSON taslağı 256 KB sınırını aşıyor.");
  let value: unknown;
  try {
    value = JSON.parse(source.replace(/^\uFEFF/, ""));
  } catch {
    fail("JSON okunamadı. Sözdizimini kontrol et.");
  }
  return validate(value);
}
