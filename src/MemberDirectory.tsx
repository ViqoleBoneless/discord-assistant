import { UserText } from "./UserText";
import { useEffect, useRef, useState } from "react";
import { memberPage } from "./people";
import { downloadJson, type Member, type DiscordClient } from "./discord";
import { Avatar } from "./Pickers";
import { downloadTable } from "./table-export";
import { taskControls } from "./task-control";
export function MemberDirectory({
  client,
  guild,
  busy,
  onBusy,
  onPick,
}: {
  client: DiscordClient;
  guild: string;
  busy: boolean;
  onBusy: (b: boolean) => void;
  onPick: (m: Member) => void;
}) {
  const [rows, setRows] = useState<Member[]>([]),
    [query, setQuery] = useState(""),
    [after, setAfter] = useState(""),
    [done, setDone] = useState(false),
    [error, setError] = useState(""),
    [limit, setLimit] = useState(100);
  const active = useRef(false),
    generation = useRef(0);
  const stop = useRef<AbortController | null>(null);
  const [kind, setKind] = useState("all"),
    [format, setFormat] = useState("json");
  useEffect(
    () => () => {
      generation.current++;
      stop.current?.abort();
    },
    [],
  );
  async function load(reset = false) {
    if (busy || active.current) return;
    active.current = true;
    const n = generation.current;
    onBusy(true);
    setError("");
    try {
      const page = await memberPage(client, guild, reset ? "" : after);
      if (n !== generation.current) return;
      const next = reset
        ? page.rows
        : [
            ...rows,
            ...page.rows.filter(
              (m) => !rows.some((r) => r.user.id === m.user.id),
            ),
          ];
      if (next.length > 50000)
        throw Error(
          "Üye görünümü 50.000 kayıt sınırına ulaştı. Mevcut listeyi dışa aktar.",
        );
      setRows(next);
      setAfter(page.next);
      setDone(page.complete);
      if (reset) setLimit(100);
    } catch (e) {
      if (n === generation.current) setError((e as Error).message);
    } finally {
      active.current = false;
      onBusy(false);
    }
  }
  useEffect(() => {
    void load(true);
  }, [client, guild]);
  async function all() {
    if (busy || active.current) return;
    const control = new AbortController();
    stop.current = control;
    active.current = true;
    onBusy(true);
    const release = taskControls.begin({
      key: crypto.randomUUID(),
      title: "Tam üye dizini",
      detail: guild,
      route: { page: "Discord", view: "Sunucu Yönetimi" },
      stop: () => control.abort(),
    });
    try {
      let next = "";
      const found = new Map<string, Member>();
      for (let page = 0; page < 100; page++) {
        control.signal.throwIfAborted();
        const p = await memberPage(client, guild, next);
        p.rows.forEach((m) => found.set(m.user.id, m));
        setRows([...found.values()]);
        setAfter(p.next);
        setDone(p.complete);
        if (p.complete) return;
        next = p.next;
      }
      throw Error("100.000 üye sınırına ulaşıldı; liste kısmi.");
    } catch (e) {
      setError(
        control.signal.aborted
          ? "Durduruldu. Okunan üyeler korunuyor."
          : String(e),
      );
    } finally {
      release();
      stop.current = null;
      active.current = false;
      onBusy(false);
    }
  }
  const hits = rows
    .filter(
      (m) =>
        kind === "all" ||
        (kind === "bots" && m.user.bot) ||
        (kind === "humans" && !m.user.bot) ||
        (kind === "no-role" && !m.roles.length),
    )
    .filter((m) =>
      (
        (m.nick || "") +
        " " +
        m.user.username +
        " " +
        (m.user.global_name || "") +
        " " +
        m.user.id
      )
        .toLocaleLowerCase("tr")
        .includes(query.toLocaleLowerCase("tr")),
    );
  return (
    <section className="memberDirectory">
      <div className="sectionTitle">
        <h3>Üye keşfi</h3>
        <button
          className="textButton"
          disabled={busy}
          onClick={() => load(true)}
        >
          Üye listesini oku / yenile
        </button>
      </div>
      <p className="resourceHint">
        API yetkilerine göre 1.000 üyelik sayfalar yüklenir. Bazı hesaplarda
        Guild Members erişimi gerekir; kimlikle üye bulma her zaman ayrı
        kullanılabilir.
      </p>
      <label className="search">
        <input
          aria-label="Üye listesinde ara"
          disabled={busy}
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setLimit(100);
          }}
          placeholder="Ad, takma ad veya kimlik…"
        />
      </label>
      <div className="fieldTools">
        <label className="hookInput">
          Üyeler
          <select value={kind} onChange={(e) => setKind(e.target.value)}>
            <option value="all">Tümü</option>
            <option value="humans">İnsanlar</option>
            <option value="bots">Botlar</option>
            <option value="no-role">Rolsüzler</option>
          </select>
        </label>
        <button
          className="textButton"
          disabled={busy || done}
          onClick={() => void all()}
        >
          Tüm erişilebilir üyeleri yükle
        </button>
        {stop.current && (
          <button className="textButton" onClick={() => stop.current?.abort()}>
            Durdur
          </button>
        )}
        <label className="hookInput">
          Dışa aktarma
          <select value={format} onChange={(e) => setFormat(e.target.value)}>
            {["json", "csv", "md", "txt"].map((f) => (
              <option key={f} value={f}>
                {f.toUpperCase()}
              </option>
            ))}
          </select>
        </label>
        <span>
          {rows.length} yüklendi · {hits.length} eşleşme
          {done ? " · Sayfalama bitti" : ""}
        </span>
        <button
          className="textButton"
          disabled={busy || done || !after}
          onClick={() => load()}
        >
          Sonraki 1.000 üye
        </button>
        <button
          className="textButton"
          disabled={!hits.length}
          onClick={() =>
            format === "json"
              ? downloadJson("uyeler_" + guild + ".json", hits)
              : downloadTable(
                  "uyeler_" + guild,
                  ["ID", "Kullanıcı", "Görünen ad", "Bot", "Roller"],
                  hits.map((m) => [
                    m.user.id,
                    m.user.username,
                    m.nick || m.user.global_name || "",
                    !!m.user.bot,
                    m.roles.join(" "),
                  ]),
                  format as "csv" | "md" | "txt",
                )
          }
        >
          Filtreli listeyi indir
        </button>
      </div>
      {hits.slice(0, limit).map((m) => (
        <div className="resourceRow" key={m.user.id}>
          <Avatar kind="user" item={m.user} />
          <div>
            <strong><UserText>{m.nick || m.user.global_name || m.user.username}</UserText></strong>
            <small>
              {m.user.id} · {m.roles.length} rol
            </small>
          </div>
          <button
            className="textButton"
            disabled={busy}
            onClick={() => onPick(m)}
          >
            Rol yönetiminde aç
          </button>
        </div>
      ))}
      {hits.length > limit && (
        <button className="textButton" onClick={() => setLimit((n) => n + 100)}>
          Daha fazla göster
        </button>
      )}
      <p className="workspaceStatus" role="status">
        {error}
      </p>
    </section>
  );
}
