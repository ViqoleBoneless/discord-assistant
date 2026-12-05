import {getLocale} from "./i18n/language";
import { useEffect, useRef, useState } from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { Terminal, ArrowUpRight, Download } from "lucide-react";
import { executeCommand, commandHelp, commandSuggestions } from "./commands";
import { backupStore } from "./backup-store";
import { run } from "./store";
import { terminalTool } from "./terminal-tools";
import { safeCommandHistory } from "./commands";
import { downloadJson, type DiscordClient } from "./discord";
import type { OperationJob } from "./OperationDialog";
type Row = { command: string; text: string; error: boolean; at: string };
export function AppTerminal({
  jobs,
  onNavigate,
  active = true, client, theme, onThemeChange,
}: {
  jobs: OperationJob[];
  onNavigate: (page: string) => void;
  active?: boolean;
  client?: DiscordClient;
  theme?: "light" | "dark" | "system";
  onThemeChange?: (theme: "light" | "dark" | "system") => void;
}) {
  const [line, setLine] = useState(""),
    [rows, setRows] = useState<Row[]>([]),
    [busy, setBusy] = useState(false);
  const history = useRef<string[]>([]),
    index = useRef(0),
    lock = useRef(false);
  const input = useRef<HTMLInputElement>(null);
  const suggestions = commandSuggestions(line);
  useEffect(() => { if (active) input.current?.focus({preventScroll:true}); }, [active]);
  async function submit(value = line) {
    if (lock.current || !value.trim()) return;
    lock.current = true;
    setBusy(true);
    setLine("");
    history.current = [...history.current, safeCommandHistory(value)].slice(-100);
    index.current = history.current.length;
    try {
      const result = await executeCommand(value, {
        tool: (command, args) => terminalTool(command, args, {client, theme, setTheme: onThemeChange, native: command => isTauri() ? invoke(command) : Promise.reject(Error("Bu komut Windows uygulaması gerektirir."))}),
        archives: () => run<{ name: string; count: number }[]>("library"),
        backups: () => backupStore.listAll(),
        jobs: () => jobs,
        rpc: () =>
          isTauri()
            ? invoke("presence_status")
            : Promise.reject(Error("RPC durumu EXE sürümünde kullanılabilir.")),
      });
      if (result.clear) setRows([]);
      else
        setRows((old) =>
          [
            ...old,
            {
              command: safeCommandHistory(value),
              text: result.text,
              error: false,
              at: new Date().toLocaleTimeString(getLocale()),
            },
          ].slice(-100),
        );
      if (result.navigate) onNavigate(result.navigate);
      if(result.managerDraft){sessionStorage.setItem("studio.manager.draft",JSON.stringify(result.managerDraft));window.dispatchEvent(new Event("studio-manager-draft"));}
    } catch (error) {
      setRows((old) =>
        [
          ...old,
          {
            command: safeCommandHistory(value),
            text: typeof error === "string" ? error : (error as Error).message,
            error: true,
            at: new Date().toLocaleTimeString(getLocale()),
          },
        ].slice(-100),
      );
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  return (
    <>
      <div className="intro">
        <h1>Uygulama terminali</h1>
        <p>
          Kayıtlarını ve bağlantı durumunu sorgula, çalışma alanları arasında
          komutlarla geçiş yap.
        </p>
      </div>
      <div className="sectionTitle">
        <span className="resourceHint">
          ↑ / ↓ geçmiş · Tab tamamla · Ctrl Shift T aç / geri dön
        </span>
        <button
          className="textButton"
          disabled={!rows.length}
          onClick={() => downloadJson("terminal-gecmisi.json", rows)}
        >
          <Download size={16} />
          Geçmişi indir
        </button>
      </div>
      <section className="appTerminal" aria-label="Uygulama komutları">
        <header>
          <Terminal size={17} />
          <span>Studio / komutlar</span>
          <small>{busy ? "Çalışıyor" : "Hazır"}</small>
        </header>
        <div className="terminalOutput" role="log" aria-live="polite">
          <p className="terminalWelcome">{commandHelp}</p>
          {rows.map((row, i) => (
            <article key={i}>
              <div>
                <span>› {row.command}</span>
                <time>{row.at}</time>
              </div>
              <pre className={row.error ? "terminalError" : ""}>{row.text}</pre>
            </article>
          ))}
        </div>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          <span>›</span>
          <input
            ref={input}
            autoComplete="off"
            spellCheck={false}
            aria-label="Uygulama komutu"
            placeholder="yardım"
            value={line}
            maxLength={12000}
            disabled={busy}
            onChange={(e) => setLine(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Tab" && !e.shiftKey && suggestions.length) {
                e.preventDefault();
                setLine(suggestions[0]);
                return;
              }
              if (e.key === "ArrowUp" || e.key === "ArrowDown") {
                e.preventDefault();
                index.current = Math.max(
                  0,
                  Math.min(
                    history.current.length,
                    index.current + (e.key === "ArrowUp" ? -1 : 1),
                  ),
                );
                setLine(history.current[index.current] || "");
              }
            }}
          />
          <button aria-label="Komutu çalıştır" disabled={busy || !line.trim()}>
            <ArrowUpRight size={20} />
          </button>
        </form>
        {!!suggestions.length && <div className="terminalSuggestions" aria-label="Komut önerileri">
          {suggestions.slice(0, 8).map((suggestion) => <button type="button" key={suggestion} onClick={() => {setLine(suggestion);input.current?.focus({preventScroll:true});}}>{suggestion}</button>)}
        </div>}
      </section>
      <div className="fieldTools">
        {["durum", "arşivler", "yedekler", "işler", "rpc"].map((cmd) => (
          <button
            className="textButton"
            disabled={busy}
            key={cmd}
            onClick={() => submit(cmd)}
          >
            {cmd}
          </button>
        ))}
      </div>
    </>
  );
}
