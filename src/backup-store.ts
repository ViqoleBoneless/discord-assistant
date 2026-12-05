import {
  advancePage,
  type BackupJob,
  type BackupStore,
  type BackupAsset,
  type BackupPage,
} from "./backups.ts";
import type { Message } from "./discord.ts";
import {diskAvailable,indexCommand,nativePages} from "./archive-native.ts";
let connection: Promise<IDBDatabase> | undefined;
function database() {
  return (connection ??= new Promise<IDBDatabase>((resolve, reject) => {
    const open = indexedDB.open("discordasistan-backups-v1", 1);
    let blocked = false;
    open.onupgradeneeded = () => {
      open.result.createObjectStore("jobs", { keyPath: "id" });
      open.result.createObjectStore("pages", {
        keyPath: ["job", "channel", "index"],
      });
      open.result.createObjectStore("assets", { keyPath: ["job", "key"] });
    };
    open.onsuccess = () => {
      if (blocked) {
        open.result.close();
        return;
      }
      open.result.onversionchange = () => {
        open.result.close();
        connection = undefined;
      };
      resolve(open.result);
    };
    open.onerror = () => {
      if (!blocked) connection = undefined;
      reject(Error("Yedek deposu açılamadı."));
    };
    open.onblocked = () => {
      blocked = true;
      connection = undefined;
      reject(Error("Başka Studio penceresi yedek deposunu kilitliyor."));
    };
  }));
}
function request<T>(value: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    value.onsuccess = () => resolve(value.result);
    value.onerror = () => reject(Error("Yedek deposu okunamadı."));
  });
}
function range(job: string) {
  return IDBKeyRange.bound([job], [job, []]);
}
async function mutate<T>(
  stores: string[],
  body: (
    tx: IDBTransaction,
    done: (value: T) => void,
    fail: (error: Error) => void,
  ) => void,
): Promise<T> {
  const db = await database();
  return new Promise<T>((resolve, reject) => {
    const tx = db.transaction(stores, "readwrite");
    let result: T, error: Error | undefined;
    tx.oncomplete = () => resolve(result);
    tx.onabort = () =>
      reject(
        error ??
          Error(
            tx.error?.name === "QuotaExceededError"
              ? "Yedek için cihazda yeterli depolama yok. Son kaydedilmiş sayfa korunuyor."
              : "Yedek kaydedilemedi. Son kaydedilmiş sayfa korunuyor.",
          ),
      );
    try {
      body(
        tx,
        (value) => {
          result = value;
        },
        (reason) => {
          error = reason;
          tx.abort();
        },
      );
    } catch (reason) {
      error = reason as Error;
      tx.abort();
    }
  });
}
function current(
  tx: IDBTransaction,
  expected: BackupJob,
  run: (value: BackupJob) => void,
  fail: (error: Error) => void,
) {
  const get = tx.objectStore("jobs").get(expected.id);
  get.onsuccess = () => {
    const stored = get.result as BackupJob | undefined;
    if (
      !stored ||
      stored.revision !== expected.revision ||
      stored.actor !== expected.actor
    ) {
      fail(Error("Yedek başka bir pencerede değişti. Listeyi yenile."));
      return;
    }
    try {
      run(stored);
    } catch (error) {
      fail(error as Error);
    }
  };
}
export const backupStore: BackupStore & {
  list(actor: string): Promise<BackupJob[]>;
  listAll(): Promise<BackupJob[]>;
  create(job: BackupJob): Promise<void>;
  importArchive(
    job: BackupJob,
    pages: BackupPage[],
    assets: BackupAsset[],
  ): Promise<void>;
  pages(job: string): Promise<BackupPage[]>;
  remove(job: string): Promise<void>;
  retry(job: BackupJob): Promise<BackupJob>;
  enableLarge(job: BackupJob): Promise<BackupJob>;
  iteratePages(
    job: string,
    start?: [string, number],
  ): AsyncIterable<BackupPage>;
  pageAssets(job: string, keys: string[]): Promise<BackupAsset[]>;
} = {
  async get(job) {
    const db = await database();
    const value = await request<BackupJob | undefined>(
      db.transaction("jobs").objectStore("jobs").get(job),
    );
    if (!value) throw Error("Yedek bulunamadı.");
    return value;
  },
  async list(actor) {
    const db = await database();
    const rows = await request<BackupJob[]>(
      db.transaction("jobs").objectStore("jobs").getAll(),
    );
    return rows
      .filter((j) => j.actor === actor && !j.imported)
      .sort((a, b) => b.created - a.created);
  },
  async listAll() {
    if(await diskAvailable()){const native=await indexCommand<BackupJob[]>("catalog",{});if(native.length)await mutate<void>(["jobs"],(tx,done)=>{for(const j of native){const q=tx.objectStore("jobs").get(j.id);q.onsuccess=()=>{if(!q.result)tx.objectStore("jobs").add(j);};}done();});}
    const db = await database();
    return (
      await request<BackupJob[]>(
        db.transaction("jobs").objectStore("jobs").getAll(),
      )
    ).sort((a, b) => b.created - a.created);
  },
  async create(job) {
    await mutate<void>(["jobs"], (tx, done) => {
      tx.objectStore("jobs").add(job);
      done();
    });
  },
  async importArchive(job, pages, assets) {
    await mutate<void>(["jobs", "pages", "assets"], (tx, done, fail) => {
      const get = tx.objectStore("jobs").get(job.id);
      get.onsuccess = () => {
        if (get.result) {
          fail(Error("Bu yedek zaten cihazda. Mevcut kayıt değiştirilmedi."));
          return;
        }
        tx.objectStore("jobs").add(job);
        for (const page of pages) tx.objectStore("pages").add(page);
        for (const asset of assets) tx.objectStore("assets").add(asset);
        done();
      };
    });
  },
  async update(job) {
    return mutate<BackupJob>(["jobs"], (tx, done, fail) =>
      current(
        tx,
        job,
        () => {
          const next = { ...job, revision: job.revision + 1 };
          tx.objectStore("jobs").put(next);
          done(next);
        },
        fail,
      ),
    );
  },
  async commitPage(job, channel, rows: Message[]) {
    const next = advancePage(job, channel, rows);
    return mutate<BackupJob>(["jobs", "pages", "assets"], (tx, done, fail) =>
      current(
        tx,
        job,
        () => {
          tx.objectStore("pages").add(next.page);
          for (const asset of next.assets) {
            const get = tx.objectStore("assets").get([job.id, asset.key]);
            get.onsuccess = () => {
              if (!get.result) tx.objectStore("assets").add(asset);
            };
          }
          tx.objectStore("jobs").put(next.job);
          done(next.job);
        },
        fail,
      ),
    );
  },
  async assets(job) {
    if ((await this.get(job)).nativeOnly) return indexCommand<BackupAsset[]>("assets",{job});
    const db = await database();
    return request<BackupAsset[]>(
      db.transaction("assets").objectStore("assets").getAll(range(job)),
    );
  },
  async pages(job) {
    if ((await this.get(job)).nativeOnly) {const pages:BackupPage[]=[];for await(const page of nativePages(job))pages.push(page);return pages;}
    const db = await database();
    return request<BackupPage[]>(
      db.transaction("pages").objectStore("pages").getAll(range(job)),
    );
  },
  async *iteratePages(
    job: string,
    start?: [string, number],
  ): AsyncGenerator<BackupPage> {
    if ((await this.get(job)).nativeOnly) {for await(const page of nativePages(job))if(!start||page.channel>start[0]||page.channel===start[0]&&page.index>=start[1])yield page;return;}
    let after: IDBValidKey = start ? [job, start[0], start[1]] : [job],
      exclusive = false;
    while (true) {
      const db = await database(),
        values: BackupPage[] = await request<BackupPage[]>(
          db
            .transaction("pages")
            .objectStore("pages")
            .getAll(IDBKeyRange.bound(after, [job, []], exclusive, false), 25),
        );
      if (!values.length) return;
      for (const page of values) yield page;
      const last = values[values.length - 1];
      after = [job, last.channel, last.index];
      exclusive = true;
    }
  },
  async *iterateAssets(job: string): AsyncGenerator<BackupAsset> {
    if ((await this.get(job)).nativeOnly) {yield* await indexCommand<BackupAsset[]>("assets",{job});return;}
    let after: IDBValidKey = [job],
      exclusive = false;
    while (true) {
      const db = await database(),
        values: BackupAsset[] = await request<BackupAsset[]>(
          db
            .transaction("assets")
            .objectStore("assets")
            .getAll(IDBKeyRange.bound(after, [job, []], exclusive, false), 1),
        );
      const asset: BackupAsset | undefined = values[0];
      if (!asset) return;
      yield asset;
      after = [job, asset.key];
      exclusive = true;
    }
  },
  async pageAssets(job, keys) {
    if ((await this.get(job)).nativeOnly) {const all=await indexCommand<BackupAsset[]>("assets",{job});return keys.map(key=>{const a=all.find(a=>a.key===key);if(!a)throw Error("Ek kaydı eksik.");return a;});}
    const db = await database(),
      store = db.transaction("assets").objectStore("assets");
    const rows = await Promise.all(
      keys.map((key) =>
        request<BackupAsset | undefined>(store.get([job, key])),
      ),
    );
    if (rows.some((r) => !r)) throw Error("Mesajın ek dosya kaydı eksik.");
    return rows as BackupAsset[];
  },
  async enableLarge(job) {
    return mutate<BackupJob>(["jobs", "assets"], (tx, done, fail) =>
      current(
        tx,
        job,
        () => {
          if (job.imported || job.volume)
            throw Error("Çevrimdışı kopya taramaya açılamaz.");
          const next: BackupJob = {
            ...job,
            large: true,
            revision: job.revision + 1,
            phase: "messages",
            error: "",
          };
          const cursor = tx.objectStore("assets").openCursor(range(job.id));
          cursor.onsuccess = () => {
            const row = cursor.result;
            if (!row) return;
            const a = row.value as BackupAsset;
            if (
              a.status === "skipped" &&
              a.error === "Ek dosya bütçesi 64 MB sınırına ulaştı."
            )
              row.update({ ...a, status: "pending", error: undefined });
            row.continue();
          };
          tx.objectStore("jobs").put(next);
          done(next);
        },
        fail,
      ),
    );
  },
  async commitAsset(job, asset) {
    return mutate<BackupJob>(["jobs", "assets"], (tx, done, fail) =>
      current(
        tx,
        job,
        () => {
          if (asset.job !== job.id)
            throw Error("Ek dosya farklı bir yedeğe ait.");
          const get = tx.objectStore("assets").get([job.id, asset.key]);
          get.onsuccess = () => {
            const stored = get.result as BackupAsset | undefined;
            if (!stored || stored.status !== "pending") {
              fail(Error("Ek dosya kaydı değişti."));
              return;
            }
            const next = {
              ...job,
              revision: job.revision + 1,
              assetBytes:
                job.assetBytes +
                (asset.status === "saved" ? (asset.data?.size ?? (asset.diskHash ? asset.size : 0)) : 0),
            };
            tx.objectStore("assets").put(asset);
            tx.objectStore("jobs").put(next);
            done(next);
          };
        },
        fail,
      ),
    );
  },
  async retry(job) {
    return mutate<BackupJob>(["jobs", "assets"], (tx, done, fail) =>
      current(
        tx,
        job,
        () => {
          const next: BackupJob = {
            ...job,
            revision: job.revision + 1,
            phase: "messages",
            error: "",
            channels: job.channels.map((c) =>
              c.status === "error"
                ? { ...c, status: "pending", error: undefined }
                : c,
            ),
          };
          const cursor = tx.objectStore("assets").openCursor(range(job.id));
          cursor.onsuccess = () => {
            const row = cursor.result;
            if (!row) return;
            const value = row.value as BackupAsset;
            if (value.status === "failed")
              row.update({ ...value, status: "pending", error: undefined });
            row.continue();
          };
          tx.objectStore("jobs").put(next);
          done(next);
        },
        fail,
      ),
    );
  },
  async remove(job) {
    await mutate<void>(["jobs", "pages", "assets"], (tx, done,fail) => {
      const scan=tx.objectStore("jobs").getAll();scan.onsuccess=()=>{if((scan.result as BackupJob[]).some(j=>j.incremental?.previous===job)){fail(Error("Bu kayda bağlı artımlı yedek var. Önce serinin son parçasını kaldır."));return;}
      tx.objectStore("jobs").delete(job);tx.objectStore("pages").delete(range(job));tx.objectStore("assets").delete(range(job));done();};
    });
    if(await diskAvailable())await indexCommand("remove",{job});
  },
};
