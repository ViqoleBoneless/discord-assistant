import {isConfirmation} from "./confirmation";
import { useEffect, useRef, useState, useId } from "react";
import { Check, X } from "lucide-react";
import { taskControls, navigateTask, type TaskRoute } from "./task-control";
export type OperationJob = {
  route?: TaskRoute;
  key: string;
  at: number;
  title: string;
  detail: string;
  outcome: "running" | "completed" | "failed";
  message: string;
};
export type Operation = {
  stoppable?: boolean;
  title: string;
  detail: string;
  progress?: { total: number; completedLabel: string };
  run: (
    signal: AbortSignal,
    reportProgress?: (processed: number) => void,
    reportStatus?: (message: string) => void,
  ) => Promise<string>;
  after?: () => void;
};
export function OperationDialog({
  operation,
  onClose,
  onBusy,
  onJob,
  route = { page: "Discord" },
}: {
  operation: Operation | null;
  onClose: () => void;
  onBusy: (b: boolean) => void;
  onJob: (j: OperationJob) => void;
  route?: TaskRoute;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const active = useRef(false);
  const consumed = useRef(false);
  const stop = useRef<AbortController | null>(null);
  const [confirm, setConfirm] = useState("");
  const [running, setRunning] = useState(false);
  const [message, setMessage] = useState("");
  const [runningMessage, setRunningMessage] = useState("");
  const [processed, setProcessed] = useState<number | null>(null);
  const progress = operation?.progress;
  const showIdleControls = !running || !progress;
  useEffect(() => {
    if (operation) {
      setConfirm("");
      setMessage("");
      setProcessed(null);
      consumed.current = false;
      dialog.current?.showModal();
    } else dialog.current?.close();
  }, [operation]);
  async function run() {
    if (
      !operation ||
      !isConfirmation(confirm, "ONAYLA") ||
      active.current ||
      consumed.current
    )
      return;
    const snapshot = operation;
    active.current = true;
    consumed.current = true;
    setRunning(true);
    setRunningMessage("");
    if (snapshot.progress) setProcessed(0);
    onBusy(true);
    const key = crypto.randomUUID(),
      at = Date.now();
    const job = (outcome: OperationJob["outcome"], message: string) =>
      onJob({
        key,
        at,
        title: snapshot.title,
        detail: snapshot.detail,
        outcome,
        message,
        route,
      });
    job("running", "İşlem sürüyor.");
    const release = taskControls.begin({
      key,
      title: snapshot.title,
      detail: snapshot.detail,
      route,
      stop: snapshot.stoppable ? () => stop.current?.abort() : undefined,
      show: () => dialog.current?.showModal(),
    });
    try {
      const controller = new AbortController();
      stop.current = controller;
      const result = await snapshot.run(
        controller.signal,
        snapshot.progress ? setProcessed : undefined,
        setRunningMessage,
      );
      setMessage(result);
      job(controller.signal.aborted ? "failed" : "completed", result);
      snapshot.after?.();
    } catch (e) {
      const error =
        typeof e === "string"
          ? e
          : e instanceof Error
            ? e.message
            : "İşlem tamamlanamadı.";
      setMessage(error);
      job("failed", error);
    } finally {
      release();
      active.current = false;
      stop.current = null;
      setRunning(false);
      onBusy(false);
    }
  }
  return (
    <dialog
      ref={dialog}
      className="deliveryDialog"
      aria-labelledby={titleId}
      onCancel={(e) => {
        if (active.current) e.preventDefault();
        else onClose();
      }}
    >
      <div className="deliveryHead">
        <h2 id={titleId}>{operation?.title}</h2>
        <button
          aria-label="İşlem penceresini kapat"
          disabled={running}
          onClick={onClose}
        >
          <X size={18} />
        </button>
      </div>
      <div className="deliveryBody">
        <p>{operation?.detail}</p>
        {!message && !running && (
          <label className="hookInput operationConfirm">
            Devam etmek için ONAYLA yaz
            <input
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
              autoComplete="off"
            />
          </label>
        )}
        {!progress && <p role="status" className="workspaceStatus">
          {running ? runningMessage || "İşlem sürüyor…" : message}
        </p>}
      </div>
      {progress && processed !== null && (
        <div className="operationProgress" role="status">
          <p><strong>{processed}/{progress.total}</strong> {progress.completedLabel}</p>
          <progress aria-label="İşlem ilerlemesi" max={progress.total} value={processed} />
          {(running ? runningMessage : message) && (
            <p className="workspaceStatus">{running ? runningMessage : message}</p>
          )}
        </div>
      )}
      <div className="deliveryFoot">
        {running && (
          <button
            className="textButton"
            onClick={() => {
              dialog.current?.close();
              navigateTask({ page: "İşlem merkezi" });
            }}
          >
            İşlem merkezinde izle
          </button>
        )}
        {running && operation?.stoppable && (
          <button className="textButton" onClick={() => stop.current?.abort()}>
            Durdur
          </button>
        )}
        {showIdleControls && <button className="textButton" disabled={running} onClick={onClose}>
          {message ? "Kapat" : "Vazgeç"}
        </button>}
        {!message && showIdleControls && (
          <button
            className="primary"
            disabled={running || !isConfirmation(confirm, "ONAYLA")}
            onClick={run}
          >
            <Check size={16} />
            Onaylanan işlemi uygula
          </button>
        )}
      </div>
    </dialog>
  );
}
