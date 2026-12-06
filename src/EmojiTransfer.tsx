import { UserText } from "./UserText";
import { useState } from "react";
import { appFetch } from "./network";
import { downloadJson, type DiscordClient, type Guild } from "./discord";
import type { ArchiveEmoji } from "./emoji-archive";
import {
  makeEmojiPlan,
  parseEmojiPlan,
  transferEmojis,
  emojiTransferKey,
  type EmojiPlan,
} from "./emoji-transfer";
import type { Operation } from "./OperationDialog";

function canAdministerGuild(guild: Guild) {
  return guild.owner === true ||
    (typeof guild.permissions === "string" &&
      /^\d+$/.test(guild.permissions) &&
      (BigInt(guild.permissions) & 8n) !== 0n);
}

const targetPermissionError = "Hedef sunucuda yönetici yetkisi gerekli.";

export function EmojiTransfer({
  client,
  actor,
  source,
  guilds,
  items,
  busy,
  onOperation,
  media,
  storageKey = emojiTransferKey,
}: {
  client: DiscordClient;
  actor: string;
  source: string;
  guilds: Guild[];
  items: ArchiveEmoji[];
  busy: boolean;
  onOperation: (o: Operation) => void;
  media?: Record<string, {bytes: Uint8Array; mime: string}>;
  storageKey?: string;
}) {
  const [target, setTarget] = useState(""),
    [plan, setPlan] = useState<EmojiPlan | null>(() => {
      try {
        return parseEmojiPlan(localStorage.getItem(storageKey));
      } catch {
        return null;
      }
    }),
    [error, setError] = useState("");
  const targets = guilds.filter((guild) => guild.id !== source && canAdministerGuild(guild));
  const selectedTarget = targets.find((guild) => guild.id === target);
  function save(value: EmojiPlan) {
    localStorage.setItem(storageKey, JSON.stringify(value));
    setPlan(structuredClone(value));
  }
  async function exclusive<T>(fn: () => Promise<T>) {
    if (!navigator.locks)
      throw Error("Bu ortam aktarım kilidini desteklemiyor.");
    return navigator.locks.request(
      "discordasistan-emoji-transfer",
      { ifAvailable: true },
      (lock) => {
        if (!lock) throw Error("Başka bir pencerede emoji aktarımı var.");
        return fn();
      },
    );
  }
  function review() {
    setError("");
    try {
      const allowedTarget = plan
        ? targets.find((guild) => guild.id === plan.target)
        : selectedTarget;
      if (!allowedTarget) throw Error(targetPermissionError);
      const snapshot = plan
        ? parseEmojiPlan(localStorage.getItem(storageKey))
        : makeEmojiPlan(
            actor,
            source,
            allowedTarget.id,
            allowedTarget.name,
            items,
          );
      if (!snapshot || snapshot.target !== allowedTarget.id)
        throw Error("Emoji aktarım kaydı değişti; yeniden incele.");
      if (snapshot.actor !== actor || snapshot.source !== source)
        throw Error("Kayıtlı aktarımın kaynak hesabı/sunucusu farklı.");
      if (snapshot.pending)
        throw Error(
          "Oluşturma sonucu belirsiz. Hedefi kontrol edip makbuzu indir; bu kayıt otomatik devam edemez.",
        );
      onOperation({
        title: "Emojileri hedef sunucuya ekle",
        stoppable: true,
        detail:
          "Hedef: " +
          snapshot.targetName +
          " / " +
          snapshot.target +
          ". Emojiler: " +
          snapshot.items.map((e) => e.name).join(", ") +
          ". Aynı adlı mevcut emojiler korunur ve yeniden oluşturulmaz. Dosya başına 256 KB sınırı vardır.",
        run: async (signal) =>
          exclusive(async () => {
            const current = parseEmojiPlan(
              localStorage.getItem(storageKey),
            );
            if (current && JSON.stringify(current) !== JSON.stringify(snapshot))
              throw Error("Emoji aktarım kaydı değişti; yeniden incele.");
            signal.throwIfAborted();
            const currentGuilds = await client.guilds();
            signal.throwIfAborted();
            if (!currentGuilds.some((guild) => guild.id === snapshot.target && canAdministerGuild(guild)))
              throw Error(targetPermissionError);
            const result = await transferEmojis(
              snapshot,
              actor,
              client,
              appFetch,
              signal,
              save,
              media ? async item => { const value = media[item.id]; if (!value) throw Error("Emoji dosyasını yeniden seç."); return value; } : undefined,
            );
            return (
              Object.keys(result.created).length +
              "/" +
              result.items.length +
              " emoji eşlendi." +
              (signal.aborted ? " Durduruldu." : "")
            );
          }),
      });
    } catch (e) {
      setError((e as Error).message);
    }
  }
  return (
    <details className="emojiTransfer" open={media ? true : undefined}>
      <summary>{media ? "Dosyaları sunucuya ekle" : "Başka sunucuya aktar"}</summary>
      <p className="resourceHint">
        Seçilen emojileri hedefe ekler. Mevcut aynı adlı emojiler değişmez.
        İşlemden önce ONAYLA istenir; sonuçlar cihazda kayıtlı kalır.
      </p>
      {!plan ? (
        <>
          <label className="hookInput">
            Hedef sunucu
            <select
              disabled={busy || !targets.length}
              value={selectedTarget?.id ?? ""}
              onChange={(e) => setTarget(e.target.value)}
            >
              <option value="">{targets.length ? "Hedef seç" : "Yönettiğin başka sunucu yok."}</option>
              {targets.map((g) => (
                <option key={g.id} value={g.id}>
                  <UserText>{g.name}</UserText>
                </option>
              ))}
            </select>
          </label>
          <button
            className="primary"
            disabled={busy || !selectedTarget || !items.length || items.length > (media ? 500 : 20)}
            onClick={review}
          >
            Aktarımı incele · {items.length} emoji
          </button>
        </>
      ) : (
        <>
          <p>
            {plan.targetName} · {Object.keys(plan.created).length}/
            {plan.items.length} eşleme
          </p>
          {plan.pending && (
            <p className="workspaceStatus">
              Oluşturma sonucu belirsiz:{" "}
              {plan.items.find((e) => e.id === plan.pending)?.name}. Hedefi
              kontrol et; otomatik tekrar yapılmayacak.
            </p>
          )}
          <div className="fieldTools">
            <button
              className="textButton"
              disabled={
                busy ||
                !!plan.pending ||
                Object.keys(plan.created).length === plan.items.length
              }
              onClick={review}
            >
              Kalanları incele
            </button>
            <button
              className="textButton"
              onClick={() => downloadJson("emoji-aktarim-kaydi.json", plan)}
            >
              Makbuz indir
            </button>
            <button
              className="textButton"
              disabled={busy}
              onClick={() =>
                onOperation({
                  title: "Emoji aktarım kaydını kapat",
                  detail:
                    "Yalnızca cihazdaki takip kaydı silinecek. Hedefte oluşturulmuş emojiler kaldırılmaz. Belirsiz sonuç varsa yeni aktarım hazırlamadan önce hedefi kontrol et.",
                  run: async () =>
                    exclusive(async () => {
                      localStorage.removeItem(storageKey);
                      setPlan(null);
                      return "Aktarım kaydı kapatıldı.";
                    }),
                })
              }
            >
              Kaydı kapat
            </button>
          </div>
        </>
      )}
      <p className="workspaceStatus" role="status">
        {error}
      </p>
    </details>
  );
}
