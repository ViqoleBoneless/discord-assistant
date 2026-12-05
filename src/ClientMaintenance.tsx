import { useState } from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import type { Operation } from "./OperationDialog";
type Client = {
  id: string;
  label: string;
  installed: boolean;
  executable?: string;
  cache_files: number;
  cache_bytes: number;
};
export function ClientMaintenance({
  busy,
  onOperation,
}: {
  busy: boolean;
  onOperation: (o: Operation) => void;
}) {
  const [clients, setClients] = useState<Client[]>([]),
    [error, setError] = useState(""),
    [loading, setLoading] = useState(false);
  const [loaded, setLoaded] = useState(false);
  async function load() {
    setLoading(true);
    try {
      setClients(await invoke("client_inventory"));
      setLoaded(true);
      setError("");
    } catch (e) {
      setError(String(e));
    } finally {
      setLoading(false);
    }
  }
  return (
    <details className="clientMaintenance" onToggle={event => {
      if (event.currentTarget.open && isTauri() && !loaded && !loading) void load();
    }}>
      <summary>Discord sürümleri ve bakım</summary>
      <p className="resourceHint">
        Stable, PTB ve Canary kurulumlarını ve önbelleklerini yönet.
      </p>
      {clients.map((c) => (
        <div className="resourceRow" key={c.id}>
          <div>
            <strong>{c.label}</strong>
            <small>
              {c.installed ? "Kurulu" : "Kurulu değil"} ·{" "}
              {(c.cache_bytes / 1048576).toFixed(1)} MB önbellek ·{" "}
              {c.cache_files} dosya
            </small>
          </div>
          <button
            className="textButton"
            disabled={busy || !c.installed}
            onClick={() =>
              invoke("client_open", { client: c.id }).catch((e) =>
                setError(String(e)),
              )
            }
          >
            Aç
          </button>
          <button
            className="textButton"
            disabled={busy || loading || !c.cache_files}
            onClick={async () => {
              setLoading(true);
              try {
                const p = await invoke<{
                  ticket: string;
                  files: number;
                  bytes: number;
                }>("client_cache_prepare", { client: c.id });
                onOperation({
                  title: c.label + " önbelleğini temizle",
                  detail:
                    p.files +
                    " önbellek dosyası · " +
                    (p.bytes / 1048576).toFixed(1) +
                    " MB. Discord tamamen kapalı olmalı. Ayarlar, yerel depolama ve oturum kayıtları kaldırılmaz.",
                  run: async () => {
                    const message = await invoke<string>("client_cache_apply", {
                      ticket: p.ticket,
                    });
                    await load();
                    return message;
                  },
                });
              } catch (e) {
                setError(String(e));
              } finally {
                setLoading(false);
              }
            }}
          >
            Önbelleği incele
          </button>
        </div>
      ))}
      <button
        className="textButton"
        disabled={busy || loading}
        onClick={() => void load()}
      >
        {loading ? "Taranıyor…" : "Yeniden tara"}
      </button>
      {error && (
        <p className="workspaceStatus" role="alert">
          {error}
        </p>
      )}
    </details>
  );
}
