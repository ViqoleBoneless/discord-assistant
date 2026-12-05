import { useEffect, useState } from "react";
import { Gamepad2, Play, Square } from "lucide-react";
import presets from "./presence-presets.json";
import { UserText } from "./UserText";

const gamePresets = presets.filter(preset =>
  ["Counter-Strike 2", "Grand Theft Auto V", "League of Legends", "Minecraft", "Roblox", "VALORANT"].includes(preset.name),
);

export type GameSelection = { applicationId: string; name: string };
export type PublishedGame = GameSelection & { startedAt: number };

function GameClock({ startedAt, visible }: { startedAt: number; visible: boolean }) {
  const [now, setNow] = useState(() => Math.floor(Date.now() / 1000));
  useEffect(() => {
    if (!visible) return;
    let timer: ReturnType<typeof setInterval> | undefined;
    function sync() {
      clearInterval(timer);
      if (document.hidden) return;
      const tick = () => setNow(Math.floor(Date.now() / 1000));
      tick();
      timer = setInterval(tick, 1000);
    }
    sync();
    document.addEventListener("visibilitychange", sync);
    return () => {
      document.removeEventListener("visibilitychange", sync);
      clearInterval(timer);
    };
  }, [visible]);

  const seconds = Math.max(0, now - startedAt);
  const time = [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60]
    .map(value => String(value).padStart(2, "0")).join(":");
  return <time className="presenceClock" aria-label="Geçen oyun süresi">{time}</time>;
}

export function GamePresence({ selection, setSelection, game, visible, busy, desktop, connected, onStart, onStop }: {
  selection: string;
  setSelection: (value: string) => void;
  game: PublishedGame | null;
  visible: boolean;
  busy: boolean;
  desktop: boolean;
  connected: boolean;
  onStart: (game: GameSelection) => void;
  onStop: () => void;
}) {
  const [customName, setCustomName] = useState("");
  const [customId, setCustomId] = useState("");
  const chosen = selection === "custom"
    ? { name: customName.trim(), applicationId: customId.trim() }
    : gamePresets.find(preset => preset.applicationId === selection);
  const sameGame = chosen && chosen.name === game?.name && chosen.applicationId === game.applicationId;
  const valid = chosen && chosen.name && /^[1-9][0-9]{1,19}$/.test(chosen.applicationId);

  return <div className="presenceLayout">
    <section className="presenceEditor">
      <h2>Oyun etkinliği</h2>
      <p className="resourceHint">Bir oyun seç ve Discord’da yayınla. Sayaç, DiscordAsistan ve Discord masaüstü açık kaldığı sürece ilerler.</p>
      <label className="hookInput">
        Oyun
        <select value={selection} onChange={event => setSelection(event.target.value)} disabled={busy}>
          <option value="">Oyun seç</option>
          {gamePresets.map(preset => <option key={preset.applicationId} value={preset.applicationId} translate="no">{preset.name}</option>)}
          <option value="custom">Başka bir oyun</option>
        </select>
      </label>
      {selection === "custom" && <>
        <div className="templateGrid">
          <label className="hookInput">Oyun adı<input value={customName} maxLength={128} onChange={event => setCustomName(event.target.value)} disabled={busy}/></label>
          <label className="hookInput">Application ID<input value={customId} inputMode="numeric" maxLength={20} onChange={event => setCustomId(event.target.value)} disabled={busy}/></label>
        </div>
        <p className="resourceHint">Oyun için geçerli bir Discord uygulama kimliği gir. Discord başlıkta bu kimliğe ait uygulamanın adını gösterebilir.</p>
      </>}
      <div className="fieldTools">
        <button className="primary" disabled={busy || !desktop || !valid || sameGame} onClick={() => chosen && onStart(chosen)}>
          <Play size={16} /> {sameGame ? "Oyun yayında" : "Oyunu Discord’da yayınla"}
        </button>
        {connected && <button className="textButton" disabled={busy} onClick={onStop}><Square size={15} /> Yayını kaldır</button>}
      </div>
      {!desktop && <p className="workspaceStatus">Oyun etkinliğini yayınlamak için Windows EXE sürümünü aç.</p>}
      {connected && !game && <p className="resourceHint">Oyunu yayınladığında mevcut etkinliğin değişir.</p>}
    </section>
    <aside className="presenceAside">
      <div className="presencePreview">
        <div className="presencePreviewLabel"><Gamepad2 size={16} /> {game ? "Yayındaki oyun" : "Oyun önizlemesi"}</div>
        <div className="presenceCard">
          <div>
            <strong>{game?.name || chosen?.name ? <UserText>{game?.name || chosen?.name}</UserText> : "Oyun seç"}</strong>
            {game ? <GameClock startedAt={game.startedAt} visible={visible} /> : <small>Sayaç yayınla birlikte başlar.</small>}
          </div>
        </div>
      </div>
    </aside>
  </div>;
}
