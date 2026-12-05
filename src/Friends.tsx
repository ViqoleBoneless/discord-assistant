import { UserText } from "./UserText";
import {resolveDmTarget,type DmTarget} from "./dm-target";
import {taskControls} from "./task-control";
import { FriendMessages } from "./FriendMessages";
import type { CleanJob } from "./MessageCleaner";
import { type ReactNode, memo, useCallback, useMemo, useRef, useState, useEffect } from "react";
import {
  type DiscordClient,
  type Relationship,
  type Channel,
} from "./discord";
import type { Operation } from "./OperationDialog";
import { relationships, relationshipChange } from "./people";
import { Avatar,SelectionToolbar } from "./Pickers";
import { accountOperation } from "./native-operations";
import { searchMatch } from "./ui-utils";
const relationshipGroups = [
  ["friends", "Arkadaşlar"],
  ["requests", "İstekler"],
  ["blocked", "Engellenenler"],
] as const;
const FriendRow = memo(function FriendRow({row, checked, disabled, onToggle,selectable=true,children}: {row: Relationship; checked: boolean; disabled: boolean; onToggle: (id: string) => void;selectable?:boolean;children?:ReactNode}) {
  return <div className="entityRow" data-selected={checked} onClick={selectable?e=>{if(!(e.target as HTMLElement).closest("button,input,label"))onToggle(row.id);}:undefined}>
    {selectable&&<input type="checkbox" checked={checked} disabled={disabled} aria-label={row.user.username + " seç"} onChange={() => onToggle(row.id)}/>}
    <Avatar item={row.user} kind="user"/><span><UserText>{row.user.global_name || row.user.username}</UserText><small><UserText>{row.user.username}</UserText> · {row.id}{!selectable&&' · '+({2:'Engellenmiş',3:'Gelen istek',4:'Giden istek'}[row.type]||'')}</small></span>{children}
  </div>;
});
export function Friends({
  client,
  busy,
  onBusy,
  onOperation, actor, onJob,
}: {
  client: DiscordClient;
  actor: string;
  onJob: (job: CleanJob) => void;
  busy: boolean;
  onBusy: (b: boolean) => void;
  onOperation: (o: Operation) => void;
}) {
  const [cleanFriends,setCleanFriends]=useState<DmTarget[]>([]);
  const [directChannels,setDirectChannels]=useState<Channel[]|undefined>(undefined);
  const [userId,setUserId]=useState("");
  const [lookupBusy,setLookupBusy]=useState(false);
  const [lookupStatus,setLookupStatus]=useState("");
  const directControl=useRef<AbortController|null>(null);
  useEffect(()=>()=>directControl.current?.abort(),[]);
  const [section,setSection]=useState<"cleanup" | "relationships">("cleanup");
  const [relationshipGroup, setRelationshipGroup] = useState<(typeof relationshipGroups)[number][0]>("friends");
  const [selected,setSelected]=useState(new Set<string>());
  const [rows, setRows] = useState<Relationship[]>([]);
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("");
  const [loaded, setLoaded] = useState(false);
  async function reload() {
    const list = relationships(await client.get("/users/@me/relationships"));
    setRows(list);
    setSelected(old => new Set([...old].filter(key => list.some(r => r.id === key && r.type === 1))));
    setLoaded(true);
  }
  const reloadAfter = () => {
    reload().catch((e) => setStatus((e as Error).message));
  };
  function change(
    r: Relationship,
    action: "block" | "unblock" | "accept" | "remove",
  ) {
    onOperation({
      title: {
        block: "Kullanıcıyı engelle",
        unblock: "Engeli kaldır",
        accept: "Arkadaşlık isteğini kabul et",
        remove: r.type === 4 ? "Giden isteği iptal et" : "Gelen isteği reddet",
      }[action],
      detail:
        r.user.username +
        " / " +
        r.id +
        (action === "block"
          ? ". Mevcut arkadaşlık/istek engelleme ilişkisine dönüşür."
          : ""),
      run: (signal) => relationshipChange(client, r, action, signal),
      after: reloadAfter,
    });
  }
  async function refresh() {
    if (busy) return;
    onBusy(true);
    setStatus("");
    try {
      await reload();
    } catch (e) {
      setStatus((e as Error).message);
    } finally {
      onBusy(false);
    }
  }
  useEffect(() => { void refresh(); }, [client]);
  async function findById(){
    if(busy||directControl.current)return;
    const stop=new AbortController();directControl.current=stop;setLookupBusy(true);onBusy(true);setLookupStatus("");
    const release=taskControls.begin({key:crypto.randomUUID(),title:"Discord ID ile DM bul",detail:userId.trim(),route:{page:"Discord",view:"Arkadaşlar"},stop:()=>stop.abort()});
    try{const found=await resolveDmTarget(client,userId,actor,stop.signal);if(!stop.signal.aborted){setDirectChannels([found.channel]);setCleanFriends([found.target]);}}
    catch(error){setLookupStatus(stop.signal.aborted?"DM arama durduruldu.":typeof error==="string"?error:error instanceof Error?error.message:"DM konuşması bulunamadı.");}
    finally{release();directControl.current=null;setLookupBusy(false);onBusy(false);}
  }
  const toggleFriend = useCallback((key: string) => {
    if (busy) return;
    setSelected(old => { const next = new Set(old); next.has(key) ? next.delete(key) : next.add(key); return next; });
  }, [busy]);
  const group = section === "cleanup" ? "friends" : relationshipGroup;
  const visibleRows = useMemo(() => {
    const types = { friends: [1], requests: [3, 4], blocked: [2] }[group];
    return rows.filter(r => types.includes(r.type) &&
      searchMatch(r.user.username + " " + (r.user.global_name || "") + " " + r.id, query));
  }, [rows, query, group]);
  const selectedFriend = section === "relationships" && group === "friends" && selected.size === 1
    ? rows.find(r => r.type === 1 && selected.has(r.id))
    : undefined;
  if (cleanFriends.length) return <FriendMessages client={client} actor={actor} friends={cleanFriends} busy={busy} onBusy={onBusy} onJob={onJob} initialChannels={directChannels} onClose={()=>{setCleanFriends([]);setDirectChannels(undefined);}}/>;
  return (
    <section className="friendsPanel">
      <div className="sectionTitle">
        <div><h2>{section === "cleanup" ? "DM Mesaj Temizleyici" : "Arkadaşlık / İstek Yöneticisi"}</h2><p className="resourceHint">{section === "cleanup" ? "Bir veya birden fazla kişi seç; konuşmalarındaki kendi mesajlarını toplu silmek için geçmişi oku ve önizlemeyi incele." : "Arkadaşlıklarını, gelen ve giden istekleri ve engellenen kişileri yönet."}</p></div>
        <button className="primary" disabled={busy} onClick={refresh}>
          Listeyi yenile
        </button>
      </div>
      <div className="managerTabs" role="group" aria-label="DM ve arkadaşlık araçları">
        {([['cleanup', 'DM Mesaj Temizleyici'], ['relationships', 'Arkadaşlık / İstek Yöneticisi']] as const).map(([value, title]) => <button key={value} type="button" disabled={busy} aria-pressed={section === value} onClick={() => {
          if (section === value) return;
          setSection(value);
          setRelationshipGroup("friends");
          setSelected(new Set());
          setQuery("");
          setStatus("");
        }}>{title}</button>)}
      </div>
      {section === "cleanup" && <>
      <form className="dmIdLookup" onSubmit={event=>{event.preventDefault();void findById();}}>
        <h3>Discord ID ile temizle</h3>
        <p className="resourceHint">Arkadaşın olmayan, engellediğin veya listede görünmeyen bir kişinin kullanıcı ID’sini gir. Gerekirse DM kanalı açılır; geçmişi okuma ve silme onayı sonraki adımlardır.</p>
        <div className="fieldTools"><label className="hookInput">Discord kullanıcı ID’si<input aria-label="DM temizlenecek Discord kullanıcı ID’si" inputMode="numeric" autoComplete="off" maxLength={20} value={userId} disabled={busy} onChange={event=>setUserId(event.target.value)} placeholder="Örnek: 123456789012345678"/></label>
        <button type="submit" className="primary" disabled={busy||!userId.trim()}>{lookupBusy?"DM aranıyor…":"ID ile DM’yi bul"}</button>
        {lookupBusy&&<button type="button" className="textButton" onClick={()=>directControl.current?.abort()}>Aramayı durdur</button>}</div>
        {lookupStatus&&<p className="workspaceStatus" role="status">{lookupStatus}</p>}
      </form>
      </>}
      {section === "relationships" && <div className="managerTabs" role="group" aria-label="Arkadaşlık ve istekler">
        {relationshipGroups.map(([value, label]) => <button key={value} type="button" disabled={busy} aria-pressed={group === value} onClick={() => {
          if (group === value) return;
          setRelationshipGroup(value);
          setSelected(new Set());
          setQuery("");
          setStatus("");
        }}>{label}</button>)}
      </div>}
      {group === "friends" && <h3>Arkadaşlarından seç</h3>}
      <label className="search">
        <input
          placeholder="Kullanıcı adına göre ara"
          aria-label={section === "cleanup" ? "Arkadaş ara" : "Arkadaşlık ve istek ara"}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </label>
      {group === "friends" && <SelectionToolbar selected={selected} ids={visibleRows.map(r=>r.id)} onChange={setSelected} disabled={busy}/>}
      {loaded && !visibleRows.length && <div className="empty" role="status">
        <strong>{query ? "Aramana uygun kişi yok" : { friends: "Arkadaş listesi boş", requests: "Arkadaşlık isteği yok", blocked: "Engellenen kişi yok" }[group]}</strong>
        {query && <><p>Farklı bir kullanıcı adı veya kimlik dene.</p><button type="button" className="textButton" onClick={()=>setQuery("")}>Aramayı temizle</button></>}
        {!query && section === "cleanup" && <p>Kullanıcı ID’siyle de bir DM konuşması bulabilirsin.</p>}
      </div>}
      <div key={section + group} className={section === "relationships" ? "friendManagement" : undefined}>
        {group === "friends" && (section === "cleanup" ?
          <button className="primary" disabled={busy || !selected.size} onClick={() => setCleanFriends(rows.filter(r => r.type === 1 && selected.has(r.id)))}>Seçilen {selected.size} kişinin DM mesajlarını temizle</button> :
          <button className="primary" disabled={busy||!selected.size} onClick={async()=>{onBusy(true);try{const op=await accountOperation(client,actor,"friends-remove",[...selected]);op.after=()=>{setSelected(new Set());reloadAfter();};onOperation(op);}catch(e){setStatus(String(e));}finally{onBusy(false);}}}>Seçilen {selected.size} arkadaşlığı kaldırmayı incele</button>
        )}
        {group === "friends" && visibleRows.length > 0 && <div className="dmRecipients friendRecipients">
          {visibleRows.map(r => <FriendRow key={r.id} row={r} checked={selected.has(r.id)} disabled={busy} onToggle={toggleFriend}/>)}
        </div>}
        {selectedFriend && <div className="fieldTools">
              <strong><UserText>{selectedFriend.user.global_name || selectedFriend.user.username}</UserText></strong>
              <button
                className="textButton"
                disabled={busy}
                onClick={() =>
                  onOperation({
                    title: "Arkadaşlıktan çıkar",
                    detail: selectedFriend.user.username + " / " + selectedFriend.id,
                    run: async (signal) => {
                      const current = await client.get<Relationship[]>(
                        "/users/@me/relationships",
                      );
                      if (!Array.isArray(current))
                        throw Error("İlişki durumu doğrulanamadı.");
                      if (
                        !current.some(
                          (x) =>
                            x.id === selectedFriend.id &&
                            x.type === 1 &&
                            x.user?.id === selectedFriend.user.id,
                        )
                      )
                        throw Error(
                          "İlişki durumu değişti. Listeyi yenileyip tekrar incele.",
                        );
                      await client.removeRelationship(selectedFriend.id, signal);
                      return "Arkadaşlık kaldırıldı.";
                    },
                    after: () => {
                      setRows(old => old.filter(r => r.id !== selectedFriend.id));
                      setSelected(old => new Set([...old].filter(id => id !== selectedFriend.id)));
                    },
                  })
                }
              >
                Kaldırmayı incele
              </button>
              <button className="textButton" disabled={busy} onClick={() => setCleanFriends([selectedFriend])}>Mesajları sil</button>
              <button className="textButton" disabled={busy} onClick={() => change(selectedFriend, "block")}>Engellemeyi incele</button>
        </div>}
        {group !== "friends" && visibleRows.length > 0 && <div className="dmRecipients friendRecipients relationshipRecipients">
          {visibleRows.map(r => <FriendRow key={r.id} row={r} checked={false} disabled={busy} onToggle={toggleFriend} selectable={false}>
            {r.type !== 2 && (
              <button
                className="textButton"
                disabled={busy}
                onClick={() => change(r, "block")}
              >
                Engellemeyi incele
              </button>
            )}
            {r.type === 2 && (
              <button
                className="textButton"
                disabled={busy}
                onClick={() => change(r, "unblock")}
              >
                Engeli kaldırmayı incele
              </button>
            )}
            {r.type === 3 && (
              <button
                className="textButton"
                disabled={busy}
                onClick={() => change(r, "accept")}
              >
                Kabul etmeyi incele
              </button>
            )}
            {(r.type === 3 || r.type === 4) && (
              <button
                className="textButton"
                disabled={busy}
                onClick={() => change(r, "remove")}
              >
                {r.type === 3 ? "Reddetmeyi incele" : "İptal etmeyi incele"}
              </button>
            )}
          </FriendRow>)}
        </div>}
      </div>
      {!loaded && (
        <p className="resourceHint">
          Arkadaşların yükleniyor…
        </p>
      )}
      <p className="workspaceStatus" role="status">
        {status}
      </p>
    </section>
  );
}
