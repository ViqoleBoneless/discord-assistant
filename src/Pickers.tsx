import { UserText } from "./UserText";
import {useState, type ReactNode} from "react";
import {Search, ChevronDown, Check, Crown, Shield, Users} from "lucide-react";
import type {Guild, User} from "./discord";
import {searchMatch,selectVisible} from "./ui-utils";
import "./pickers.css";

export function Avatar({item,kind="guild"}:{item:Guild|User;kind?:"guild"|"user"}) {
  const [broken,setBroken]=useState("");
  const hash=kind==="guild"?(item as Guild).icon:(item as User).avatar;
  const name="name" in item?item.name:(item.global_name||item.username);
  const src=hash&&/^(a_)?[a-f0-9]{32}$/i.test(hash)&&/^[1-9]\d{0,19}$/.test(item.id)
    ? `https://cdn.discordapp.com/${kind==="guild"?"icons":"avatars"}/${item.id}/${hash}.png?size=64`:"";
  return <span className="entityAvatar" aria-hidden="true">{src&&broken!==src?<img src={src} alt="" loading="lazy" referrerPolicy="no-referrer" onError={()=>setBroken(src)}/>:<span>{Array.from(name||"?").slice(0,2).join("").toLocaleUpperCase("tr")}</span>}</span>;
}
export function GuildPicker({guilds,value,onChange,disabled=false,label="Sunucu",adminOnly=false,action}:{guilds:Guild[];value:string;onChange:(id:string)=>void;disabled?:boolean;label?:string;adminOnly?:boolean;action?:ReactNode}) {
  const [open,setOpen]=useState(false),[query,setQuery]=useState("");
  const chosen=guilds.find(g=>g.id===value);
  const allowed=guilds.filter(g=>!adminOnly||g.owner||g.permissions===undefined||(/^\d+$/.test(g.permissions)&&(BigInt(g.permissions)&8n)!==0n));
  const visible=allowed.filter(g=>searchMatch(g.name+" "+g.id,query));
  return (
    <div className="guildPicker">
      <span className="pickerLabel">{label}</span>
      <div className={action ? "pickerControlsWithAction" : undefined}>
        <div className="pickerAnchor">
          <button type="button" className="pickerTrigger" disabled={disabled}
            onClick={() => {setOpen(!open);setQuery("");}} aria-expanded={open && !disabled} aria-label={label+" seç"}>
            {chosen ? (
              <><Avatar item={chosen}/><span><UserText>{chosen.name}</UserText><small>{chosen.owner?"Sunucu sahibi":chosen.id}</small></span></>
            ) : (
              <><Users size={20}/><span>Bir sunucu seç</span></>
            )}
            <ChevronDown size={16}/>
          </button>
          {open && !disabled && (
            <div className="pickerPopover">
              <label className="pickerSearch">
                <Search size={16}/>
                <input autoFocus value={query} onChange={e=>setQuery(e.target.value)} placeholder="Sunucu adı veya kimliği ara" aria-label={label+" ara"}/>
              </label>
              <div className="pickerOptions">
                {visible.map(g => (
                  <button type="button" key={g.id} aria-pressed={g.id===value} onClick={() => {onChange(g.id);setOpen(false);}}>
                    <Avatar item={g}/>
                    <span><UserText>{g.name}</UserText><small>{g.owner?"Sunucu sahibi":g.id}</small></span>
                    {g.owner?<Crown size={14}/>:g.permissions&&/^\d+$/.test(g.permissions)&&(BigInt(g.permissions)&8n)!==0n?<Shield size={14}/>:null}
                    {g.id===value&&<Check size={15}/>}
                  </button>
                ))}
                {!visible.length && <p>Eşleşen sunucu bulunamadı.</p>}
              </div>
              <button type="button" className="pickerDismiss" onClick={()=>setOpen(false)}>Kapat</button>
            </div>
          )}
        </div>
        {action}
      </div>
    </div>
  );
}
export function SelectionToolbar({selected,ids,onChange,disabled=false}:{selected:Set<string>;ids:string[];onChange:(s:Set<string>)=>void;disabled?:boolean}) {
  return <div className="selectionToolbar"><span><b>{selected.size}</b> seçili <small>· {ids.length} görünür</small></span><div><button type="button" disabled={disabled||!ids.length} onClick={()=>onChange(selectVisible(selected,ids,"all"))}>Tümünü seç</button><button type="button" disabled={disabled||!ids.length} onClick={()=>onChange(selectVisible(selected,ids,"invert"))}>Tersini seç</button><button type="button" disabled={disabled||!selected.size} onClick={()=>onChange(new Set())}>Seçimi temizle</button></div></div>;
}
