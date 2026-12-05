import { useEffect, useRef, useState } from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { Search } from "lucide-react";
import { UserText } from "./UserText";
import { SnapshotCompare } from "./SnapshotCompare";
import { downloadJson, type DiscordClient } from "./discord";
import { parseTemplate, type Template } from "./templates";
import { searchMatch } from "./ui-utils";
import { OperationDialog, type Operation, type OperationJob } from "./OperationDialog";
import { PanelState } from "./PanelState";

type Item = { id: string; name: string; roles: number; channels: number; source: string; removable: boolean };
type Props = {
  actor?: string;
  busy?: boolean;
  onChoose?: (id: string) => void;
  onJob?: (job: OperationJob) => void;
  picker?: boolean;
  client?: DiscordClient;
};

export function TemplateLibrary(props: Props) {
  const account = props.actor || "0";
  return <AccountTemplates key={account} {...props} account={account} />;
}

function AccountTemplates({ account, actor, busy, onChoose, onJob, picker, client }: Props & { account: string }) {
  const [items, setItems] = useState<Item[]>([]);
  const [query, setQuery] = useState("");
  const [listState, setListState] = useState<"loading" | "ready" | "error">("loading");
  const [feedback, setFeedback] = useState<{ text: string; error?: boolean } | null>(null);
  const [working, setWorking] = useState(false);
  const [opened, setOpened] = useState<Template | null>(null);
  const [operation, setOperation] = useState<Operation | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const sequence = useRef(0);
  const desktop = isTauri();
  const disabled = busy || working;
  const visible = items.filter(item => searchMatch(item.name, query));
  const canImport = desktop;

  async function refresh() {
    const id = ++sequence.current;
    setListState("loading");
    try {
      const rows = desktop ? await invoke<Item[]>("template_list", { actor: account }) : [];
      if (id !== sequence.current) return;
      setItems(rows);
      setListState("ready");
    } catch {
      if (id === sequence.current) setListState("error");
    }
  }

  useEffect(() => {
    void refresh();
    return () => { sequence.current++; };
  }, []);

  async function preview(id: string) {
    setWorking(true);
    setOpened(null);
    setFeedback(null);
    try {
      setOpened(parseTemplate(await invoke("template_open", { actor: account, id })));
    } catch (error) {
      setFeedback({ text: String(error), error: true });
    } finally {
      setWorking(false);
    }
  }

  async function importFile(file?: File) {
    if (!file) return;
    setWorking(true);
    setFeedback(null);
    try {
      if (file.size > 2 * 1024 * 1024) throw Error("Şablon 2 MB sınırını aşıyor.");
      const template = parseTemplate(JSON.parse(await file.text()));
      await invoke("template_save", { template });
      setOpened(template);
      setFeedback({ text: "Şablon kütüphaneye kaydedildi." });
      await refresh();
    } catch (error) {
      setFeedback({ text: String(error), error: true });
    } finally {
      setWorking(false);
    }
  }

  function remove(item: Item) {
    setOperation({
      title: "Yerel şablonu sil",
      detail: item.name + " şablonunun yerel kopyası kaldırılacak. Sunucudaki nesneler değişmez.",
      run: async () => {
        await invoke("template_remove", { actor: account, id: item.id });
        setItems(rows => rows.filter(row => row.id !== item.id));
        setOpened(null);
        await refresh();
        return "Yerel şablon silindi.";
      },
    });
  }

  function refreshButton() {
    void refresh();
  }

  return (
    <section className="templateLibrary" aria-label="Şablon kütüphanesi">
      <div className="sectionTitle">
        <h2>{picker ? "Kütüphaneden seç" : "Şablon kütüphanesi"}</h2>
        {listState !== "error" && <button className="textButton" disabled={disabled || listState === "loading"} onClick={refreshButton}>
          {listState === "loading" ? "Şablonlar okunuyor…" : "Kütüphaneyi yenile"}
        </button>}
      </div>
      <p className="resourceHint">
        Studio, V1 ve Sunucu Yönetimi şablonların burada bir arada. {actor
          ? "Seçtiğin şablonu Kopyalayıcı’da hedef sunucuya uygulayabilirsin."
          : "Hesabını bağladığında hesaba özel şablonların da görünür ve Kopyalayıcı’da kullanabilirsin."}
      </p>
      {(items.length > 0 || listState === "error") && <div className="fieldTools">
        {canImport && <button className="textButton" disabled={disabled} onClick={() => input.current?.click()}>Şablon içe aktar</button>}
        {items.length > 0 && <span>{items.length} kayıtlı şablon</span>}
      </div>}
      <input hidden type="file" accept=".dtemplate,.json" ref={input} aria-label="Kütüphaneye şablon dosyası" onChange={event => {
        const file = event.target.files?.[0];
        event.target.value = "";
        void importFile(file);
      }} />
      {items.length > 0 && <label className="hookInput">
        Şablon ara
        <input ref={search} value={query} onChange={event => setQuery(event.target.value)} placeholder="Sunucu veya şablon adı" />
      </label>}
      {listState === "error" && <PanelState kind="error" title="Şablonlar okunamadı."
        text={items.length ? "Son yüklenen şablonlar gösteriliyor." : undefined}
        action={<button className="textButton" disabled={disabled} onClick={refreshButton}>Tekrar dene</button>} />}
      {!visible.length && listState === "loading" && <PanelState kind="loading" title="Şablonlar okunuyor…" />}
      {!visible.length && listState === "ready" && (items.length ? (
        <PanelState icon={Search} title="Aramana uygun şablon yok."
          text="Farklı bir sunucu veya şablon adı dene."
          action={<button className="textButton" onClick={() => { setQuery(""); search.current?.focus(); }}>Aramayı temizle</button>} />
      ) : (
        <PanelState title={canImport ? "İlk şablonunu ekle" : "Kayıtlı şablon bulunamadı."}
          text={canImport ? "Bir şablon dosyası seç veya Kopyalayıcı’dan kütüphaneye kaydet." : undefined}
          action={canImport && <button className="primary" disabled={disabled} onClick={() => input.current?.click()}>Şablon içe aktar</button>} />
      ))}
      {visible.map(item => <div className="resourceRow" key={item.id}>
        <div>
          <strong><UserText>{item.name}</UserText></strong>
          <small>{item.roles} rol · {item.channels} kanal · {item.source === "v1" ? "V1 kütüphanesi" : item.source === "manager" ? "Sunucu Yönetimi" : "Studio"}</small>
        </div>
        <button className="textButton" disabled={disabled} onClick={() => void preview(item.id)}>Şablonu incele</button>
        {onChoose && <button className={picker ? "primary" : "textButton"} disabled={disabled} onClick={() => onChoose(item.id)}>
          {picker ? "Bu şablonu seç" : "Kopyalayıcıda aç"}
        </button>}
        {item.removable && <button className="textButton" disabled={disabled || listState === "loading"} onClick={() => remove(item)}>Sil</button>}
      </div>)}
      {feedback && <p className="workspaceStatus" role={feedback.error ? "alert" : "status"}>{feedback.text}</p>}
      {opened && <section className="templatePreview">
        <div className="sectionTitle"><h3><UserText>{opened.name}</UserText></h3>
          <button className="textButton" disabled={disabled} onClick={() => void downloadJson(opened.name + ".dtemplate", opened)}>Şablonu indir</button>
        </div>
        <p>{opened.roles.length} rol · {opened.channels.length} kanal</p>
        <details><summary>Roller ve kanallar</summary>
          <p className="resourceHint"><UserText>{opened.roles.map(role => role.name).join(", ")}</UserText></p>
          <p className="resourceHint"><UserText>{opened.channels.map(channel => channel.name).join(", ")}</UserText></p>
        </details>
      </section>}
      {(items.length > 0 || listState === "ready") && <SnapshotCompare items={items} actor={account} client={client} busy={!!disabled} />}
      <OperationDialog operation={operation} onClose={() => setOperation(null)} onBusy={setWorking} onJob={job => onJob?.(job)} route={{ page: "Arşivler", view: "Sunucu şablonları" }} />
    </section>
  );
}
