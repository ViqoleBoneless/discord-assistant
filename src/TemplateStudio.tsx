import {isConfirmation} from "./confirmation";
import { UserText } from "./UserText";
import {TemplateLibrary} from "./TemplateLibrary";
import { useRef, useState, useEffect } from "react";
import { TemplateEditor } from "./TemplateEditor";
import { channelTypeNames } from "./channel-settings";
import { taskControls, navigateTask } from "./task-control";
import { Download, FolderInput, Layers3, Square, X } from "lucide-react";
import { downloadJson, type DiscordClient, type Guild } from "./discord";
import {
  applyTemplate,
  createJournal,
  journalKey,
  loadJournal,
  parseSourceTemplate,
  parseTemplate,
  integrationPermissionRoles,
  resolvePending,
  skipReasons,
  type Template,
  type Journal,
} from "./templates";
import type { Operation, OperationJob } from "./OperationDialog";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { GuildPicker } from "./Pickers";
type Props = {
  templateId?: string;
  templateRequestAt?: number;
  client: DiscordClient;
  guilds: Guild[];
  actor: string;
  busy: boolean;
  onBusy: (b: boolean) => void;
  onJob: (j: OperationJob) => void;
  onOperation: (o: Operation) => void;
};
async function transferLock<T>(action: () => Promise<T>) {
  if (!navigator.locks) throw Error("Bu ortam aktarım kilidini desteklemiyor.");
  return navigator.locks.request(
    "discordasistan-template-transfer",
    { ifAvailable: true },
    async (lock) => {
      if (!lock) throw Error("Başka bir pencerede aktarım işlemi sürüyor.");
      return action();
    },
  );
}
export function TemplateStudio({
  templateId,
  templateRequestAt,
  client,
  guilds,
  actor,
  busy,
  onBusy,
  onJob,
  onOperation,
}: Props) {
  const [libraryOpen,setLibraryOpen]=useState(false);
  async function chooseTemplate(id:string){
    if(busy)return;onBusy(true);
    try{setTemplate(parseTemplate(await invoke("template_open",{actor,id})));setSkippedSourceChannels(0);setLibraryOpen(false);setStatus("Kütüphanedeki şablon açıldı. Hedef sunucuyu seçip aktarımı inceleyebilirsin.");}
    catch(error){setStatus(String(error));}finally{onBusy(false);}
  }
  useEffect(()=>{if(templateId)void chooseTemplate(templateId);},[actor,templateId,templateRequestAt]);
  async function saveLibrary(){if(!template)return;try{await invoke("template_save",{template});setStatus("Şablon Arşivler’deki şablon kütüphanesine kaydedildi.");}catch(error){setStatus(String(error));}}
  const [source, setSource] = useState("");
  const [target, setTarget] = useState("");
  const [options, setOptions] = useState({
    reuse: true,
    skipMissingMembers: true,
    copyEveryone: true,
  });
  const [template, setTemplate] = useState<Template | null>(null);
  const [skippedSourceChannels, setSkippedSourceChannels] = useState(0);
  const [reviewPlan, setReviewPlan] = useState<Journal | null>(null);
  const [journal, setJournal] = useState<Journal | null>(() => {
    try {
      return loadJournal(localStorage.getItem(journalKey));
    } catch {
      return null;
    }
  });
  const [status, setStatus] = useState("");
  const [confirm, setConfirm] = useState("");
  const [resolvedId, setResolvedId] = useState("");
  const [running, setRunning] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const modal = useRef<HTMLDialogElement>(null);
  const active = useRef<AbortController | null>(null);
  const consumed = useRef(false);
  function save(j: Journal) {
    localStorage.setItem(journalKey, JSON.stringify(j));
    setJournal(structuredClone(j));
  }
  async function snapshot() {
    if (busy || !source) return;
    onBusy(true);
    setStatus("");
    try {
      setTemplate(null);
      setSkippedSourceChannels(0);
      const roles = await client.get<Template["roles"]>("/guilds/" + source + "/roles");
      const channels = await client.get<Template["channels"]>("/guilds/" + source + "/channels");
      const result = parseSourceTemplate({
        source_guild_id: source,
        name: guilds.find((g) => g.id === source)?.name ?? "",
        roles,
        channels,
      });
      setTemplate(result.template);
      setSkippedSourceChannels(result.skippedChannels);
      setStatus("Kaynak sunucu okundu.");
    } catch (e) {
      setStatus((e as Error).message);
    } finally {
      onBusy(false);
    }
  }
  useEffect(() => {
    if (source) void snapshot();
  }, [source]);
  async function file(file: File | undefined) {
    if (!file || busy) return;
    onBusy(true);
    setStatus("");
    try {
      if (file.size > 2 * 1024 * 1024)
        throw Error("Şablon dosyası 2 MB sınırını aşıyor.");
      setTemplate(
        parseTemplate(JSON.parse((await file.text()).replace(/^\uFEFF/, ""))),
      );
      setSkippedSourceChannels(0);
      setStatus("Şablon içe aktarıldı.");
    } catch (e) {
      setStatus((e as Error).message);
    } finally {
      onBusy(false);
    }
  }
  function review(resume: boolean) {
    if (busy) return;
    try {
      const plan = resume
        ? loadJournal(localStorage.getItem(journalKey))
        : createJournal(template!, target, actor, options);
      if (!plan) throw Error("Devam edilecek aktarım yok.");
      if (plan.actor !== actor) throw Error("Aktarım kaydı başka hesaba ait.");
      if (plan.pending)
        throw Error("Önce belirsiz adımın nesne kimliğini doğrula.");
      if (!resume && loadJournal(localStorage.getItem(journalKey)))
        throw Error("Yeni aktarım için önce mevcut aktarım kaydını kapat.");
      setReviewPlan(plan);
      setConfirm("");
      consumed.current = false;
      setStatus("");
      modal.current?.showModal();
    } catch (e) {
      setStatus((e as Error).message);
    }
  }
  async function start() {
    if (
      !reviewPlan ||
      !isConfirmation(confirm, "AKTAR") ||
      active.current ||
      consumed.current
    )
      return;
    consumed.current = true;
    const copy = structuredClone(reviewPlan);
    const control = new AbortController();
    active.current = control;
    setRunning(true);
    onBusy(true);
    const key = crypto.randomUUID(),
      at = Date.now();
    const job = (outcome: OperationJob["outcome"], message: string) =>
      onJob({
        key,
        at,
        title: "Sunucu şablonu aktarımı",
        detail: copy.template.name + " / Hedef " + copy.target,
        outcome,
        message,
      });
    job("running", "Ön kontroller sürüyor.");
    const release = taskControls.begin({
      key,
      title: "Sunucu şablonu aktarımı",
      detail: copy.template.name,
      route: { page: "Discord", view: "Şablonlar" },
      stop: () => control.abort(),
      show: () => modal.current?.showModal(),
    });
    try {
      const message = await transferLock(async () => {
        const latest = loadJournal(localStorage.getItem(journalKey));
        if (latest && JSON.stringify(latest) !== JSON.stringify(copy))
          throw Error(
            "Aktarım kaydı başka pencerede değişti. Görünümü yenile.",
          );
        save(copy);
        return applyTemplate(
          client,
          copy,
          actor,
          control.signal,
          save,
          (text) => {
            setStatus(text);
            job("running", text);
          },
        );
      });
      setStatus(message);
      job("completed", message);
    } catch (e) {
      const text = control.signal.aborted
        ? "Aktarım durduruldu. Oluşturulan nesneler kayıtta tutuluyor."
        : (e as Error).message;
      setStatus(text);
      job("failed", text);
    } finally {
      release();
      active.current = null;
      setRunning(false);
      onBusy(false);
    }
  }
  async function reconcile() {
    if (busy || !journal || journal.actor !== actor) return;
    onBusy(true);
    try {
      await transferLock(async () => {
        const latest = loadJournal(localStorage.getItem(journalKey));
        if (!latest || JSON.stringify(latest) !== JSON.stringify(journal))
          throw Error("Aktarım kaydı değişti. Görünümü yenile.");
        return resolvePending(
          client,
          structuredClone(latest),
          resolvedId,
          save,
        );
      });
      setStatus("Belirsiz adım doğrulandı. Aktarıma devam edebilirsin.");
      setResolvedId("");
    } catch (e) {
      setStatus((e as Error).message);
    } finally {
      onBusy(false);
    }
  }
  return (
    <section className="templateStudio">
      <div className="sectionTitle">
        <h1>Sunucu Kopyalayıcı</h1>
        <Layers3 size={20} />
      </div>
      <p className="resourceHint">
        Rol, kategori, metin, ses, duyuru, sahne, forum ve medya kanallarını
        hedefin desteği doğrulandıktan sonra ekle. Konular ve mesajlar
        klonlanmaz; entegrasyon rolleri yeniden oluşturulmaz.
      </p>
      <GuildPicker
        guilds={guilds}
        label="Kaynak sunucu"
        value={source}
        onChange={setSource}
        disabled={busy}
        action={
          <button className="primary" disabled={busy || !source} onClick={snapshot}>
            Kaynağı oku
          </button>
        }
      />
      <button
        className="textButton"
        disabled={busy || !isTauri()}
        aria-expanded={libraryOpen}
        onClick={() => setLibraryOpen(open => !open)}
      >
        Kütüphaneden seç
      </button>
      {libraryOpen&&<TemplateLibrary actor={actor} busy={busy} picker onChoose={id=>void chooseTemplate(id)} onJob={onJob}/>}
      <div className="fieldTools">
        <button
          className="textButton"
          disabled={busy || !template || !isTauri()}
          onClick={() => void saveLibrary()}
        >
          Kütüphaneye kaydet
        </button>
        <button
          className="textButton"
          disabled={busy}
          onClick={() => input.current?.click()}
        >
          <FolderInput size={16} />
          Şablon içe aktar
        </button>
        <button
          className="textButton"
          disabled={busy || !template}
          onClick={() => downloadJson("sunucu.dtemplate", template)}
        >
          <Download size={16} />
          Şablonu indir
        </button>
      </div>
      <input
        hidden
        type="file"
        ref={input}
        accept=".dtemplate,.json"
        aria-label="Sunucu şablon dosyası"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          void file(f);
        }}
      />
      {template && (
        <>
          <h3>{template.name}</h3>
          {skippedSourceChannels > 0 && (
            <p className="resourceHint" role="status">
              Desteklenmeyen türler ve bunlara bağlı kanallar atlandı · {skippedSourceChannels}
            </p>
          )}
          <TemplateEditor
            key={
              template.source_guild_id +
              ":" +
              template.channels.map((c) => c.id).join(",")
            }
            template={template}
            busy={busy || !!journal}
            onChange={setTemplate}
          />
          <p className="resourceHint">
            {
              template.roles.filter(
                (r) => r.id !== template.source_guild_id && !r.managed,
              ).length
            }{" "}
            rol / {template.channels.length} kanal
          </p>
          {integrationPermissionRoles(template).length > 0 && <p className="resourceHint" role="status">Kanal izinlerini korumak için {integrationPermissionRoles(template).length} entegrasyon rolünün normal rol kopyası da oluşturulacak. Kimseye otomatik atanmaz; bot veya entegrasyon ayrıca kurulmalıdır.</p>}
          <div className="templateList">
            {template.channels.map((c) => (
              <div className="resourceRow" key={c.id}>
                <span>{channelTypeNames[c.type]}</span>
                <strong><UserText>{c.name}</UserText></strong>
              </div>
            ))}
          </div>
          <GuildPicker
            guilds={guilds.filter((g) => g.id !== template.source_guild_id)}
            adminOnly
            label="Hedef sunucu"
            value={target}
            onChange={setTarget}
            disabled={busy}
          />
          <details className="templateEditor">
            <summary>Aktarım seçenekleri</summary>
            {(
              [
                [
                  "reuse",
                  "Aynı ada, ayarlara ve izinlere sahip mevcut nesneleri kullan",
                ],
                [
                  "skipMissingMembers",
                  "Hedefte bulunmayan üyelerin özel kanal izinlerini atla",
                ],
                [
                  "copyEveryone",
                  "@everyone temel izinlerini de değiştir · hedefin mevcut kanallarını etkiler",
                ],
              ] as const
            ).map(([key, title]) => (
              <label className="checkLabel" key={key}>
                <input
                  type="checkbox"
                  disabled={busy || !!journal}
                  checked={options[key]}
                  onChange={(e) =>
                    setOptions((old) => ({ ...old, [key]: e.target.checked }))
                  }
                />
                {title}
              </label>
            ))}
          </details>
          <button
            className="primary"
            disabled={busy || !target || !!journal}
            onClick={() => review(false)}
          >
            Aktarımı incele
          </button>
        </>
      )}
      {journal && (
        <section className="transferCheckpoint">
          <h3>Kaydedilmiş aktarım</h3>
          <p className="resourceHint">
            {journal.template.name} / Hedef {journal.target}
            <br />
            {Object.keys(journal.roles).length - 1} rol ve{" "}
            {Object.keys(journal.channels).length} kanal eşlendi.
          </p>
          {!!journal.skipped?.length && (
            <details>
              <summary>Atlanan öğeler</summary>
              <ul>
                {journal.skipped.map(({ kind, source, reason }) => {
                  const items = kind === "role" ? journal.template.roles : journal.template.channels;
                  return <li key={kind + source}>{items.find((item) => item.id === source)?.name} · {skipReasons[reason]}</li>;
                })}
              </ul>
            </details>
          )}
          {journal.pending ? (
            <>
              <p className="resourceHint">
                {journal.pending.kind === "role" && journal.pending.source === journal.template.source_guild_id
                  ? "@everyone adımını kontrol etmek ve aktarıma devam etmek için hedef sunucunun kimliğini gir."
                  : <>Son oluşturma adımının sonucu belirsiz. Discord’da oluşan{" "}
                    {journal.pending.kind === "role" ? "rolün" : "kanalın"}{" "}
                    kimliğini gir.</>}
              </p>
              <label className="hookInput">
                Oluşturulan nesne kimliği
                <input
                  value={resolvedId}
                  disabled={busy}
                  onChange={(e) => setResolvedId(e.target.value)}
                />
              </label>
              <button
                className="textButton"
                disabled={busy || !resolvedId || journal.actor !== actor}
                onClick={reconcile}
              >
                Nesneyi doğrula
              </button>
            </>
          ) : (
            <button
              className="textButton"
              disabled={busy || journal.actor !== actor}
              onClick={() => review(true)}
            >
              Aktarıma devam et
            </button>
          )}
          <button
            className="textButton"
            disabled={busy}
            onClick={() => downloadJson("aktarim-kaydi.json", journal)}
          >
            Aktarım kaydını indir
          </button>
          <button
            className="textButton"
            disabled={busy}
            onClick={() =>
              onOperation({
                title: "Aktarım kaydını kapat",
                detail:
                  "Yerel takip kaydı silinecek. Hedefte oluşan rol ve kanallar kalır. Aynı şablonu yeniden başlatmak çift kayıt oluşturabilir.",
                run: async () => {
                  return transferLock(async () => {
                    localStorage.removeItem(journalKey);
                    setJournal(null);
                    return "Yerel aktarım kaydı kapatıldı.";
                  });
                },
              })
            }
          >
            Kaydı kapatmayı incele
          </button>
        </section>
      )}
      <p className="workspaceStatus" role="status">
        {status}
      </p>
      <dialog
        className="deliveryDialog"
        ref={modal}
        aria-labelledby="templateConfirmTitle"
        onCancel={(e) => {
          if (active.current) e.preventDefault();
        }}
      >
        <div className="deliveryHead">
          <h2 id="templateConfirmTitle">Şablon aktarımını onayla</h2>
          <button
            disabled={running}
            aria-label="Aktarım penceresini kapat"
            onClick={() => modal.current?.close()}
          >
            <X size={18} />
          </button>
        </div>
        <div className="deliveryBody">
          <p>
            {reviewPlan?.template.name} →{" "}
            {guilds.find((g) => g.id === reviewPlan?.target)?.name ??
              reviewPlan?.target}
          </p>
          <p className="resourceHint">
            {"Roller, kategoriler, kanallar ve kanal izinleri hedefe kopyalanır. Hedefteki üyelerin erişimi sahip oldukları rollere göre değişebilir."}
          </p>
          <p className="resourceHint">
            {reviewPlan?.options?.copyEveryone
              ? "Kaynağın @everyone temel izinleri hedefe uygulanır. Bu, mevcut kanalların erişimini etkileyebilir."
              : "Hedefin @everyone temel izinleri kullanılır."}
          </p>
          {reviewPlan?.template.roles.some((role) => role.integrationPlaceholder) && (
            <p className="resourceHint">
              {"Entegrasyonların kanal izinleri yeni normal rollere kopyalanır. Bu roller kimseye atanmaz. Botlar ve entegrasyonlar ayrıca kurulur."}
            </p>
          )}
          {!consumed.current && (
            <label className="hookInput">
              Onaylamak için AKTAR yaz
              <input
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
              />
            </label>
          )}
          <p className="workspaceStatus" role="status">
            {status}
          </p>
        </div>
        <div className="deliveryFoot">
          {running && (
            <button
              className="textButton"
              onClick={() => {
                modal.current?.close();
                navigateTask({ page: "İşlem merkezi" });
              }}
            >
              İşlem merkezinde izle
            </button>
          )}
          {running ? (
            <button className="primary" onClick={() => active.current?.abort()}>
              <Square size={16} />
              Durdur
            </button>
          ) : (
            <>
              <button
                className="textButton"
                onClick={() => modal.current?.close()}
              >
                Kapat
              </button>
              {!consumed.current && (
                <button
                  className="primary"
                  disabled={!isConfirmation(confirm, "AKTAR")}
                  onClick={start}
                >
                  Şablonu uygula
                </button>
              )}
            </>
          )}
        </div>
      </dialog>
    </section>
  );
}
