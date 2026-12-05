import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { Shield, Download, RefreshCw, Sparkles, Square } from "lucide-react";
import {
  downloadJson,
  type DiscordClient,
  type Guild,
  type Member,
} from "./discord";
import { GuildPicker } from "./Pickers";
import { MemberAccess } from "./MemberAccess";
import { memberPage } from "./people";
import { navigateTask } from "./task-control";
type Report = {
  findings: {
    severity: string;
    title: string;
    detail: string;
    target: string;
  }[];
  coverage: string[];
  inventory: Record<string, number>;
};
export function SecurityStudio({
  client,
  guilds,
  busy,
  onBusy,
}: {
  client: DiscordClient;
  guilds: Guild[];
  busy: boolean;
  onBusy: (b: boolean) => void;
}) {
  const [guild, setGuild] = useState(guilds[0]?.id || ""),
    [deep, setDeep] = useState(false),
    [report, setReport] = useState<Report | null>(null),
    [status, setStatus] = useState(""),
    [filter, setFilter] = useState("Riskler");
  const stop = useRef<AbortController | null>(null),
    seq = useRef(0);
  async function load() {
    if (!guild) return;
    const n = ++seq.current;
    stop.current?.abort();
    const control = new AbortController();
    stop.current = control;
    onBusy(true);
    setStatus("Sunucu, roller ve kanal izinleri inceleniyor…");
    setReport(null);
    try {
      const info = await client.get<any>("/guilds/" + guild);
      const roles = await client.get<any[]>("/guilds/" + guild + "/roles"),
        channels = await client.get<any[]>("/guilds/" + guild + "/channels");
      const coverage: string[] = [];
      const optional = async (name: string, path: string) => {
        try {
          control.signal.throwIfAborted();
          const rows = await client.get<any[]>(path);
          if (!Array.isArray(rows)) throw Error("Liste yanıtı okunamadı.");
          return rows;
        } catch (e) {
          if (control.signal.aborted) throw e;
          coverage.push(name + ": " + String(e));
          return [];
        }
      };
      const webhooks = (
        await optional("Webhooklar", "/guilds/" + guild + "/webhooks")
      ).map((w) => ({ id: w.id, name: w.name, channel_id: w.channel_id }));
      const invites = (
        await optional("Davetler", "/guilds/" + guild + "/invites")
      ).map((i) => ({
        max_age: i.max_age,
        max_uses: i.max_uses,
        uses: i.uses,
      }));
      const automod = (
        await optional("AutoMod", "/guilds/" + guild + "/auto-moderation/rules")
      ).map((r) => ({ id: r.id, name: r.name, enabled: r.enabled }));
      let members: Member[] = [];
      const panels: { role: string; channel: string; bot: string }[] = [];
      if (deep) {
        let after = "";
        try {
          for (let page = 0; page < 20; page++) {
            control.signal.throwIfAborted();
            setStatus("Üye rol birleşimleri inceleniyor · " + members.length);
            const p = await memberPage(client, guild, after);
            members.push(...p.rows);
            if (p.complete) break;
            after = p.next;
            if (page === 19)
              coverage.push("Üye kapsamı 20.000 kayıtta sınırlandı.");
          }
        } catch (e) {
          if (control.signal.aborted) throw e;
          coverage.push("Üyeler: " + String(e));
        }
        for (const channel of channels
          .filter((c) => [0, 5].includes(c.type))
          .slice(0, 30)) {
          control.signal.throwIfAborted();
          try {
            const messages = await client.messages(channel.id);
            for (const m of messages.slice(0, 50)) {
              if (!m.author?.bot) continue;
              const visit = (x: unknown) => {
                if (!x || typeof x !== "object") return;
                if (Array.isArray(x)) {
                  x.forEach(visit);
                  return;
                }
                const o = x as Record<string, unknown>;
                if (typeof o.custom_id === "string") {
                  const match = /^btnrole:([1-9]\d{0,19})$/.exec(o.custom_id);
                  if (match)
                    panels.push({
                      role: match[1],
                      channel: channel.id,
                      bot: m.author.id,
                    });
                }
                if (Array.isArray(o.components)) visit(o.components);
              };
              visit(m.components);
            }
          } catch (e) {
            coverage.push("Rol panelleri: kanal " + channel.id + " okunamadı.");
          }
        }
        coverage.push(
          "Rol panelleri: ilk 30 metin/duyuru kanalında son 50 mesaj; yalnız btnrole:ROL_ID biçimi incelendi.",
        );
      }
      control.signal.throwIfAborted();
      const r = await invoke<Report>("security_analyze", {
        snapshot: {
          guild: info,
          roles,
          channels,
          members,
          webhooks,
          invites,
          automod,
          panels,
          coverage,
        },
      });
      if (n === seq.current) {
        setReport(r);
        setStatus("Denetim tamamlandı. Kapsam ve bulguları incele.");
      }
    } catch (e) {
      if (n === seq.current)
        setStatus(control.signal.aborted ? "Denetim durduruldu." : String(e));
    } finally {
      if (n === seq.current) {
        stop.current = null;
        onBusy(false);
      }
    }
  }
  useEffect(() => {
    void load();
    return () => {
      seq.current++;
      stop.current?.abort();
    };
  }, [client, guild, deep]);
  return (
    <section className="securityStudio">
      <div className="managerTop">
        <div>
          <span className="managerEyebrow">ERİŞİMİ ANLA</span>
          <h2>Güvenlik denetimi</h2>
          <p>
            İzinleri, rol hiyerarşisini ve erişim yollarını incele. Yönetici
            rolünün bulunması tek başına risk sayılmaz.
          </p>
        </div>
        <GuildPicker
          guilds={guilds}
          value={guild}
          onChange={setGuild}
          disabled={busy}
        />
      </div>
      <div className="fieldTools">
        <label className="checkLabel">
          <input
            type="checkbox"
            checked={deep}
            disabled={busy}
            onChange={(e) => setDeep(e.target.checked)}
          />
          Üye rol birleşimlerini ve rol panellerini de incele
        </label>
        <button
          className="textButton"
          disabled={busy}
          onClick={() => void load()}
        >
          <RefreshCw size={15} />
          Yenile
        </button>
        {stop.current && (
          <button className="textButton" onClick={() => stop.current?.abort()}>
            <Square size={14} />
            Durdur
          </button>
        )}
      </div>
      <p className="workspaceStatus" role="status">
        {status}
      </p>
      {report && (
        <>
          <div className="managerMetrics">
            {Object.entries(report.inventory).map(([key, n]) => (
              <span key={key}>
                <b>{n}</b>{" "}
                {{
                  roles: "rol",
                  channels: "kanal",
                  members: "üye",
                  webhooks: "webhook",
                  invites: "davet",
                  automod: "AutoMod",
                  panels: "panel",
                }[key] || key}
              </span>
            ))}
          </div>
          <div className="managerTabs">
            {["Riskler", "Olası yollar", "Envanter", "Kapsam"].map((t) => (
              <button
                key={t}
                aria-pressed={filter === t}
                onClick={() => setFilter(t)}
              >
                {t}
              </button>
            ))}
          </div>
          {filter === "Kapsam" ? (
            <div className="managerReceipt">
              <p>
                Bu rapor incelenen API verileriyle sınırlıdır; botların özel
                izin kodunu, tüm konu üyeliklerini ve çalışma zamanı
                kontrollerini kanıtlamaz.
              </p>
              <ul>
                {report.coverage.map((c, i) => (
                  <li key={i}>{c}</li>
                ))}
              </ul>
            </div>
          ) : (
            <div className="securityFindings">
              {report.findings
                .filter((f) =>
                  filter === "Olası yollar"
                    ? f.severity === "Olası"
                    : filter === "Envanter"
                      ? f.severity === "Bilgi"
                      : ["Yüksek", "Dikkat"].includes(f.severity),
                )
                .map((f, i) => (
                  <article key={i}>
                    <span
                      className={
                        "findingBadge " +
                        (f.severity === "Yüksek" ? "high" : "")
                      }
                    >
                      {f.severity}
                    </span>
                    <h3>{f.title}</h3>
                    <p>{f.detail}</p>
                    <small>Hedef: {f.target}</small>
                  </article>
                ))}
              {!report.findings.some((f) =>
                filter === "Olası yollar"
                  ? f.severity === "Olası"
                  : filter === "Envanter"
                    ? f.severity === "Bilgi"
                    : ["Yüksek", "Dikkat"].includes(f.severity),
              ) && (
                <div className="empty">
                  <Shield />
                  <p>
                    Bu filtrede bulgu yok. İncelenemeyen alanlar için Kapsam
                    sekmesine bakabilirsin.
                  </p>
                </div>
              )}
            </div>
          )}
          <div className="fieldTools">
            <button
              className="textButton"
              onClick={() =>
                downloadJson("guvenlik-raporu.json", { guild, ...report })
              }
            >
              <Download size={15} />
              Raporu indir
            </button>
            <button
              className="textButton"
              onClick={() => {
                sessionStorage.setItem(
                  "discordasistan.ai.draft",
                  "Bu savunma amaçlı güvenlik raporunu değerlendir. Kanıtlanmış veri ile olası yolları ayır, normal yönetici yetkisini tek başına açık sayma.\n" +
                    JSON.stringify({ guild, ...report }),
                );
                window.dispatchEvent(new Event("studio-ai-draft"));
                navigateTask({ page: "AI Asistan" });
              }}
            >
              <Sparkles size={15} />
              AI ile değerlendir
            </button>
          </div>
          <MemberAccess
            client={client}
            guild={guild}
            busy={busy}
            onBusy={onBusy}
          />
        </>
      )}
    </section>
  );
}
