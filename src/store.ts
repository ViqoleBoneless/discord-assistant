import { invoke, isTauri } from "@tauri-apps/api/core";

type LocalArchive = {
  entry: { id: string; name: string; count: number; imported: number };
  messages: { author: string; text: string; date: string }[];
};

let database: Promise<IDBDatabase> | undefined;
function connect() {
  return (database ??= new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open("discordasistan-studio-v2", 1);
    req.onupgradeneeded = () =>
      req.result.createObjectStore("archives", { keyPath: "entry.id" });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => {
      database = undefined;
      reject(new Error("Yerel kütüphane açılamadı."));
    };
  }));
}
function result<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
async function browserCommand(command: string, args: Record<string, string>) {
  const db = await connect();
  const read = () => db.transaction("archives").objectStore("archives");
  if (command === "library") {
    const all: LocalArchive[] = await result(read().getAll());
    return all.map((a) => a.entry).sort((a, b) => b.imported - a.imported);
  }
  if (command === "open_archive") {
    const found = await result(read().get(args.id));
    if (!found) throw new Error("Arşiv bulunamadı.");
    return found;
  }
  if (command !== "import_backup") throw new Error("Bilinmeyen işlem.");
  const bytes = new TextEncoder().encode(args.raw);
  if (bytes.length > 16 * 1024 * 1024)
    throw new Error("Dosya 16 MB sınırını aşıyor.");
  let messages: LocalArchive["messages"];
  try {
    const rows = JSON.parse(args.raw.replace(/^\uFEFF/, ""));
    if (!Array.isArray(rows)) throw new Error();
    messages = rows.map((row) => {
      if (typeof row?.content !== "string" || typeof row.timestamp !== "string")
        throw new Error();
      return {
        author:
          row.author?.global_name ||
          row.author?.username ||
          "Bilinmeyen kullanıcı",
        text: row.content,
        date: row.timestamp,
      };
    });
    if (messages.some((row) => typeof row.author !== "string"))
      throw new Error();
  } catch {
    throw new Error("DiscordAsistan mesaj yedeği bekleniyor (backup_*.json).");
  }
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  const id = Array.from(new Uint8Array(digest), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
  const entry = {
    id,
    name: args.name,
    count: messages.length,
    imported: Date.now(),
  };
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction("archives", "readwrite");
    tx.oncomplete = () => resolve();
    tx.onabort = () =>
      reject(
        new Error(
          tx.error?.name === "ConstraintError"
            ? "Bu yedek zaten kütüphanede."
            : "Arşiv kaydedilemedi.",
        ),
      );
    tx.objectStore("archives").add({ entry, messages });
  });
  return entry;
}
export async function run<T>(
  command: string,
  args: Record<string, string> = {},
): Promise<T> {
  return isTauri()
    ? invoke<T>(command, args)
    : (browserCommand(command, args) as Promise<T>);
}
