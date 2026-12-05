import { UserText } from "./UserText";
import { useRef, useState, useEffect } from "react";
import { id, type DiscordClient, type Role, type Member } from "./discord";
import type { Operation } from "./OperationDialog";
import { MemberDirectory } from "./MemberDirectory";
export function MemberRoles({
  client,
  guild,
  roles,
  busy,
  onBusy,
  onOperation,
}: {
  client: DiscordClient;
  guild: string;
  roles: Role[];
  busy: boolean;
  onBusy: (b: boolean) => void;
  onOperation: (o: Operation) => void;
}) {
  const [user, setUser] = useState("");
  const [member, setMember] = useState<Member | null>(null);
  const [error, setError] = useState("");
  const [role, setRole] = useState("");
  const generation = useRef(0);
  const selected = useRef<HTMLHeadingElement | null>(null);
  async function load() {
    if (busy) return;
    const n = ++generation.current;
    onBusy(true);
    setError("");
    setMember(null);
    try {
      const m = await client.get<Member>(
        "/guilds/" + id(guild) + "/members/" + id(user),
      );
      if (m?.user?.id !== id(user) || !Array.isArray(m.roles))
        throw Error("Üye bilgisi okunamadı.");
      if (n === generation.current) setMember(m);
    } catch (e) {
      if (n === generation.current) setError((e as Error).message);
    } finally {
      if (n === generation.current) onBusy(false);
    }
  }
  useEffect(() => {
    if (busy || member?.user.id === user) return;
    try {
      id(user);
    } catch {
      return;
    }
    const timer = setTimeout(() => void load(), 500);
    return () => clearTimeout(timer);
  }, [user, guild, client, busy, member?.user.id]);
  function operation(add: boolean) {
    if (!member || !role) return;
    const snapshot = member;
    const roleName = roles.find((r) => r.id === role)?.name ?? role;
    onOperation({
      title: add ? "Üyeye rol ver" : "Üyeden rol kaldır",
      detail:
        (snapshot.nick || snapshot.user.username) +
        " / " +
        roleName +
        " / Sunucu " +
        guild,
      run: async (signal) => {
        // Refresh exact membership before applying the confirmed change.
        const current = await client.get<Member>(
          "/guilds/" + id(guild) + "/members/" + id(snapshot.user.id),
        );
        if (
          current.user?.id !== snapshot.user.id ||
          !Array.isArray(current.roles)
        )
          throw Error("Üye durumu doğrulanamadı.");
        if (current.roles.includes(role) === add)
          return "Üye zaten onaylanan rol durumunda.";
        await client.memberRole(guild, snapshot.user.id, role, add, signal);
        return "Rol durumu Discord tarafından onaylandı.";
      },
      after: () => {
        setMember(null);
        setUser(snapshot.user.id);
      },
    });
  }
  return (
    <section className="memberRoles">
      <h3 ref={selected}>Üye rol yönetimi</h3>
      <div className="fieldTools">
        <label className="hookInput">
          Üye kimliği
          <input
            aria-label="Rol için üye kimliği"
            value={user}
            disabled={busy}
            onChange={(e) => {
              generation.current++;
              setUser(e.target.value);
              setMember(null);
            }}
          />
        </label>
        <button className="primary" disabled={busy || !user} onClick={load}>
          Üyeyi bul
        </button>
      </div>
      {member && (
        <>
          <p className="resourceHint">
            <UserText>{member.nick || member.user.username}</UserText> / {member.user.id}
          </p>
          <label className="hookInput">
            Rol
            <select
              aria-label="Üyenin rolü"
              value={role}
              disabled={busy}
              onChange={(e) => setRole(e.target.value)}
            >
              <option value="">Rol seç</option>
              {roles
                .filter((r) => r.id !== guild)
                .map((r) => (
                  <option key={r.id} value={r.id}>
                    <UserText>{r.name}</UserText>
                    {member.roles.includes(r.id) ? " (üyede var)" : ""}
                  </option>
                ))}
            </select>
          </label>
          <div className="fieldTools">
            <button
              className="textButton"
              disabled={busy || !role || member.roles.includes(role)}
              onClick={() => operation(true)}
            >
              Rol vermeyi incele
            </button>
            <button
              className="textButton"
              disabled={busy || !role || !member.roles.includes(role)}
              onClick={() => operation(false)}
            >
              Rol kaldırmayı incele
            </button>
          </div>
        </>
      )}
      <MemberDirectory
        key={guild}
        client={client}
        guild={guild}
        busy={busy}
        onBusy={onBusy}
        onPick={(m) => {
          generation.current++;
          setUser(m.user.id);
          setMember(m);
          setError("");
          setRole("");
          requestAnimationFrame(() =>
            selected.current?.scrollIntoView({ block: "start" }),
          );
        }}
      />
      <p className="workspaceStatus" role="status">
        {error}
      </p>
    </section>
  );
}
