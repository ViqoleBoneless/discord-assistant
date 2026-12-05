import { UserText } from "./UserText";
import { useEffect, useRef, useState } from "react";
import { Send, Square, Sparkles, Download } from "lucide-react";
import { generate, listModels, type Turn } from "./gemini";
import { taskControls, navigateTask } from "./task-control";
import { downloadJson } from "./discord";
import {
  makeAiPlan,
  parseAiPlan,
  runAiPlan,
  describeCall,
  aiPlanKey,
  type AiPlan,
  type AiSession,
} from "./ai-actions";
import {
  OperationDialog,
  type Operation,
  type OperationJob,
} from "./OperationDialog";
export function Assistant({
  session = null,
  onBusy = () => {},
  onJob = () => {},
}: {
  session?: AiSession | null;
  onBusy?: (b: boolean) => void;
  onJob?: (j: OperationJob) => void;
}) {
  const [key, setKey] = useState(""),
    [model, setModel] = useState("gemini-3.8-flash"),
    [turns, setTurns] = useState<Turn[]>([]),
    [text, setText] = useState(() => {
      const text = sessionStorage.getItem("discordasistan.ai.draft") || "";
      sessionStorage.removeItem("discordasistan.ai.draft");
      return text;
    }),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [tools, setTools] = useState(false),
    [guild, setGuild] = useState(""),
    [operation, setOperation] = useState<Operation | null>(null),
    [plan, setPlan] = useState<AiPlan | null>(() => {
      try {
        return parseAiPlan(localStorage.getItem(aiPlanKey));
      } catch {
        return null;
      }
    });
  const pending = useRef<AbortController | null>(null);
  const [models, setModels] = useState<{ id: string; name: string }[]>([]);
  useEffect(() => {
    setModels([]);
    if (key.trim().length < 20) return;
    const control = new AbortController();
    const timer = setTimeout(() => {
      void listModels(key, control.signal)
        .then((rows) => {
          setModels(rows);
          if (rows.length)
            setModel((current) =>
              rows.some((r) => r.id === current)
                ? current
                : rows.find(
                    (r) =>
                      /flash/.test(r.id) &&
                      !/preview|experimental|exp-/.test(r.id),
                  )?.id || rows[0].id,
            );
        })
        .catch((e) => {
          if (!control.signal.aborted) setError(String(e));
        });
    }, 700);
    return () => {
      clearTimeout(timer);
      control.abort();
    };
  }, [key]);
  useEffect(() => {
    const read = () => {
      const draft = sessionStorage.getItem("discordasistan.ai.draft");
      if (draft) {
        setText(draft);
        sessionStorage.removeItem("discordasistan.ai.draft");
      }
    };
    window.addEventListener("studio-ai-draft", read);
    window.addEventListener("focus", read);
    return () => {
      window.removeEventListener("studio-ai-draft", read);
      window.removeEventListener("focus", read);
    };
  }, []);
  useEffect(() => () => pending.current?.abort(), []);
  useEffect(() => {
    pending.current?.abort();
    setTurns([]);
    setGuild("");
    setTools(false);
  }, [session?.api]);
  function save(p: AiPlan) {
    localStorage.setItem(aiPlanKey, JSON.stringify(p));
    setPlan(structuredClone(p));
  }
  async function send(e?: React.FormEvent, explain = false) {
    e?.preventDefault();
    if (pending.current || busy || (!explain && !text.trim())) return;
    const selected = session?.guilds.find((g) => g.id === guild);
    if (tools && !explain && (!session || !selected)) {
      setError("Discord hesabını bağla ve görev sunucusunu seç.");
      return;
    }
    if (tools && !explain && plan) {
      setError("Yeni görev için önce mevcut AI işlem kaydını kapat.");
      return;
    }
    const c = new AbortController();
    pending.current = c;
    setBusy(true);
    onBusy(true);
    setError("");
    const next: Turn[] =
      explain && plan
        ? [
            ...turns,
            {
              role: "user",
              parts: plan.steps.map((s) => ({
                functionResponse: {
                  name: s.call.name,
                  ...(s.call.id ? { id: s.call.id } : {}),
                  response: {
                    state: s.state,
                    result: s.result ?? { notice: "Bu adım çalıştırılmadı." },
                  },
                },
              })),
            },
          ]
        : [...turns, { role: "user", parts: [{ text: text.trim() }] }];
    const timer = setTimeout(() => c.abort(), 90000),
      release = taskControls.begin({
        key: crypto.randomUUID(),
        title: "Gemini yanıtı",
        detail: "AI Asistan",
        route: { page: "AI Asistan" },
        stop: () => c.abort(),
      });
    try {
      const reply = await generate(
        key,
        model,
        next,
        c.signal,
        undefined,
        tools && !explain && selected
          ? { id: selected.id, name: selected.name }
          : undefined,
      );
      if (c.signal.aborted) return;
      if (reply.calls.length) {
        if (!session || !selected) throw Error("AI görev kapsamı yok.");
        save(makeAiPlan(session.actor, selected, reply.calls));
      }
      setTurns([...next, { role: "model", parts: reply.parts }]);
      setText("");
    } catch (e) {
      setError(
        c.signal.aborted
          ? "İstek durduruldu."
          : e instanceof TypeError
            ? "Gemini bağlantısı kurulamadı."
            : (e as Error).message,
      );
    } finally {
      release();
      clearTimeout(timer);
      pending.current = null;
      setBusy(false);
      onBusy(false);
    }
  }
  async function review() {
    if (!plan || !session || busy) return;
    const snapshot = structuredClone(plan),
      connection = session;
    try {
      setBusy(true);
      onBusy(true);
      for (const s of snapshot.steps) {
        if (s.state === "pending" && s.call.name === "server_operation")
          s.prepared = await connection.api.manager("manager_prepare", {
            actor: snapshot.actor,
            guild: snapshot.guild.id,
            command: s.call.args.command,
            values: JSON.parse(String(s.call.args.parameters_json)),
          });
      }
      save(snapshot);
    } catch (e) {
      setError(String(e));
      return;
    } finally {
      setBusy(false);
      onBusy(false);
    }
    setOperation({
      title: "AI görev planını uygula",
      stoppable: true,
      detail:
        "Hesap " +
        snapshot.actor +
        " · Sunucu " +
        snapshot.guild.name +
        " / " +
        snapshot.guild.id +
        "\n" +
        snapshot.steps
          .map(
            (s, i) =>
              i +
              1 +
              ". " +
              describeCall(s.call) +
              " [" +
              s.state +
              "]" +
              (s.prepared
                ? "\n" + s.prepared.steps.map((t) => t.label).join("\n")
                : ""),
          )
          .join("\n"),
      run: async (signal) => {
        if (connection.isBusy())
          throw Error("Discord bölümündeki etkin işi önce bitir veya durdur.");
        if (!navigator.locks)
          throw Error("AI görevleri için Web Locks desteği gerekli.");
        return navigator.locks.request(
          "discordasistan-ai-plan",
          { ifAvailable: true },
          async (lock) => {
            if (!lock) throw Error("Başka bir pencerede AI görevi var.");
            const current = parseAiPlan(localStorage.getItem(aiPlanKey));
            if (JSON.stringify(current) !== JSON.stringify(snapshot))
              throw Error("AI planı değişti; yeniden incele.");
            const result = await runAiPlan(
              connection.api,
              snapshot,
              connection.actor,
              signal,
              save,
            );
            return (
              result.steps.filter((s) => s.state === "done").length +
              "/" +
              result.steps.length +
              " adım doğrulandı." +
              (signal.aborted ? " Durduruldu." : "")
            );
          },
        );
      },
    });
  }
  return (
    <>
      <div className="intro">
        <h1>AI Asistan</h1>
        <p>Metinlerini hazırla veya onaylayacağın Discord görevleri planla.</p>
      </div>
      <div className="assistantConfig">
        <label className="hookInput">
          Gemini API anahtarı
          <input
            type="password"
            autoComplete="off"
            value={key}
            disabled={busy}
            onChange={(e) => {
              setKey(e.target.value);
              setTurns([]);
            }}
          />
        </label>
        <label className="hookInput">
          Model
          <input
            list="gemini-available-models"
            value={model}
            disabled={busy}
            onChange={(e) => {
              setModel(e.target.value);
              setTurns([]);
            }}
          />
        </label>
      </div>
      <datalist id="gemini-available-models">
        {models.map((m) => (
          <option value={m.id} key={m.id}>
            <UserText>{m.name}</UserText>
          </option>
        ))}
      </datalist>
      <p className="resourceHint">
        Anahtar bu pencere açıkken bellekte tutulur. Gönderdiğin metinler Gemini
        tarafından işlenir.
      </p>
      <section className="aiTools">
        <label className="checkLabel">
          <input
            type="checkbox"
            checked={tools}
            disabled={busy}
            onChange={(e) => {
              setTools(e.target.checked);
              setTurns([]);
            }}
          />
          Onaylı Discord görevlerini etkinleştir
        </label>
        {tools && (
          <>
            <label className="hookInput">
              Görev sunucusu
              <select
                value={guild}
                disabled={busy}
                onChange={(e) => {
                  setGuild(e.target.value);
                  setTurns([]);
                }}
              >
                <option value="">Sunucu seç</option>
                {session?.guilds.map((g) => (
                  <option key={g.id} value={g.id}>
                    <UserText>{g.name}</UserText> / {g.id}
                  </option>
                ))}
              </select>
            </label>
            <p className="resourceHint">
              Seçtiğin sunucunun adı ve kimliği mesajınla Gemini’ye gönderilir.
              Envanter okuma, kanala mesaj, tek üye rolü, sunucudan ayrılma ve
              bölüm bağlantıları desteklenir. Kanal/üye/rol kimliği eksikse AI
              sormalıdır. Üretilen plan incelenip ONAYLA yazılana kadar
              çalışmaz. Hesap anahtarı modele verilmez.
            </p>
            {!session && (
              <button
                className="textButton"
                onClick={() => navigateTask({ page: "Discord" })}
              >
                Discord hesabını bağla
              </button>
            )}
          </>
        )}
      </section>
      <div className="assistantThread">
        {turns.length ? (
          turns.map((t, i) => (
            <article className={"message " + t.role} key={i}>
              <strong>{t.role === "user" ? "Sen" : "Asistan"}</strong>
              <p>
                {t.parts
                  .map(
                    (p) =>
                      p.text ??
                      (p.functionCall
                        ? "Araç önerisi: " + describeCall(p.functionCall)
                        : p.functionResponse
                          ? "Araç sonucu açıklama isteği"
                          : ""),
                  )
                  .join("\n")}
              </p>
            </article>
          ))
        ) : (
          <div className="empty">
            <Sparkles />
            <div>
              <strong>Birlikte başlayalım</strong>
              <p>
                Bir duyuru yazdır veya görev modunda seçili sunucu için işlem
                planla.
              </p>
            </div>
          </div>
        )}
      </div>
      {plan && (
        <section className="aiPlan">
          <h2>AI görev kaydı · <UserText>{plan.guild.name}</UserText></h2>
          <p className="resourceHint">
            Hesap {plan.actor} · En fazla 6 adım. Başarılı adımlar tekrar
            yürütülmez; başarısız/belirsiz sonuçlar otomatik denenmez.
          </p>
          {plan.steps.map((s, i) => (
            <div className="aiStep" key={i}>
              <strong>
                {i + 1}. {describeCall(s.call)}
              </strong>
              <small>
                {
                  {
                    pending: "Bekliyor",
                    running: "Sürüyor",
                    done: "Doğrulandı",
                    failed: "Reddedildi / hata",
                    unknown: "Sonuç belirsiz",
                  }[s.state]
                }
              </small>
              {s.result && (
                <details>
                  <summary>Sonucu incele</summary>
                  <pre>{JSON.stringify(s.result, null, 2)}</pre>
                </details>
              )}
              {s.state === "done" && s.call.name === "open_module" && (
                <button
                  className="textButton"
                  onClick={() =>
                    navigateTask(
                      s.call.args.module === "Vencord Studio"
                        ? { page: "Vencord Studio" }
                        : {
                            page: "Discord",
                            view: s.call.args.module as
                              "Şablonlar" | "Yedekler" | "Konuşmalar",
                          },
                    )
                  }
                >
                  Bölümü aç
                </button>
              )}
            </div>
          ))}
          <div className="fieldTools">
            <button
              className="primary"
              disabled={
                busy ||
                !session ||
                session.actor !== plan.actor ||
                !plan.steps.some((s) => s.state === "pending") ||
                plan.steps.some((s) => ["unknown", "failed"].includes(s.state))
              }
              onClick={review}
            >
              Görevi incele
            </button>
            <button
              className="textButton"
              disabled={busy}
              onClick={() => downloadJson("ai-gorev-sonuclari.json", plan)}
            >
              Sonuçları indir
            </button>
            <button
              className="textButton"
              disabled={busy}
              onClick={() =>
                setOperation({
                  title: "AI işlem kaydını kapat",
                  detail:
                    "Yalnız yerel takip kaydı silinir. Discord’da tamamlanan işlemler geri alınmaz. Aynı isteği yeniden üretmek çift işlem oluşturabilir.",
                  run: async () => {
                    if (!navigator.locks) throw Error("İşlem kilidi yok.");
                    return navigator.locks.request(
                      "discordasistan-ai-plan",
                      { ifAvailable: true },
                      (lock) => {
                        if (!lock) throw Error("AI görevi çalışıyor.");
                        localStorage.removeItem(aiPlanKey);
                        setPlan(null);
                        setTurns([]);
                        return "Yerel AI kaydı kapatıldı.";
                      },
                    );
                  },
                })
              }
            >
              Kaydı kapat
            </button>
            {turns.at(-1)?.parts.some((p) => p.functionCall) &&
              plan.steps.some((s) => s.state === "done") && (
                <button
                  className="textButton"
                  disabled={busy || !key}
                  onClick={() => send(undefined, true)}
                >
                  Sonuçları Gemini’ye gönder ve açıkla
                </button>
              )}
          </div>
          <p className="resourceHint">
            Sonuçları açıklama seçeneği; adım sonuçlarını, mesaj metnini ve
            ilgili kimlikleri Gemini’ye gönderir. Yeni Discord işlemi başlatmaz.
          </p>
        </section>
      )}
      <form className="assistantComposer" onSubmit={(e) => send(e)}>
        <label className="hookInput">
          Mesajın
          <textarea
            aria-label="Asistana mesaj"
            rows={3}
            value={text}
            disabled={busy}
            maxLength={20000}
            onChange={(e) => setText(e.target.value)}
          />
        </label>
        <div className="fieldTools">
          <button
            type="button"
            className="textButton"
            disabled={busy || !turns.length}
            onClick={() => downloadJson("asistan-sohbet.json", turns)}
          >
            <Download size={16} />
            Sohbeti indir
          </button>
          {busy ? (
            <button
              type="button"
              className="textButton"
              onClick={() => pending.current?.abort()}
            >
              <Square size={16} />
              Durdur
            </button>
          ) : (
            <button
              className="primary"
              disabled={!key.trim() || !model.trim() || !text.trim()}
            >
              <Send size={16} />
              Gönder
            </button>
          )}
        </div>
      </form>
      <p role="status" className="workspaceStatus">
        {busy ? "İşlem sürüyor…" : error}
      </p>
      <OperationDialog
        operation={operation}
        route={{ page: "AI Asistan" }}
        onClose={() => setOperation(null)}
        onJob={onJob}
        onBusy={(b) => {
          setBusy(b);
          onBusy(b);
        }}
      />
    </>
  );
}
