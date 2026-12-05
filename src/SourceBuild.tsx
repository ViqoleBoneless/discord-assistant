import { PluginCatalog } from "./PluginCatalog";
import { readSourceWorkspace } from "./source-workspace";
import { useRef, useState, useEffect } from "react";
import { taskControls } from "./task-control";
import { invoke, isTauri } from "@tauri-apps/api/core";
import {
  OperationDialog,
  type Operation,
  type OperationJob,
} from "./OperationDialog";
import { downloadJson } from "./discord";
type Action =
  | "login_plugin"
  | "setup"
  | "update"
  | "clone"
  | "dependencies"
  | "build"
  | "add_plugin"
  | "add_plugins"
  | "remove_plugin"
  | "restore_plugin"
  | "inject"
  | "inject_branch";
type FileSource = { path: string; text: string };
type Workspace = {
  root: string;
  userplugins: string;
  exists: boolean;
  valid: boolean;
  node: boolean;
  pnpm: boolean;
  git: boolean;
};
type Plan = {
  ticket: string;
  root: string;
  variant: string;
  action: Action;
  hash: string;
  commands: string[];
  plugins: string[];
  files: number;
  bytes: number;
  script: string;
  node: string;
  pnpm: string;
  git: string;
};
type Receipt = {
  id: string;
  root: string;
  variant: string;
  action: Action | "login_plugin";
  plugin: string | null;
  state: string;
  phase: string;
  logs: string[];
  message: string;
  backup: string | null;
  artifacts: { name: string; sha256: string; bytes: number }[];
};
const actions: Record<Action | "login_plugin", string> = {
  login_plugin: "Giriş eklentisini kur / güncelle",
  setup: "Masaüstünde özel kaynağı hazırla",
  update: "Resmî kaynağı güncelle ve onar",
  clone: "Resmi kaynağı klonla",
  dependencies: "Bağımlılıkları kur",
  build: "Kaynağı derle",
  add_plugin: "Eklentiyi ekle ve derle",
  add_plugins: "Kuyruktaki eklentileri birlikte ekle ve derle",
  remove_plugin: "Eklentiyi kaldır ve derle",
  restore_plugin: "Kaldırılan eklentiyi geri al ve derle",
  inject: "Seçili Discord’a uygula",
  inject_branch: "Mevcut kaynağı seçili Discord’a inject et",
};
const states: Record<string, string> = {
  running: "Sürüyor",
  succeeded: "Tamamlandı",
  failed: "Başarısız",
  cancelled: "Durduruldu",
  interrupted: "Kontrol gerekli",
};
export function SourceBuild({
  parentBusy,
  onBusy,
  onJob,
  workflow,
}: {
  workflow?: "setup" | "manage";
  parentBusy: boolean;
  onBusy: (b: boolean) => void;
  onJob: (j: OperationJob) => void;
}) {
  const [repository, setRepository] = useState(""),
    [subfolder, setSubfolder] = useState("");
  const [workspaces, setWorkspaces] = useState<Record<string, Workspace | undefined>>({});
  const [customRoots, setCustomRoots] = useState<Record<string, string | undefined>>({});
  const [variant, setVariant] = useState("vencord"),
    [action, setAction] = useState<Action>(workflow==="manage"?"build":"setup"),
    [plugin, setPlugin] = useState(""),
    [restore, setRestore] = useState(""),
    [files, setFiles] = useState<FileSource[]>([]),
    [plan, setPlan] = useState<Plan | null>(null),
    [history, setHistory] = useState<Receipt[]>([]),
    [receipt, setReceipt] = useState<Receipt | null>(null),
    [operation, setOperation] = useState<Operation | null>(null),
    [busy, setBusy] = useState(false),
    [status, setStatus] = useState("");
  const [queue, setQueue] = useState<{ name: string; files: FileSource[] }[]>(
    [],
  );
  const folder = useRef<HTMLInputElement | null>(null),
    active = useRef(false),
    desktop = isTauri();
  const [workspaceRefresh,setWorkspaceRefresh]=useState(0);
  const [includeLogin,setIncludeLogin]=useState(true);
  const [clients,setClients]=useState<{id:string;installed:boolean;modification:string}[]>([]);
  const [clientsLoaded, setClientsLoaded] = useState(false);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [installedPlugins, setInstalledPlugins] = useState<string[]>([]);
  const [pluginsLoading, setPluginsLoading] = useState(false);
  const [pluginError, setPluginError] = useState("");
  const [channel,setChannel]=useState("stable");
  const workspace = workspaces[variant];
  const root = customRoots[variant] ?? workspace?.root ?? "";
  const validRoot = !!root.trim() && (root.trim() !== workspace?.root || !!workspace?.valid);

  useEffect(() => {
    if (!desktop) return;
    let live = true;
    for (const name of ["vencord", "equicord"]) {
      void readSourceWorkspace<Workspace>(name, false).then(w => {
        if (live) setWorkspaces(old => ({ ...old, [name]: w }));
      }, e => { if (live) setStatus(String(e)); });
    }
    void invoke<typeof clients>("source_clients").then(list => {
      if (!live) return;
      setClients(list);
      setClientsLoaded(true);
      setChannel(old => list.some(c => c.installed && c.id === old)
        ? old : list.find(c => c.installed)?.id ?? "stable");
    }, e => { if (live) { setClientsLoaded(true); setStatus(String(e)); } });
    return () => { live = false; };
  }, [desktop, workspaceRefresh]);
  useEffect(()=>{setAction(workflow==="setup"?"setup":"build");setPlan(null);},[workflow]);
  const disabled = busy || parentBusy;
  function working(b: boolean) {
    setBusy(b);
    onBusy(b);
  }
  async function readHistory() {
    if (historyLoading) return;
    setHistoryLoading(true);
    try {
      setHistory(await invoke<Receipt[]>("source_history"));
    } catch (e) {
      setStatus(String(e));
    } finally {
      setHistoryLoading(false);
    }
  }
  useEffect(() => {
    setInstalledPlugins([]);
    setPluginError("");
    setPluginsLoading(false);
    if (!desktop || !validRoot || workflow === "setup" || action !== "remove_plugin") return;
    let live = true;
    setPluginsLoading(true);
    const timer = setTimeout(() => {
      void invoke<string[]>("source_plugins", { root: root.trim(), variant }).then(names => {
        if (!live) return;
        setInstalledPlugins(names);
        setPlugin(current => names.includes(current) ? current : "");
      }, e => { if (live) setPluginError(String(e)); }).finally(() => {
        if (live) setPluginsLoading(false);
      });
    }, 250);
    return () => { live = false; clearTimeout(timer); };
  }, [action, desktop, root, validRoot, variant, workflow, workspaceRefresh]);
  async function prepare(review: boolean, override?: Action) {
    const selectedAction = override || action;
    if (disabled || active.current) return;
    working(true);
    setStatus("Kaynak ve araçlar inceleniyor…");
    try {
      const p = await invoke<Plan>("source_prepare", {
        request: {
          login_plugin: review && selectedAction === "setup" && includeLogin,
          channel: workflow ? channel : null,
          root: (workflow === "setup" ? workspace?.root ?? root : root).trim(),
          variant,
          action: review ? selectedAction : "build",
          plugin:
            ["add_plugin", "remove_plugin"].includes(selectedAction) && review
              ? plugin
              : null,
          files: selectedAction === "add_plugin" && review ? files : null,
          restore: selectedAction === "restore_plugin" && review ? restore : null,
          batch: selectedAction === "add_plugins" && review ? queue : null,
        },
      });
      setPlan(p);
      setStatus(
        "Kaynak incelemesi hazır. " +
          p.plugins.length +
          " özel eklenti bulundu.",
      );
      if (!review) return;
      const detail =
        actions[p.action] +
        "\nKaynak: " +
        p.root +
        "\nTür: " +
        p.variant +
        "\nSHA-256: " +
        p.hash +
        "\nKomut: " +
        p.commands.join(" → ") +
        "\nBetik: " +
        p.script +
        (plugin ? "\nEklenti: " + plugin : "") +
        (p.files
          ? "\n" +
            p.files +
            " dosya / " +
            p.bytes +
            " bayt: " +
            (p.action === "add_plugins"
              ? queue.flatMap((p) => p.files.map((f) => p.name + "/" + f.path))
              : files.map((f) => f.path)
            ).join(", ")
          : "") +
        "\nEksik Git, Node.js ve pnpm kurulum sırasında hazırlanır. Dosya değişikliklerinden önce seçili Discord ve aynı kaynağı kullanan açık sürümler kapatılır; işlem sonunda yeniden açılır.";
      setOperation({
        title: actions[p.action],
        detail,
        stoppable: p.action !== "inject",
        run: async (signal) => {
          signal.throwIfAborted();
          active.current = true;
          let id = "";
          let cancelSent = false;
          const cancel = () => {
            if (id && !cancelSent) {
              cancelSent = true;
              invoke("source_cancel", { id }).catch(() => {});
            }
          };
          try {
            id = await invoke<string>("source_execute", { ticket: p.ticket });
            signal.addEventListener("abort", cancel, { once: true });
            if (signal.aborted) cancel();
            const start = Date.now();
            while (true) {
              const r = await invoke<Receipt>("source_status", { id });
              setReceipt(r);
              if (r.state !== "running") {
                void readHistory();
                if (r.state !== "succeeded") throw Error(r.message);
                setWorkspaceRefresh(n=>n+1);
                return r.message;
              }
              if (Date.now() - start > 25 * 60 * 1000) {
                cancel();
                throw Error(
                  "İşlem takibi süre sınırına ulaştı. Kaynak makbuzunu ve kurtarma klasörünü denetle.",
                );
              }
              await new Promise((resolve) => setTimeout(resolve, 750));
            }
          } finally {
            signal.removeEventListener("abort", cancel);
            active.current = false;
            setPlan(null);
          }
        },
      });
    } catch (e) {
      setStatus(String(e));
    } finally {
      working(false);
    }
  }
  const selectedClient=clients.find(c=>c.id===channel);
  const injectExisting=workflow==="setup" && !includeLogin && !!workspace?.valid && !!selectedClient?.installed && selectedClient.modification==="Tespit edilmedi";
  const branchName=channel==="stable"?"Stable":channel==="ptb"?"PTB":"Canary";
  const setupLabel=injectExisting?branchName+"’ye inject et":"Custom Vencord Kurulumunu başlat";
  return (
    <section className={"sourceBuild "+(workflow||"")}>
      {workflow&&<div className="sourceWorkspace sourceSelection">
        <label className="hookInput">Discord sürümü<select value={channel} disabled={disabled} onChange={e=>{setChannel(e.target.value);const selected=clients.find(c=>c.id===e.target.value);if(selected&&["Vencord","Equicord"].includes(selected.modification))setVariant(selected.modification.toLowerCase());setPlan(null);}}>{clients.filter(c=>c.installed).map(c=><option key={c.id} value={c.id}>Discord {c.id.toUpperCase()} · {c.modification}</option>)}</select></label>
        <label className="hookInput">Özel kaynak<select value={variant} disabled={disabled} onChange={e=>{setVariant(e.target.value);setPlan(null);}}>{[["vencord", "Vencord"], ["equicord", "Equicord"]].map(([id, label]) => {
          const source = workspaces[id];
          return <option value={id} key={id}>{label} · {source ? source.valid ? "Kaynak bulundu" : "Kaynak hazır değil" : "Kaynak aranıyor…"}</option>;
        })}</select></label>
        <p>{workflow === "setup" ? workspace?.root : root}</p>
        {desktop && !clientsLoaded && <p className="resourceHint" role="status">Discord kurulumları aranıyor…</p>}
        {clientsLoaded && !clients.some(c=>c.installed) && <p role="status">Kurulu Stable, PTB veya Canary bulunamadı.</p>}
      </div>}
      {workflow==="setup"&&<><h2>{injectExisting?"Mevcut kaynağı Discord’a uygula":"Custom Vencord Kurulumunu başlat"}</h2><p className="resourceHint">Eksik Git, Node.js ve pnpm kurulur. Resmî depo masaüstüne klonlanır, src/userplugins oluşturulur, kaynak derlenir ve seçili Discord’a uygulanır. Geçerli kaynak varsa korunarak kullanılır. Derlemeden önce seçili Discord ve aynı kaynağı kullanan açık sürümler kapatılır; işlem sonunda yeniden açılır.</p><label className="checkLabel"><input type="checkbox" checked={includeLogin} disabled={disabled} onChange={e=>setIncludeLogin(e.target.checked)}/>DiscordAsistan giriş eklentisi de kurulsun mu?</label><button className="primary" disabled={!desktop||disabled||!workspace||!selectedClient?.installed||workspace.exists&&!workspace.valid} onClick={()=>prepare(true,injectExisting?"inject_branch":"setup")}>{setupLabel}</button></>}
      {workflow==="setup"&&workspace?.exists&&!workspace.valid&&<p role="alert" className="resourceHint">Hedef klasör mevcut ancak geçerli kaynak içermiyor. Dosyaların korunuyor. Klasörü yeniden adlandırıp tekrar dene.</p>}
      {workflow==="setup"&&status&&<p className="workspaceStatus" role="status">{status}</p>}
      <div hidden={workflow==="setup"}>
      {workflow==="manage"&&<div className="hookTabs">{([["add_plugin","Yeni eklenti kur"],["remove_plugin","Eklenti kaldır"],["build","Kaynağı derle"],["inject","Seçili Discord’a uygula"]] as [Action,string][]).map(([id,label])=><button key={id} disabled={disabled} aria-pressed={action===id} onClick={()=>{setAction(id);setPlan(null);}}>{label}</button>)}</div>}
      <button className="textButton" disabled={!desktop||disabled||!workspace?.valid||root.trim()!==workspace.root} onClick={()=>prepare(true,"login_plugin")}>Giriş eklentisini kur / güncelle</button>
      <div hidden={!!workflow}><div className="sectionTitle">
        <h2>Özel Vencord / Equicord</h2>
        <button
          className="textButton"
          disabled={!desktop || historyLoading}
          onClick={readHistory}
        >
          {historyLoading ? "Derleme geçmişi okunuyor…" : "Derleme geçmişini oku"}
        </button>
      </div>
      <p className="resourceHint">
        Altyapını seç; masaüstündeki kaynak yolunu senin için hazırlayalım.
        Resmî depo klonlanır, src/userplugins klasörü açılır ve bağımlılıklar
        kurulur. Ardından özel eklentilerini ekleyip derleyebilirsin.
      </p>
      </div>
      <details className="sourceAdvanced"><summary>Kaynak yolu ve araçlar (gelişmiş)</summary><button className="textButton" disabled={!desktop || historyLoading} onClick={readHistory}>{historyLoading ? "Derleme geçmişi okunuyor…" : "Derleme geçmişini oku"}</button>
      <div className="sourceSteps">
        {[
          "Altyapını seç",
          "Kaynağı hazırla",
          "Eklentileri ekle",
          "Derle ve kur",
        ].map((s, i) => (
          <span key={s}>
            <b>0{i + 1}</b>
            {s}
          </span>
        ))}
      </div>
      {workspace && (
        <div className="sourceWorkspace">
          <strong>
            {workspace.exists
              ? workspace.valid
                ? "Mevcut kaynak bulundu"
                : "Bu klasör farklı bir içerik barındırıyor"
              : "Masaüstüne kurulacak"}
          </strong>
          <p>{workspace.root}</p>
          <small>Özel eklentilerin: {workspace.userplugins}</small>
          <div>
            {[
              ["Git", workspace.git],
              ["Node.js", workspace.node],
              ["pnpm", workspace.pnpm],
            ].map(([name, ok]) => (
              <span key={String(name)}>
                {ok ? "✓" : "○"} {name}
              </span>
            ))}
          </div>
        </div>
      )}
      {!desktop && (
        <p className="resourceHint">
          Kaynak derleme Windows EXE sürümünde kullanılabilir.
        </p>
      )}
      <div className="sourceConfig">
        <label className="hookInput">
          Kaynak türü
          <select
            aria-label="Kaynak türü"
            value={variant}
            disabled={disabled}
            onChange={(e) => {
              setVariant(e.target.value);
              setPlan(null);
            }}
          >
            <option value="vencord">Vencord</option>
            <option value="equicord">Equicord</option>
          </select>
        </label>
        <label className="hookInput">
          Tam kaynak klasörü
          <input
            aria-label="Özel derleme kaynak yolu"
            value={root}
            disabled={disabled}
            placeholder="C:\Projeler\Vencord"
            onChange={(e) => {
              const path = e.target.value;
              setCustomRoots(old => ({ ...old, [variant]: path }));
              setPlan(null);
            }}
          />
        </label>
        <button
          className="textButton"
          disabled={!desktop || disabled || !validRoot}
          onClick={() => prepare(false)}
        >
          Kaynağı oku
        </button>
        <button
          className="textButton"
          disabled={!desktop || disabled || !validRoot}
          onClick={() =>
            invoke("source_open_folder", { root, variant }).catch((e) =>
              setStatus(String(e)),
            )
          }
        >
          Eklenti klasörünü aç
        </button>
      </div>
      </details>
      {plan && (
        <details>
          <summary>İncelenen kaynak ve araçlar</summary>
          <p className="resourceHint">SHA-256: {plan.hash}</p>
          <p className="resourceHint">
            Node: {plan.node || "Bulunamadı"}
            <br />
            pnpm: {plan.pnpm || "Bulunamadı"}
            <br />
            Git: {plan.git || "Bulunamadı"}
          </p>
          <p className="resourceHint">
            Özel eklentiler: {plan.plugins.join(", ") || "Yok"}
          </p>
          <pre>{plan.script}</pre>
        </details>
      )}

      <details className="sourceAdvanced"><summary>Diğer kaynak işlemleri</summary><label className="hookInput">
        İşlem
        <select
          aria-label="Kaynak işlemi"
          value={action}
          disabled={disabled}
          onChange={(e) => {
            setAction(e.target.value as Action);
            setPlan(null);
          }}
        >
          {Object.entries(actions).filter(([key]) => !["login_plugin","inject_branch"].includes(key)).map(([key, label]) => (
            <option value={key} key={key}>
              {label}
            </option>
          ))}
        </select>
      </label></details>
      {["add_plugin", "remove_plugin"].includes(action) && (
        <label className="hookInput">
          Eklenti klasör adı
          {action === "remove_plugin" && <>
            <select aria-label="Kurulu özel eklenti" value={plugin} disabled={disabled || pluginsLoading || !installedPlugins.length} onChange={e=>setPlugin(e.target.value)}>
              <option value="">{pluginsLoading ? "Eklentiler aranıyor…" : installedPlugins.length ? "Eklenti seç" : "Kurulu özel eklenti bulunamadı"}</option>
              {installedPlugins.map(name => <option key={name} value={name}>{name}</option>)}
            </select>
            {pluginError && <span className="resourceHint" role="alert">{pluginError}</span>}
          </>}
          <input hidden={action==="remove_plugin"}
            aria-label="Özel eklenti adı"
            disabled={disabled}
            value={plugin}
            maxLength={64}
            placeholder="MyPlugin"
            onChange={(e) => {
              setPlugin(e.target.value);
              setPlan(null);
            }}
          />
        </label>
      )}
      {(files.length > 0 || queue.length > 0) && (
        <section className="pluginQueue">
          <h3>Birlikte derlenecek eklentiler</h3>
          <p className="resourceHint">
            Kaynaklarını seçip kuyruğa ekle. Tüm eklentiler tek derlemede
            hazırlanır.
          </p>
          {files.length > 0 && (
            <button
              className="textButton"
              disabled={disabled || !plugin.trim() || queue.length >= 30}
              onClick={() => {
                if (
                  !/^[A-Za-z][A-Za-z0-9_-]{0,63}$/.test(plugin) ||
                  queue.some(
                    (p) => p.name.toLowerCase() === plugin.toLowerCase(),
                  )
                ) {
                  setStatus("Geçerli ve benzersiz eklenti adı seç.");
                  return;
                }
                setQueue((old) => [
                  ...old,
                  { name: plugin, files: structuredClone(files) },
                ]);
                setFiles([]);
                setPlugin("");
                setPlan(null);
              }}
            >
              Seçili kaynağı kuyruğa ekle
            </button>
          )}
          {queue.map((p) => (
            <div className="resourceRow" key={p.name}>
              <span>
                {p.name} · {p.files.length} dosya
              </span>
              <button
                className="textButton"
                disabled={disabled}
                onClick={() => {
                  setQueue((old) => old.filter((x) => x.name !== p.name));
                  setPlan(null);
                }}
              >
                Kuyruktan çıkar
              </button>
            </div>
          ))}
          {queue.length > 0 && (
            <button
              className="textButton"
              disabled={disabled}
              onClick={() => {
                setAction("add_plugins");
                setPlan(null);
              }}
            >
              Kuyruk için derleme seç
            </button>
          )}
        </section>
      )}
      <details className="pluginImport">
        <summary>GitHub deposundan özel eklenti al</summary>
        <div className="templateGrid">
          <label className="hookInput">
            GitHub deposu
            <input
              value={repository}
              disabled={disabled}
              placeholder="https://github.com/sahip/depo"
              onChange={(e) => setRepository(e.target.value)}
            />
          </label>
          <label className="hookInput">
            Depo içindeki eklenti klasörü · gerekiyorsa
            <input
              value={subfolder}
              disabled={disabled}
              placeholder="Örn. MyPlugin"
              onChange={(e) => setSubfolder(e.target.value)}
            />
          </label>
        </div>
        <button
          className="textButton"
          disabled={disabled || !repository.trim()}
          onClick={async () => {
            working(true);
            const requestId =
              Date.now().toString() +
              crypto.getRandomValues(new Uint32Array(1))[0];
            const release = taskControls.begin({
              key: requestId,
              title: "GitHub eklenti kaynağı",
              detail: repository,
              route: { page: "Vencord Studio" },
              stop: () => {
                void invoke("source_cancel", { id: requestId }).catch(() => {});
              },
            });
            try {
              const value = await invoke<{
                plugin: string;
                files: FileSource[];
              }>("source_repo_plugin", {
                repository: repository.trim(),
                subfolder: subfolder.trim(),
                requestId,
              });
              setFiles(value.files);
              setPlugin(value.plugin);
              setAction("add_plugin");
              setPlan(null);
              setStatus(
                "Eklenti kaynağı alındı. Eklemek ve derlemek için işlemi incele.",
              );
            } catch (e) {
              setStatus(String(e));
            } finally {
              release();
              working(false);
            }
          }}
        >
          Depodan kaynak al
        </button>
      </details>
      <PluginCatalog
        disabled={!desktop || disabled}
        onSelect={(name, files) => {
          setPlugin(name);
          setFiles(files);
          setAction("add_plugin");
          setPlan(null);
          setStatus("Kaynak ve lisans hazır. Eklemek için işlemi incele.");
        }}
      />
      {action === "add_plugin" && (
        <label className="hookInput">
          Tek dosyalı eklenti (.ts / .tsx)
          <input
            type="file"
            accept=".ts,.tsx"
            disabled={disabled}
            onChange={async (e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (!f) return;
              try {
                if (f.size > 2 * 1024 * 1024)
                  throw Error("Eklenti 2 MB sınırını aşıyor.");
                setFiles([
                  {
                    path: f.name.endsWith(".tsx") ? "index.tsx" : "index.ts",
                    text: new TextDecoder("utf-8", { fatal: true }).decode(
                      await f.arrayBuffer(),
                    ),
                  },
                ]);
                setPlugin(
                  f.name
                    .replace(/\.tsx?$/i, "")
                    .replace(/[^A-Za-z0-9_-]/g, "_")
                    .replace(/^[^A-Za-z]+/, "Plugin")
                    .slice(0, 64),
                );
                setPlan(null);
              } catch (e) {
                setStatus(String(e));
              }
            }}
          />
        </label>
      )}
      {action === "add_plugin" && (
        <>
          <input
            ref={(el) => {
              folder.current = el;
              el?.setAttribute("webkitdirectory", "");
            }}
            hidden
            type="file"
            multiple
            onChange={async (e) => {
              const selected = Array.from(e.target.files ?? []);
              e.target.value = "";
              if (disabled) return;
              working(true);
              try {
                if (
                  !selected.length ||
                  selected.length > 200 ||
                  selected.some((f) => f.size > 2 * 1024 * 1024) ||
                  selected.reduce((n, f) => n + f.size, 0) > 8 * 1024 * 1024
                )
                  throw Error(
                    "1–200 dosya, dosya başına 2 MB, toplam 8 MB sınırı.",
                  );
                const next = [];
                for (const f of selected) {
                  const path = f.webkitRelativePath
                    ? f.webkitRelativePath.split("/").slice(1).join("/")
                    : f.name;
                  next.push({
                    path,
                    text: new TextDecoder("utf-8", { fatal: true }).decode(
                      await f.arrayBuffer(),
                    ),
                  });
                }
                setFiles(next);
                setPlan(null);
                setStatus(
                  next.length +
                    " yerel kaynak dosyası seçildi. Henüz kopyalanmadı.",
                );
              } catch (e) {
                setFiles([]);
                setStatus(String(e));
              } finally {
                working(false);
              }
            }}
          />
          <button
            className="textButton"
            disabled={disabled}
            onClick={() => folder.current?.click()}
          >
            Yerel eklenti klasörünü seç
          </button>
          <p className="resourceHint">
            {files.length} dosya seçildi · index.ts veya index.tsx gerekli.
            Mevcut aynı adlı eklenti üzerine yazılmaz.
          </p>
        </>
      )}
      {action === "restore_plugin" && <>
        <button className="textButton" disabled={!desktop || historyLoading} onClick={readHistory}>
          {historyLoading ? "Derleme geçmişi okunuyor…" : "Derleme geçmişini oku"}
        </button>
        <label className="hookInput">
          Başarılı kaldırma makbuzu
          <select
            value={restore}
            disabled={disabled}
            onChange={(e) => setRestore(e.target.value)}
          >
            <option value="">Önce derleme geçmişini oku</option>
            {history
              .filter(
                (r) =>
                  r.action === "remove_plugin" &&
                  r.state === "succeeded" &&
                  r.backup &&
                  r.root === root.trim() &&
                  r.variant === variant,
              )
              .map((r) => (
                <option key={r.id} value={r.id}>
                  {r.plugin} / {r.id}
                </option>
              ))}
          </select>
        </label>
      </>}
      <button
        className="primary"
        disabled={!desktop || disabled || !validRoot || (action === "remove_plugin" && !installedPlugins.includes(plugin))}
        onClick={() => prepare(true)}
      >
        Kaynak işlemini incele
      </button>
      <p className="workspaceStatus" role="status">
        {status}
      </p>
      </div>
      {receipt && (
        <section className="sourceReceipt">
          <p className="resourceHint">
            Makbuz {receipt.id} · Kurtarma klasörü: {receipt.root}
            \.studio-source\{receipt.id}
          </p>
          <h3>
            {receipt.phase} · {states[receipt.state] ?? receipt.state}
          </h3>
          <p>{receipt.message}</p>
          {receipt.backup && (
            <p className="resourceHint">Kurtarma: {receipt.backup}</p>
          )}
          <pre aria-label="Kaynak derleme günlüğü">
            {(receipt.state === "running" ? receipt.logs.slice(-200) : receipt.logs).join("\n") || "Araç çıktısı bekleniyor…"}
          </pre>
          {receipt.artifacts.map((a) => (
            <p className="resourceHint" key={a.name}>
              {a.name} · {a.bytes} bayt
              <br />
              SHA-256: {a.sha256}
            </p>
          ))}
          <button
            className="textButton"
            disabled={disabled}
            onClick={() =>
              downloadJson("kaynak-derleme_" + receipt.id + ".json", receipt)
            }
          >
            Derleme makbuzunu indir
          </button>
        </section>
      )}
      {history.length > 0 && (
        <details>
          <summary>Son {history.length} kaynak işlemi</summary>
          {history.map((r) => (
            <div className="resourceRow" key={r.id}>
              <div>
                <strong>
                  {actions[r.action]} · {states[r.state] ?? r.state}
                </strong>
                <small>
                  {r.variant} · {r.root}
                </small>
              </div>
              <button
                className="textButton"
                disabled={disabled}
                onClick={async () => {
                  try {
                    setReceipt(
                      await invoke<Receipt>("source_status", { id: r.id }),
                    );
                  } catch (e) {
                    setStatus(String(e));
                  }
                }}
              >
                Makbuzu aç
              </button>
            </div>
          ))}
        </details>
      )}
      <OperationDialog
        operation={operation}
        onClose={() => setOperation(null)}
        onBusy={working}
        onJob={onJob}
        route={{ page: "Vencord Studio" }}
      />
    </section>
  );
}
