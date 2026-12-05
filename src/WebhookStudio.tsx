import { UserText } from "./UserText";
import {WebhookAdvanced} from "./WebhookAdvanced";
import {WebhookSchedule} from "./WebhookSchedule";
import { saveBlob } from "./file-save";
import { useEffect, useRef, useState } from "react";
import { DeliveryDialog, type Receipt } from "./DeliveryDialog";
import { PreviewImage } from "./PreviewImage";
import {
  Braces,
  Check,
  Download,
  FileInput,
  Layers3,
  MessageSquare,
  Plus,
  Trash2,
  Webhook,
} from "lucide-react";
import {
  blank,
  parseDraft,
  validate,
  type Draft,
  type Embed,
  type Field,
} from "./webhook";

const storageKey = "discordasistan.webhook.v1";
const example: Draft = {
  ...blank,
  username: "Topluluk ekibi",
  content: "Haftalık buluşma programı hazır.",
  embeds: [
    {
      title: "Topluluk buluşması",
      description: "Sorularını getir, birlikte konuşalım.",
      color: 0xff946a,
      fields: [
        { name: "Gün", value: "Cumartesi", inline: true },
        { name: "Saat", value: "20.00", inline: true },
      ],
      footer: { text: "Etkinlik duyurusu" },
    },
  ],
};
function readSaved() {
  try {
    const saved = localStorage.getItem(storageKey);
    return saved ? parseDraft(saved) : blank;
  } catch {
    return blank;
  }
}
function issue(d: Draft) {
  try {
    validate(d);
    return "";
  } catch (e) {
    return (e as Error).message;
  }
}
function Input({
  label,
  value,
  onChange,
  area = false,
  placeholder,
}: {
  label: string;
  value?: string;
  onChange: (s: string) => void;
  area?: boolean;
  placeholder?: string;
}) {
  const props = {
    value: value ?? "",
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
      onChange(e.target.value),
    placeholder,
  };
  return (
    <label className="hookInput">
      <span>{label}</span>
      {area ? <textarea rows={3} {...props} /> : <input {...props} />}
    </label>
  );
}
function Preview({ draft }: { draft: Draft }) {
  return (
    <section className="hookPreview">
      <div className="previewTitle">
        <MessageSquare size={16} />
        Mesaj önizlemesi
      </div>
      <p className="previewMediaHint">
        Görseller, Görseli yükle düğmesine bastığında belirtilen adresten
        alınır.
      </p>
      <div className="chat">
        <div className="hookAvatar">
          {draft.avatar_url ? (
            <PreviewImage
              url={draft.avatar_url}
              label="Gönderen görseli"
              kind="avatar"
            />
          ) : (
            <Webhook size={20} />
          )}
        </div>
        <div className="chatBody">
          <strong><UserText fallback={"DiscordAsistan"}>{draft.username}</UserText></strong>{" "}
          <span className="appTag">Uygulama</span>
          <p><UserText>{draft.content}</UserText></p>
          {draft.embeds?.map((e, i) => (
            <article
              className="embedPreview"
              key={i}
              style={{
                borderInlineStartColor:
                  e.color === undefined ? undefined : hex(e.color),
              }}
            >
              {e.author && (
                <small>
                  {e.author.icon_url && (
                    <PreviewImage
                      url={e.author.icon_url}
                      label="Yazar simgesi"
                      kind="icon"
                    />
                  )}
                  <UserText>{e.author.name}</UserText>
                </small>
              )}
              {e.title && <h3><UserText>{e.title}</UserText></h3>}
              {e.description && <p><UserText>{e.description}</UserText></p>}
              <div className="embedFields">
                {e.fields?.map((f, j) => (
                  <div className={f.inline ? "inline" : ""} key={j}>
                    <strong><UserText>{f.name}</UserText></strong>
                    <p><UserText>{f.value}</UserText></p>
                  </div>
                ))}
              </div>
              {e.thumbnail && (
                <PreviewImage
                  url={e.thumbnail.url}
                  label="Küçük görsel"
                  kind="thumbnail"
                />
              )}
              {e.image && (
                <PreviewImage url={e.image.url} label="Embed görseli" />
              )}
              {e.footer?.icon_url && (
                <PreviewImage
                  url={e.footer.icon_url}
                  label="Altbilgi simgesi"
                  kind="icon"
                />
              )}
              {(e.footer || e.timestamp) && (
                <small>
                  <UserText>{[e.footer?.text, e.timestamp].filter(Boolean).join(" / ")}</UserText>
                </small>
              )}
            </article>
          ))}
          {!draft.content && !draft.embeds?.length && (
            <p className="ghostText">Mesajın burada görünecek.</p>
          )}
        </div>
      </div>
    </section>
  );
}
const hex = (n: number) => "#" + n.toString(16).padStart(6, "0");
export function WebhookStudio({
  onReceipt,
}: {
  onReceipt: (r: Receipt) => void;
}) {
  const [mode,setMode]=useState<"classic"|"v2">("classic");
  const [modeBusy,setModeBusy]=useState(false);
  const [draft, setDraft] = useState<Draft>(readSaved);
  const [tab, setTab] = useState("Mesaj");
  const [idx, setIdx] = useState(0);
  const [raw, setRaw] = useState("");
  const [feedback, setFeedback] = useState("");
  const [saved, setSaved] = useState("");
  const upload = useRef<HTMLInputElement>(null);
  const revision = useRef(0);
  const revisionAtRead = useRef(0);
  const embeds = draft.embeds ?? [];
  const selected = Math.min(idx, Math.max(0, embeds.length - 1));
  const embed = embeds[selected];
  const problem = issue(draft);
  const jsonEdited = tab === "JSON" && raw !== JSON.stringify(draft, null, 2);
  useEffect(() => {
    if (problem) {
      setSaved("Taslak tamamlanmadı");
      return;
    }
    try {
      localStorage.setItem(storageKey, JSON.stringify(draft));
      setSaved("Bu cihazda kayıtlı");
    } catch {
      setSaved("Cihaza kaydedilemedi");
    }
  }, [draft, problem]);
  function change(d: Draft) {
    revision.current++;
    setDraft(d);
    setFeedback("");
  }
  function patch(part: Partial<Draft>) {
    change({ ...draft, ...part });
  }
  function editEmbed(part: Partial<Embed>) {
    patch({
      embeds: embeds.map((e, i) => (i === selected ? { ...e, ...part } : e)),
    });
  }
  function editField(index: number, part: Partial<Field>) {
    editEmbed({
      fields: embed.fields?.map((f, i) =>
        i === index ? { ...f, ...part } : f,
      ),
    });
  }
  function apply(source: string) {
    try {
      const parsed = parseDraft(source);
      change(parsed);
      setIdx(0);
      setRaw(JSON.stringify(parsed, null, 2));
      setFeedback("JSON taslağa uygulandı.");
      return true;
    } catch (e) {
      setFeedback((e as Error).message);
      return false;
    }
  }
  function switchTab(next: string) {
    if (next === tab) return;
    if (jsonEdited && !apply(raw)) return;
    if (next === "JSON") setRaw(JSON.stringify(draft, null, 2));
    setTab(next);
  }
  async function download() {
    if (problem || jsonEdited) return;
    if (await saveBlob("webhook-taslagi.json", new Blob([JSON.stringify(draft, null, 2)], { type: "application/json" }))) setFeedback("JSON dosyası kaydedildi.");
  }
  async function importFile(file: File | undefined) {
    if (!file) return;
    const snapshot = revision.current;
    const run = ++revisionAtRead.current;
    try {
      if (file.size > 256 * 1024)
        throw new Error("JSON dosyası 256 KB sınırını aşıyor.");
      const source = await file.text();
      if (run !== revisionAtRead.current || snapshot !== revision.current)
        return;
      if (apply(source)) setTab("Mesaj");
    } catch (e) {
      setFeedback((e as Error).message);
    }
  }
  return (
    <>
      <div className="managerTabs webhookMode" aria-label="Webhook mesaj biçimi"><button disabled={modeBusy} aria-pressed={mode==="classic"} onClick={()=>setMode("classic")}>Klasik Embed</button><button disabled={modeBusy} aria-pressed={mode==="v2"} onClick={()=>setMode("v2")}>Components V2</button></div>
      {mode==="v2"&&<div className="intro"><h1>Webhook Studio</h1><p>Components V2 mesajını bloklarla tasarla.</p></div>}
      <div hidden={mode!=="classic"}>
      <div className="hookHeading">
        <div className="intro">
          <h1>Webhook Studio</h1>
          <p>Mesajını düzenle, önizle ve JSON olarak dışa aktar.</p>
        </div>
        <div className="hookActions">
          <button
            className="textButton"
            onClick={() => upload.current?.click()}
          >
            <FileInput size={16} />
            JSON içe aktar
          </button>
          <button
            className="textButton"
            onClick={download}
            disabled={!!problem || jsonEdited}
          >
            <Download size={16} />
            JSON indir
          </button>
          <DeliveryDialog
            draft={draft}
            disabled={!!problem || jsonEdited}
            onReceipt={onReceipt}
            preview={(d) => <Preview draft={d} />}
          />
          <input
            hidden
            ref={upload}
            aria-label="Webhook JSON dosyası"
            type="file"
            accept=".json,application/json"
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              void importFile(f);
            }}
          />
        </div>
      </div>
      <div className="hookGrid">
        <section className="hookForm">
          <div className="hookTabs" aria-label="Düzenleyici görünümü">
            {["Mesaj", "Embedler", "JSON"].map((t, i) => {
              const Icon = [MessageSquare, Layers3, Braces][i];
              return (
                <button
                  key={t}
                  aria-pressed={tab === t}
                  onClick={() => switchTab(t)}
                >
                  <Icon size={15} />
                  {t}
                </button>
              );
            })}
          </div>
          {tab === "Mesaj" ? (
            <>
              <Input
                label="Gönderen adı"
                value={draft.username}
                placeholder="DiscordAsistan"
                onChange={(s) => patch({ username: s || undefined })}
              />
              <Input
                label="Mesaj"
                area
                value={draft.content}
                placeholder="Bir duyuru yaz…"
                onChange={(s) => patch({ content: s || undefined })}
              />
              <small>{Array.from(draft.content ?? "").length} / 2000</small>
              {!draft.content && !embeds.length && !draft.username && (
                <button className="textButton" onClick={() => change(example)}>
                  Örnek duyuruyu aç
                </button>
              )}
            </>
          ) : tab === "Embedler" ? (
            <>
              <div className="embedPicker">
                {embeds.map((_, i) => (
                  <button
                    key={i}
                    aria-pressed={selected === i}
                    onClick={() => setIdx(i)}
                  >
                    Embed {i + 1}
                  </button>
                ))}
                <button
                  disabled={embeds.length >= 10}
                  onClick={() => {
                    setIdx(embeds.length);
                    patch({ embeds: [...embeds, { color: 0xff946a }] });
                  }}
                >
                  <Plus size={14} />
                  Embed ekle
                </button>
              </div>
              {embed ? (
                <>
                  <Input
                    label="Başlık"
                    value={embed.title}
                    onChange={(s) => editEmbed({ title: s || undefined })}
                  />
                  <Input
                    label="Açıklama"
                    area
                    value={embed.description}
                    onChange={(s) => editEmbed({ description: s || undefined })}
                  />
                  <label className="hookColor">
                    Vurgu rengi{" "}
                    <input
                      type="color"
                      value={hex(embed.color ?? 0xff946a)}
                      onChange={(e) =>
                        editEmbed({
                          color: parseInt(e.target.value.slice(1), 16),
                        })
                      }
                    />
                  </label>
                  {(embed.fields ?? []).map((field, i) => (
                    <fieldset className="hookField" key={i}>
                      <legend>Alan {i + 1}</legend>
                      <Input
                        label="Alan adı"
                        value={field.name}
                        onChange={(s) => editField(i, { name: s })}
                      />
                      <Input
                        label="Değer"
                        value={field.value}
                        onChange={(s) => editField(i, { value: s })}
                      />
                      <div className="fieldTools">
                        <label>
                          <input
                            type="checkbox"
                            checked={field.inline ?? false}
                            onChange={(e) =>
                              editField(i, { inline: e.target.checked })
                            }
                          />{" "}
                          Yan yana
                        </label>
                        <button
                          aria-label={"Alan " + (i + 1) + " kaldır"}
                          onClick={() =>
                            editEmbed({
                              fields: embed.fields?.filter((_, j) => j !== i),
                            })
                          }
                        >
                          <Trash2 size={16} />
                        </button>
                      </div>
                    </fieldset>
                  ))}
                  <div className="fieldTools">
                    <button
                      className="textButton"
                      disabled={(embed.fields?.length ?? 0) >= 25}
                      onClick={() =>
                        editEmbed({
                          fields: [
                            ...(embed.fields ?? []),
                            { name: "", value: "" },
                          ],
                        })
                      }
                    >
                      <Plus size={16} />
                      Alan ekle
                    </button>
                    <button
                      className="textButton"
                      onClick={() =>
                        patch({
                          embeds: embeds.filter((_, i) => i !== selected),
                        })
                      }
                    >
                      <Trash2 size={15} />
                      Embedi kaldır
                    </button>
                  </div>
                </>
              ) : (
                <p className="hookHint">
                  Duyuruna başlık, renk ve bilgi alanları ekle.
                </p>
              )}
            </>
          ) : (
            <>
              <label className="hookInput">
                <span>Webhook JSON</span>
                <textarea
                  className="jsonSource"
                  value={raw}
                  spellCheck={false}
                  onChange={(e) => {
                    revision.current++;
                    setRaw(e.target.value);
                    setFeedback("");
                  }}
                />
              </label>
              <div className="fieldTools">
                <button className="textButton" onClick={() => apply(raw)}>
                  <Check size={16} />
                  JSON’u uygula
                </button>
                {jsonEdited && (
                  <button
                    className="textButton"
                    onClick={() => {
                      setRaw(JSON.stringify(draft, null, 2));
                      setFeedback("");
                    }}
                  >
                    Değişikliği geri al
                  </button>
                )}
              </div>
            </>
          )}
          <div className="hookStatus" role="status">
            {feedback ||
              (jsonEdited && "JSON değişikliklerini uygula.") ||
              problem ||
              saved}
          </div>
        </section>
        <Preview draft={draft} />
      </div>
      </div>
      <WebhookAdvanced draft={draft} mode={mode} onModeChange={setMode} onBusyChange={setModeBusy}/>
      <div hidden={mode!=="classic"}><WebhookSchedule draft={draft} disabled={!!problem||jsonEdited}/></div>
    </>
  );
}
import "./webhook.css";
