import {getLocale} from "./i18n/language";
import { UserText } from "./UserText";
import {lookupUserProfile} from "./user-profile";
import {lookupGuildProfile,profileAsset,downloadProfileAsset} from "./profile-assets";
import { useEffect, useRef, useState } from "react";
import { Search, Copy, Download } from "lucide-react";
import { id, downloadJson, type DiscordClient, type User } from "./discord";
import { Avatar } from "./Pickers";
export function inviteCode(raw: string) {
  let code = raw.trim();
  if (code.startsWith("https://")) {
    const u = new URL(code);
    if (u.username || u.password || u.port || u.search || u.hash)
      throw Error("Davet adresi geçersiz.");
    if (u.hostname === "discord.gg") code = u.pathname.slice(1);
    else if (u.hostname === "discord.com" && u.pathname.startsWith("/invite/"))
      code = u.pathname.slice(8);
    else throw Error("Discord davet bağlantısı gir.");
  }
  if (!/^[A-Za-z0-9_-]{2,100}$/.test(code))
    throw Error("Geçerli davet kodu gir.");
  return code;
}
const badges: [[number, string], ...[number, string][]] = [
  [0, "Discord çalışanı"],
  [1, "Partner"],
  [2, "HypeSquad Events"],
  [3, "Bug Hunter"],
  [6, "Bravery"],
  [7, "Brilliance"],
  [8, "Balance"],
  [9, "Early Supporter"],
  [14, "Bug Hunter Level 2"],
  [16, "Early Verified Bot Developer"],
  [17, "Certified Moderator"],
  [18, "HTTP Interactions"],
  [22, "Active Developer"],
];
export function Inspector({
  client,
  busy,
}: {
  client: DiscordClient;
  busy: boolean;
}) {
  const [mode, setMode] = useState("Kullanıcı"),
    [input, setInput] = useState(""),
    [result, setResult] = useState<any>(null),
    [status, setStatus] = useState(""),
    [loading,setLoading]=useState(false);
  const [saving,setSaving]=useState(false);
  const downloadStop=useRef<AbortController|null>(null);
  useEffect(()=>()=>downloadStop.current?.abort(),[]);
  useEffect(() => {
    downloadStop.current?.abort();
    let live = true;
    const stop=new AbortController();
    setLoading(false);
    setResult(null);
    setStatus("");
    if (!input.trim()) return;
    setLoading(true);
    const timer = setTimeout(async () => {
      try {
        let r: unknown;
        if (mode === "Kullanıcı") {
          r = await lookupUserProfile(client,input,stop.signal);
        } else if(mode === "Sunucu") {
          r = await lookupGuildProfile(client,input,stop.signal);
        } else
          r = await client.get(
            "/invites/" +
              inviteCode(input) +
              "?with_counts=true&with_expiration=true",
          );
        if (live) setResult(r);
      } catch (e) {
        if (live) setStatus(e instanceof Error?e.message:String(e));
      } finally {if(live)setLoading(false);}
    }, 500);
    return () => {
      live = false;
      stop.abort();
      clearTimeout(timer);
    };
  }, [mode, input, client]);
  const u = result as User;
  const entity = mode === "Kullanıcı" || mode === "Sunucu" ? result : result?.guild;
  const entityKind = mode === "Kullanıcı" ? "user" : "guild";
  const assetTools = () => entity && <>
    {profileAsset(entity,entityKind,"banner")&&<img className="profileBanner" src={profileAsset(entity,entityKind,"banner")!.url} referrerPolicy="no-referrer" alt={entityKind==="user"?"Profil afişi":"Sunucu banneri"}/>}
    <div className="fieldTools">
      {(["avatar","banner"] as const).map(part=>{
        const asset=profileAsset(entity,entityKind,part),label=part==="avatar"?"Profil fotoğrafını":"Banneri";
        return asset?<span className="fieldTools" key={part}>
          <button className="textButton" disabled={saving||busy} onClick={()=>void saveAsset(asset)}><Download size={14}/>{label} indir</button>
          <button className="textButton" onClick={()=>void navigator.clipboard.writeText(asset.url).catch(()=>setStatus("Bağlantı kopyalanamadı. Tekrar dene."))}><Copy size={14}/>{part==="avatar"?"Avatar":"Afiş"} bağlantısını kopyala</button>
        </span>:<p key={part} className="resourceHint">{part==="avatar"?"Profil fotoğrafı":"Banner"} bulunmuyor veya Discord tarafından paylaşılmadı.</p>;
      })}
    </div>
  </>;
  async function saveAsset(asset:{url:string;name:string}){
    if(saving)return;
    const control=new AbortController();downloadStop.current=control;
    setSaving(true);setStatus("Görsel indiriliyor…");
    try {const saved=await downloadProfileAsset(asset,control.signal);if(!control.signal.aborted)setStatus(saved?"Görsel kaydedildi.":"Kaydetme tamamlanmadı.");}
    catch(error){if(!control.signal.aborted)setStatus(error instanceof Error?error.message:String(error));}
    finally{setSaving(false);}
  };
  return (
    <section className="inspectorStudio">
      <div className="managerTop">
        <div>
          <h2>Profil & ID</h2>
          <p>
            Oluşturulma zamanı, erişilebilir profil ve davet bilgileri. Geçerli
            değer yazdığında sonuçlar otomatik görünür.
          </p>
        </div>
        <Search size={28} />
      </div>
      <div className="managerTabs">
        {["Kullanıcı", "Sunucu", "Davet & sunucu"].map((t) => (
          <button
            key={t}
            disabled={busy}
            aria-pressed={mode === t}
            onClick={() => {
              setMode(t);
              setInput("");
              setResult(null);
            }}
          >
            {t}
          </button>
        ))}
      </div>
      <label className="hookInput">
        {mode === "Davet & sunucu"
          ? "Davet kodu veya bağlantısı"
          : mode === "Sunucu" ? "Sunucu ID" : "Kullanıcı ID"}
        <input
          disabled={busy}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder={
            mode === "Davet & sunucu"
              ? "https://discord.gg/…"
              : mode === "Sunucu" ? "Sunucu ID’sini gir" : "Kullanıcı ID’sini gir"
          }
        />
      </label>
      {loading&&<p className="resourceHint" role="status">Bilgiler sorgulanıyor…</p>}
      {status && (
        <p role="status" className="workspaceStatus">
          {status}
        </p>
      )}
      {result && (
        <article className="inspectorCard">
          {mode === "Kullanıcı" ? (
            <>
              <div className="entityRow">
                <Avatar item={u} kind="user" />
                <div>
                  <h3>
                    <UserText>{u.global_name || u.username}</UserText> {u.bot && "· BOT"}
                  </h3>
                  <p>
                    @<UserText>{u.username}</UserText> · {u.id}
                  </p>
                </div>
              </div>
              <p>
                Hesap oluşturulma:{" "}
                {new Date(
                  Number((BigInt(id(u.id)) >> 22n) + 1420070400000n),
                ).toLocaleString(getLocale())}
              </p>
              <div className="managerMetrics">
                {badges
                  .filter(
                    ([bit]) =>
                      BigInt(result.public_flags || 0) & (1n << BigInt(bit)),
                  )
                  .map(([, name]) => (
                    <span key={name}>{name}</span>
                  ))}
              </div>
              {assetTools()}
              {result.limited && (
                <p className="resourceHint">
                  Profil ayrıntıları Discord tarafından paylaşılmadı. {result.limitedSource} kaydından doğrulanan sınırlı bilgiler gösteriliyor.
                </p>
              )}
              {result.bio&&<p className="profileBio"><UserText>{result.bio}</UserText></p>}
              {result.pronouns&&<p className="resourceHint">Zamirler: {result.pronouns}</p>}
              {result.accent_color != null && (
                <p>
                  Profil rengi: #
                  {Number(result.accent_color).toString(16).padStart(6, "0")}
                </p>
              )}
            </>
          ) : mode === "Sunucu" ? (
            <>
              <div className="entityRow">
                <Avatar item={result} kind="guild" />
                <div><h3><UserText>{result.name}</UserText></h3><p>Sunucu kimliği: {result.id}</p></div>
              </div>
              <p><UserText fallback="Açıklama belirtilmemiş">{result.description}</UserText></p>
              <p>Oluşturulma: {new Date(Number((BigInt(id(result.id)) >> 22n) + 1420070400000n)).toLocaleString(getLocale())}</p>
              {result.owner_id&&<p>Sunucu sahibi ID: {result.owner_id}</p>}
              <div className="managerMetrics">
                <span><b>{result.approximate_member_count ?? "—"}</b> üye</span>
                <span><b>{result.approximate_presence_count ?? "—"}</b> çevrimiçi</span>
                <span>Boost seviyesi: <b>{result.premium_tier ?? "—"}</b></span>
                <span><b>{result.premium_subscription_count ?? "—"}</b> boost</span>
              </div>
              {assetTools()}
            </>
          ) : (
            <>
              <div className="entityRow">
                {result.guild && <Avatar item={result.guild} kind="guild" />}
                <div>
                  <h3><UserText fallback={"Grup daveti"}>{result.guild?.name}</UserText></h3>
                  <p><UserText fallback={"Açıklama belirtilmemiş"}>{result.guild?.description}</UserText></p>
                </div>
              </div>
              <div className="managerMetrics">
                <span>
                  <b>{result.approximate_member_count ?? "—"}</b> üye
                </span>
                <span>
                  <b>{result.approximate_presence_count ?? "—"}</b> çevrimiçi
                </span>
                <span><UserText fallback={"Kanal belirtilmemiş"}>{result.channel?.name}</UserText></span>
              </div>
              <p>
                Geçerlilik:{" "}
                {result.expires_at
                  ? new Date(result.expires_at).toLocaleString(getLocale())
                  : "Bitiş zamanı belirtilmemiş"}
              </p>
              <p>Sunucu kimliği: {result.guild?.id || "—"}</p>
              {assetTools()}
            </>
          )}
          <button
            className="textButton"
            onClick={() => downloadJson("inceleme.json", result)}
          >
            <Download size={15} />
            Sonucu indir
          </button>
        </article>
      )}
    </section>
  );
}
