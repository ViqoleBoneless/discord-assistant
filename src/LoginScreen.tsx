import { useState, type ReactNode, type FormEvent } from "react";
import { version } from "../package.json";
import {
  ArrowUpRight,
  Eye,
  EyeOff,
  KeyRound,
  LoaderCircle,
} from "lucide-react";
import "./login.css";
import { LanguageSwitch } from "./LanguageSwitch";

export function LoginScreen({
  secret,
  onSecret,
  mode,
  onMode,
  remember,
  onRemember,
  desktop,
  busy,
  phase,
  error,
  onSubmit,
  onCancel,
  saved,
  returning,
  onLocal,
  plugin,
}: {
  secret: string;
  onSecret: (v: string) => void;
  mode: string;
  onMode: (v: string) => void;
  remember: boolean;
  onRemember: (v: boolean) => void;
  desktop: boolean;
  busy: boolean;
  phase: string;
  error: string;
  onSubmit: (e: FormEvent) => void;
  onCancel: () => void;
  saved: ReactNode;
  returning: boolean;
  onLocal: () => void;
  plugin: ReactNode;
}) {
  const [visible, setVisible] = useState(false);
  return (
    <div className="loginScreen">
      <LanguageSwitch login />
      <section className="loginStory" aria-label="DiscordAsistan">
        <div className="loginBrand">
          <img src="/mark.png" alt="" />
          <span>
            DiscordAsistan
          </span>
        </div>
        <div className="loginEditorial">
          <h1>
            Topluluğunun
            <br />
            <em>kontrol odası.</em>
          </h1>
          <p>
            Konuşmalar, sunucular ve arşivler.
            <br />
            Hepsi sana ait bir çalışma alanında.
          </p>
        </div>
        <svg className="loginArt" viewBox="0 0 600 430" aria-hidden="true">
          <defs>
            <linearGradient id="loginCopper" x1="0" y1="0" x2="1" y2="1">
              <stop stopColor="#ffd3ac" />
              <stop offset=".45" stopColor="#f89768" />
              <stop offset="1" stopColor="#93452f" />
            </linearGradient>
            <linearGradient id="loginEdge">
              <stop stopColor="#8c4933" />
              <stop offset="1" stopColor="#352923" />
            </linearGradient>
            <pattern
              id="loginGrain"
              width="6"
              height="6"
              patternUnits="userSpaceOnUse"
            >
              <path d="M0 6L6 0" stroke="#fff0de" opacity=".12" />
            </pattern>
          </defs>
          <g
            className="loginOrbit"
            fill="none"
            stroke="#f0b08b"
            strokeWidth=".65"
          >
            <ellipse
              cx="300"
              cy="242"
              rx="270"
              ry="100"
              transform="rotate(-24 300 242)"
            />
            <ellipse
              cx="300"
              cy="242"
              rx="244"
              ry="140"
              transform="rotate(26 300 242)"
            />
            <circle cx="537" cy="154" r="5" fill="#f6b58d" />
          </g>
          <g className="loginMonolith">
            <path d="M183 147L325 70L432 130L290 210Z" fill="#ffd2ac" />
            <path d="M183 147L290 210V350L183 287Z" fill="url(#loginEdge)" />
            <path d="M290 210L432 130V270L290 350Z" fill="url(#loginCopper)" />
            <path d="M290 210L432 130V270L290 350Z" fill="url(#loginGrain)" />
            <path
              d="M211 162L325 101L401 143L290 206"
              fill="none"
              stroke="#fff1db"
              strokeWidth="1"
              opacity=".6"
            />
            <path
              d="M313 224L407 171M313 243L407 190M313 262L370 229"
              stroke="#5e3025"
              opacity=".45"
              strokeWidth="2"
            />
          </g>
          <path d="M80 376H518" stroke="#e2b394" opacity=".14" />
        </svg>
        <div className="loginStoryFoot">
          <span>
            <i /> YEREL ÇALIŞMA ALANI
          </span>
          <span>V{version}</span>
        </div>
      </section>
      <section className="loginEntry">
        <div className="loginEntryBody">
          <h2>{returning ? "Kaldığın yerden devam et." : "Çalışma alanını aç"}</h2>
          <p className="loginLead">
            Discord hesabınla giriş yap ve çalışma alanını aç.
          </p>
          <form className="connectionForm loginForm" onSubmit={onSubmit}>
            <label htmlFor="loginToken">
              Discord {mode === "Bot" ? "bot" : "kullanıcı"} tokeni
            </label>
            <div className="loginToken">
              <KeyRound size={18} />
              <input
                id="loginToken"
                type={visible ? "text" : "password"}
                value={secret}
                autoComplete="off"
                spellCheck={false}
                autoCapitalize="none"
                disabled={busy}
                onChange={(e) => onSecret(e.target.value)}
                aria-describedby="loginTokenHelp loginStatus"
                placeholder="Tokenini buraya yapıştır"
              />
              <button
                type="button"
                disabled={busy}
                aria-label={visible ? "Tokeni gizle" : "Tokeni göster"}
                aria-pressed={visible}
                onClick={() => setVisible(!visible)}
              >
                {visible ? <EyeOff size={18} /> : <Eye size={18} />}
              </button>
            </div>
            <p id="loginTokenHelp" className="loginHelp">
              Tokenin, kaydetmeyi seçmezsen yalnızca bu oturumda tutulur.
            </p>
            {desktop && (
              <label className="loginRemember">
                <input
                  type="checkbox"
                  checked={remember}
                  disabled={busy}
                  onChange={(e) => onRemember(e.target.checked)}
                />
                <span>
                  Bu cihazda hatırla
                  <small>
                    Windows kullanıcı hesabınla şifrelenerek saklanır.
                  </small>
                </span>
              </label>
            )}
            <button
              className="primary loginSubmit"
              disabled={busy || !secret.trim()}
            >
              {busy ? (
                <>
                  <LoaderCircle className="loginSpinner" size={19} />
                  {phase}
                </>
              ) : (
                <>
                  Giriş yap
                  <ArrowUpRight size={20} />
                </>
              )}
            </button>
            {busy && (
              <button type="button" className="loginCancel" onClick={onCancel}>
                İptal
              </button>
            )}
            <div
              id="loginStatus"
              className="loginStatus workspaceStatus"
              role={error ? "alert" : "status"}
            >
              {error}
            </div>
            <details className="loginAdvanced">
              <summary>Diğer bağlantı seçenekleri</summary>
              <label className="hookInput">
                Bağlantı türü
                <select
                  disabled={busy}
                  value={mode}
                  onChange={(e) => onMode(e.target.value)}
                >
                  <option>Kullanıcı hesabı</option>
                  <option>Bot</option>
                </select>
              </label>
            </details>
          </form>
          {plugin}
          {saved}
          <div className="loginLocal">
            <button type="button" disabled={busy} onClick={onLocal}>
              Hesap bağlamadan devam et <ArrowUpRight size={17} />
            </button>
            <p>Yerel arşivlerini ve bağımsız araçları aç. Discord araçları için daha sonra bağlanabilirsin.</p>
          </div>
        </div>
        <div className="loginEntryFoot">
          <span>DiscordAsistan</span>
          <span>Senin hesabın. Senin alanın.</span>
        </div>
      </section>
    </div>
  );
}
