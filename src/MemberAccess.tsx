import { UserText } from "./UserText";
import { useState } from "react";
import {
  id,
  downloadJson,
  type DiscordClient,
  type Member,
  type Role,
} from "./discord";
import type { AuditChannel } from "./security";
import { memberAccessReport } from "./permissions";
export function MemberAccess({
  client,
  guild,
  busy,
  onBusy,
}: {
  client: DiscordClient;
  guild: string;
  busy: boolean;
  onBusy: (b: boolean) => void;
}) {
  const [user, setUser] = useState(""),
    [report, setReport] = useState<ReturnType<
      typeof memberAccessReport
    > | null>(null),
    [error, setError] = useState(""),
    [query, setQuery] = useState("");
  async function inspect() {
    if (busy) return;
    onBusy(true);
    setError("");
    setReport(null);
    try {
      const m = await client.get<Member>(
        "/guilds/" + id(guild) + "/members/" + id(user),
      );
      if (m.user?.id !== user) throw Error("Üye kimliği eşleşmiyor.");
      const info = await client.get<{ id: string; owner_id: string }>(
        "/guilds/" + guild,
      );
      if (info.id !== guild) throw Error("Sunucu bilgisi eşleşmiyor.");
      const roles = await client.get<Role[]>("/guilds/" + guild + "/roles"),
        channels = await client.get<AuditChannel[]>(
          "/guilds/" + guild + "/channels",
        );
      if (!Array.isArray(roles) || !Array.isArray(channels))
        throw Error("Sunucu izin kapsamı eksik.");
      setReport(memberAccessReport(guild, info.owner_id, m, roles, channels));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      onBusy(false);
    }
  }
  return (
    <details className="memberAccess">
      <summary>Üyenin birleşik kanal izinlerini incele</summary>
      <div className="fieldTools">
        <label className="hookInput">
          Üye kimliği
          <input
            value={user}
            disabled={busy}
            onChange={(e) => {
              setUser(e.target.value);
              setReport(null);
            }}
          />
        </label>
        <button className="primary" disabled={busy || !user} onClick={inspect}>
          İzin raporunu hazırla
        </button>
      </div>
      {report && (
        <>
          <p className="resourceHint">{report.coverage}</p>
          <button
            className="textButton"
            onClick={() =>
              downloadJson(
                "uye-izinleri_" + guild + "_" + report.member + ".json",
                report,
              )
            }
          >
            Üye izin raporunu indir
          </button>
          <label className="search">
            <input
              aria-label="İzin raporunda kanal ara"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Kanal adı…"
            />
          </label>
          {report.channels
            .filter((c) =>
              c.name
                .toLocaleLowerCase("tr")
                .includes(query.toLocaleLowerCase("tr")),
            )
            .map((c) => (
              <div className="resourceRow" key={c.id}>
                <div>
                  <strong><UserText>{c.name}</UserText></strong>
                  <small>
                    {c.id}
                    {c.owner
                      ? " · Sunucu sahibi"
                      : c.administrator
                        ? " · Yönetici"
                        : ""}
                  </small>
                </div>
                <span className="resourceHint">
                  {c.view ? "Görünür" : "Gizli"} ·{" "}
                  Yazma izni {c.send ? "var" : "yok"} ·{" "}
                  Bağlanma izni {c.connect ? "var" : "yok"} ·{" "}
                  Kanal yönetimi {c.manage ? "var" : "yok"}
                </span>
              </div>
            ))}
        </>
      )}
      <p role="status" className="workspaceStatus">
        {error}
      </p>
    </details>
  );
}
