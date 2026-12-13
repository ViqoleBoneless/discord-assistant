export type TaskRoute = {
  page:
    | "Discord"
    | "Webhook Studio"
    | "AI Asistan"
    | "Vencord Studio"
    | "İndirme koruması"
    | "Arşivler"
    | "Kütüphane"
    | "Yedek kasası"
    | "Rich Presence"
    | "İşlem merkezi";
  view?:
    | "Sunucular"
    | "Konuşmalar"
    | "Anti Beast"
    | "Toplu işlemler"
    | "Arkadaşlar"
    | "Şablonlar"
    | "Yedekler"
    | "Toplu DM"
    | "Üye ve roller"
    | "Toplu rol"
    | "Emojiler"
    | "Profil & ID"
    | "Sunucu medyası"
    | "Güvenlik"
    | "Sunucu Yönetimi"
    | "Embed çıkarıcı"
    | "Sunucu şablonları";
  backup?: string;
  template?: string;
  conversation?: "server" | "dm" | "threads";
  management?: "audit" | "bans";
};
export type LiveTask = {
  key: string;
  title: string;
  detail: string;
  route: TaskRoute;
  stop?: () => void;
  show?: () => void;
  stopping?: boolean;
};
let tasks: LiveTask[] = [];
const pendingKey="discordasistan.interrupted.v1";
type Interrupted=Pick<LiveTask,"key"|"title"|"detail"|"route"> & {at:number};
let interrupted:Interrupted[]=[];
try { interrupted=JSON.parse(localStorage.getItem(pendingKey)||"[]").filter((t:Interrupted)=>typeof t.key==="string"&&typeof t.title==="string"&&validRoute(t.route)).slice(0,100); } catch {}
const listeners = new Set<() => void>();
const emit = () => {try {localStorage.setItem(pendingKey,JSON.stringify([...interrupted,...tasks.map(({key,title,detail,route})=>({key,title,detail,route,at:Date.now()}))].slice(-100)));}catch {}listeners.forEach((fn) => fn());};
export const taskControls = {
  interrupted:()=>interrupted,
  dismiss(key:string){interrupted=interrupted.filter(t=>t.key!==key);emit();},
  subscribe(fn: () => void) {
    listeners.add(fn);
    return () => {
      listeners.delete(fn);
    };
  },
  snapshot: () => tasks,
  begin(task: LiveTask) {
    if (tasks.some((t) => t.key === task.key))
      throw Error("Bu işlem zaten izleniyor.");
    tasks = [...tasks, task];
    emit();
    let released = false;
    return () => {
      if (released) return;
      released = true;
      tasks = tasks.filter((t) => t.key !== task.key);
      emit();
    };
  },
  stop(key: string) {
    const task = tasks.find((t) => t.key === key);
    if (!task?.stop || task.stopping) return;
    tasks = tasks.map((t) => (t.key === key ? { ...t, stopping: true } : t));
    emit();
    task.stop();
  },
};
export function validRoute(value: unknown): value is TaskRoute {
  if (!value || typeof value !== "object") return false;
  const r = value as TaskRoute;
  return (
    [
      "Discord",
      "Webhook Studio",
      "AI Asistan",
      "Vencord Studio",
      "Arşivler",
      "Kütüphane",
      "Yedek kasası",
      "Rich Presence",
      "İndirme koruması",
      "İşlem merkezi",
    ].includes(r.page) &&
    (r.view === undefined ||
      [
        "Sunucular",
        "Konuşmalar",
        "Anti Beast",
        "Toplu işlemler",
        "Arkadaşlar",
        "Şablonlar",
        "Yedekler",
        "Toplu DM",
        "Üye ve roller",
        "Toplu rol",
        "Emojiler",
        "Güvenlik",
        "Profil & ID",
        "Sunucu medyası",
        "Sunucu Yönetimi",
        "Embed çıkarıcı",
        "Sunucu şablonları",
      ].includes(r.view)) &&
    (r.conversation === undefined || ["server", "dm", "threads"].includes(r.conversation)) &&
    (r.management === undefined || r.page === "Discord" && r.view === "Sunucu Yönetimi" && ["audit", "bans"].includes(r.management)) &&
    (r.template === undefined || /^[a-f0-9]{64}$/.test(r.template)) &&
    (r.backup === undefined || /^[a-f0-9-]{36}$/.test(r.backup))
  );
}
export function navigateTask(route: TaskRoute) {
  if (validRoute(route))
    window.dispatchEvent(
      new CustomEvent("studio-task-navigation", { detail: route }),
    );
}
export function historyRoute(job: {
  title: string;
  key: string;
  route?: TaskRoute;
}): TaskRoute {
  if (validRoute(job.route)) return job.route;
  const t = job.title.toLocaleLowerCase("tr");
  if (t.includes("webhook")) return { page: "Webhook Studio" };
  if (t.includes("vencord") || t.includes("equicord"))
    return { page: "Vencord Studio" };
  if (t.includes("gemini") || t.includes("ai görevi"))
    return { page: "AI Asistan" };
  if (t.includes("yedeği") || t.includes("yedek"))
    return {
      page: "Discord",
      view: "Yedekler",
      ...(/^backup-[a-f0-9-]{36}$/.test(job.key)
        ? { backup: job.key.slice(7) }
        : {}),
    };
  if (t.includes("şablon") || t.includes("aktarım kaydı"))
    return { page: "Discord", view: "Şablonlar" };
  if (t.includes("toplu dm")) return { page: "Discord", view: "Toplu DM" };
  if (t.includes("emoji")) return { page: "Discord", view: "Emojiler" };
  if (t.includes("arkadaş") || t.includes("engel") || t.includes("isteği"))
    return { page: "Discord", view: "Arkadaşlar" };
  if (t.includes("temizleyici")) return { page: "Discord", view: "Arkadaşlar" };
  if (t.includes("rol"))
    return {
      page: "Discord",
      view:
        t.includes("toplu") || t.includes("seçilen")
          ? "Toplu rol"
          : "Üye ve roller",
    };
  if (t.includes("seçilen") || t.includes("toplu"))
    return { page: "Discord", view: "Toplu işlemler" };
  return { page: "Discord", view: "Sunucular" };
}
