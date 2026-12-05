import { useState } from "react";
import type { AiSession } from "./ai-actions";
import { customStatusPayload } from "./custom-status";
import { OperationDialog, type Operation, type OperationJob } from "./OperationDialog";

export function CustomStatus({session, blocked, onBusy, onJob}: {
  session: AiSession | null; blocked: boolean; onBusy: (busy: boolean) => void; onJob: (job: OperationJob) => void;
}) {
  const [text, setText] = useState(""), [emoji, setEmoji] = useState("");
  const [error, setError] = useState("");
  const [operation, setOperation] = useState<Operation | null>(null);
  const available = !!session && !session.api.isBot;
  function review(clear: boolean) {
    if (!session || !available || blocked || session.isBusy()) return;
    try {
      customStatusPayload(text, emoji, clear);
      const snapshot = session;
      setError("");
      setOperation({
        title: clear ? "Discord özel durumunu kaldır" : "Discord özel durumunu güncelle",
        detail: "Hesap " + snapshot.actor + (clear ? " · Mevcut özel durum kaldırılacak." : " · Yeni durum: " + (emoji ? emoji + " " : "") + text),
        run: async (signal) => {
          await snapshot.api.customStatus(text, emoji, clear, signal);
          return clear ? "Discord özel durumun kaldırıldı." : "Discord özel durum değişikliğini onayladı.";
        },
      });
    } catch (e) { setError(String(e)); }
  }
  return <details className="presenceAdvanced customStatus">
    <summary>Discord özel durumu</summary>
    <p className="resourceHint">Profilindeki metin ve Unicode emoji. Yalnızca inceleyip onayladığında uygulanır.</p>
    <div className="templateGrid">
      <label className="hookInput">Durum metni<input value={text} maxLength={128} disabled={blocked} onChange={e=>setText(e.target.value)} /></label>
      <label className="hookInput">Durum emojisi<input value={emoji} maxLength={64} disabled={blocked} placeholder="Örn. 🌿" onChange={e=>setEmoji(e.target.value)} /></label>
    </div>
    <p aria-label="Özel durum önizlemesi">{emoji} {text || "Durum taslağın burada görünür."}</p>
    {!available && <p className="resourceHint">Uygulamak için Discord kullanıcı hesabını bağla. Bot hesabı özel durum metni ayarlayamaz.</p>}
    <div className="fieldTools">
      <button className="primary" disabled={!available || blocked || (!text.trim() && !emoji.trim())} onClick={()=>review(false)}>Durum değişikliğini incele</button>
      <button className="textButton" disabled={!available || blocked} onClick={()=>review(true)}>Durumu kaldırmayı incele</button>
    </div>
    {error && <p role="alert">{error}</p>}
    <OperationDialog operation={operation} onClose={()=>setOperation(null)} onBusy={onBusy} onJob={onJob} route={{page:"Rich Presence"}} />
  </details>;
}
