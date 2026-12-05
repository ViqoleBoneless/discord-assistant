import { useEffect, useRef, useState, type ReactNode } from "react";
import { Send, X } from "lucide-react";
import {
  deliver,
  deliveryText,
  targetFrom,
  type Target,
  type Delivery,
} from "./delivery";
import type { Draft } from "./webhook";
import { taskControls, navigateTask } from "./task-control";

export type Receipt = {
  key: string;
  at: number;
  webhook: string;
  outcome: Delivery;
};
type Props = {
  draft: Draft;
  disabled: boolean;
  preview: (d: Draft) => ReactNode;
  onReceipt: (r: Receipt) => void;
};
export function DeliveryDialog({ draft, disabled, preview, onReceipt }: Props) {
  const modal = useRef<HTMLDialogElement>(null);
  const pending = useRef(false);
  const [snapshot, setSnapshot] = useState<Draft | null>(null);
  const [address, setAddress] = useState("");
  const [sending, setSending] = useState(false);
  const [outcome, setOutcome] = useState<Delivery | null>(null);
  const [until, setUntil] = useState(0);
  const [now, setNow] = useState(Date.now);
  const remaining = Math.max(0, Math.ceil((until - now) / 1000));
  useEffect(() => {
    if (!until) return;
    const update = () => {
      const time = Date.now();
      setNow(time);
      if (time >= until) setUntil(0);
    };
    const timer = setInterval(update, 250);
    return () => clearInterval(timer);
  }, [until]);
  let target: Target | null = null,
    validation = "";
  if (address)
    try {
      target = targetFrom(address);
    } catch (e) {
      validation = (e as Error).message;
    }
  function open() {
    setAddress("");
    setOutcome(null);
    setSnapshot(structuredClone(draft));
    modal.current?.showModal();
  }
  function close() {
    if (!pending.current) modal.current?.close();
  }
  async function submit() {
    if (
      !target ||
      !snapshot ||
      pending.current ||
      Date.now() < until ||
      (outcome && outcome.kind !== "limited")
    )
      return;
    pending.current = true;
    setSending(true);
    setOutcome(null);
    const release = taskControls.begin({
      key: crypto.randomUUID(),
      title: "Webhook gönderimi",
      detail: "Webhook " + target.id,
      route: { page: "Webhook Studio" },
      show: () => modal.current?.showModal(),
    });
    try {
      const result = await deliver(address, snapshot);
      if (result.kind === "limited") {
        const t = Date.now();
        setNow(t);
        setUntil(t + result.seconds * 1000);
      }
      setOutcome(result);
      onReceipt({
        key: crypto.randomUUID(),
        at: Date.now(),
        webhook: target.id,
        outcome: result,
      });
    } finally {
      release();
      pending.current = false;
      setSending(false);
    }
  }
  const finished = !!outcome && outcome.kind !== "limited";
  const mentions = snapshot?.allowed_mentions;
  const mayNotify = !!(
    mentions?.parse?.length ||
    mentions?.users?.length ||
    mentions?.roles?.length
  );
  return (
    <>
      <button className="primary" disabled={disabled} onClick={open}>
        <Send size={16} />
        Gönderimi incele
      </button>
      <dialog
        className="deliveryDialog"
        ref={modal}
        aria-labelledby="deliveryTitle"
        onCancel={(e) => {
          if (pending.current) e.preventDefault();
        }}
        onClose={() => {
          if (pending.current) return;
          setAddress("");
          setSnapshot(null);
          setOutcome(null);
        }}
      >
        <div className="deliveryHead">
          <h2 id="deliveryTitle">Gönderimi incele</h2>
          <button
            disabled={sending}
            onClick={close}
            aria-label="Pencereyi kapat"
          >
            <X size={18} />
          </button>
        </div>
        <div className="deliveryBody">
          <label className="hookInput">
            <span>Discord webhook adresi</span>
            <input
              autoFocus
              type="password"
              autoComplete="off"
              spellCheck={false}
              placeholder="https://discord.com/api/webhooks/…"
              value={address}
              disabled={sending || finished}
              onChange={(e) => setAddress(e.target.value)}
            />
          </label>
          <p className="deliveryHint">
            {validation ||
              (target
                ? "Webhook " +
                  target.id +
                  (target.thread ? " / Konu " + target.thread : "")
                : "Adres yalnızca bu gönderim için kullanılır.")}
          </p>
          {snapshot && preview(snapshot)}
          {(mayNotify || snapshot?.tts) && (
            <p className="deliveryHint">
              {mayNotify
                ? "Bu taslak Discord bildirimlerine izin veriyor. "
                : ""}
              {snapshot?.tts ? "Sesli okuma açık." : ""}
            </p>
          )}
          <p className="deliveryStatus" role="status">
            {sending
              ? "Discord’dan teslim onayı bekleniyor…"
              : outcome
                ? deliveryText(outcome)
                : ""}
            {remaining > 0
              ? " " + remaining + " saniye sonra tekrar deneyebilirsin."
              : ""}
          </p>
        </div>
        <div className="deliveryFoot">
          {sending && (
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
          <button className="textButton" disabled={sending} onClick={close}>
            {finished ? "Kapat" : "Vazgeç"}
          </button>
          {!finished && (
            <button
              className="primary"
              disabled={!target || sending || remaining > 0}
              onClick={submit}
            >
              <Send size={16} />
              {sending ? "Gönderiliyor…" : "Discord’a gönder"}
            </button>
          )}
        </div>
      </dialog>
    </>
  );
}
