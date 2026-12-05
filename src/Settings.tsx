import {useEffect,useState,useRef} from "react";
import {Sun,Moon,Monitor,Search,ArrowUpRight} from "lucide-react";
import {searchMatch} from "./ui-utils";
import {translate} from "./i18n/translate";
import {useContext} from "react";
import {LanguageContext} from "./i18n/react";
import {toolDescriptions,toolLabel} from "./tool-directory";
import {ArchiveStorage} from "./ArchiveTools";
import {Maintenance} from "./Maintenance";
import {UpdateSettings} from "./UpdateCenter";
type Preferences={theme:"light"|"dark"|"system";motion:boolean};
const key="discordasistan.preferences.v2";
export function loadPreferences():Preferences{try{const p=JSON.parse(localStorage.getItem(key)||"{}");return{theme:["light","dark","system"].includes(p.theme)?p.theme:"light",motion:p.motion!==false};}catch{return{theme:"light",motion:true}}}
export function usePreferences(){const [preferences,setPreferences]=useState(loadPreferences);useEffect(()=>{const media=matchMedia("(prefers-color-scheme: dark)");const apply=()=>{document.documentElement.dataset.theme=preferences.theme==="system"?(media.matches?"dark":"light"):preferences.theme;document.documentElement.dataset.motion=preferences.motion?"full":"reduced";};apply();media.addEventListener("change",apply);try{localStorage.setItem(key,JSON.stringify(preferences));}catch{}return()=>media.removeEventListener("change",apply);},[preferences]);return{preferences,setPreferences};}
export function Settings({value,onChange}:{value:Preferences;onChange:(p:Preferences)=>void}){return <section className="settingsStudio"><div className="intro"><h1>Ayarlar</h1><p>Çalışma alanını kendine göre düzenle.</p></div><section className="settingsSection"><h2>Görünüm</h2><p>Gözlerine ve çalışma ortamına uygun bir görünüm seç.</p><div className="themeChoices">{[{id:"light",title:"Studio",text:"Sıcak ve aydınlık",Icon:Sun},{id:"dark",title:"Gece",text:"Düşük ışık için",Icon:Moon},{id:"system",title:"Windows ile eşle",text:"Sistem tercihini izle",Icon:Monitor}].map(({id,title,text,Icon})=><button key={id} aria-pressed={value.theme===id} onClick={()=>onChange({...value,theme:id as Preferences["theme"]})}><Icon/><strong>{title}</strong><small>{text}</small></button>)}</div><label className="checkLabel"><input type="checkbox" checked={value.motion} onChange={e=>onChange({...value,motion:e.target.checked})}/>Arayüz animasyonlarını kullan</label><p className="resourceHint">Windows hareketi azalt tercihi her zaman dikkate alınır.</p></section><section className="settingsSection"><h2>Klavye kısayolları</h2><div className="settingsShortcuts"><p><kbd>Ctrl K</kbd> Araç bul ve aç</p><p><kbd>Ctrl F</kbd> Arşivlerde ara</p><p><kbd>Esc</kbd> Açık aramayı kapat</p></div></section><section className="settingsSection"><h2>Hesaplar</h2><p className="resourceHint">Hesap değiştir / Çıkış yap ile giriş ekranına dön. Kayıtlı hesaplarını aynı ekrandan yönetebilirsin. API anahtarları ilgili araçta girilir.</p></section><UpdateSettings/><ArchiveStorage/><Maintenance/></section>}
export function CommandPalette({open,onClose,pages,onNavigate}:{open:boolean;onClose:()=>void;pages:readonly string[];onNavigate:(page:string)=>void}) {
  const language=useContext(LanguageContext);
  const dialog=useRef<HTMLDialogElement>(null),input=useRef<HTMLInputElement>(null);
  const [query,setQuery]=useState(""),[active,setActive]=useState(0);
  const matches=pages.filter(p=>searchMatch(p+" "+toolLabel(p)+" "+(toolDescriptions[p]||"")+" "+translate(toolLabel(p),language)+" "+translate(p,language)+" "+translate(toolDescriptions[p]||"",language),query));
  useEffect(()=>{
    if(open){setQuery("");setActive(0);dialog.current?.showModal();input.current?.focus();}
    else dialog.current?.close();
  },[open]);
  useEffect(()=>{dialog.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({block:"nearest"});},[active,query,open]);
  function choose(index:number){if(matches[index]){onNavigate(matches[index]);onClose();}}
  return <dialog aria-label="Araç bul" className="commandPalette" ref={dialog} onCancel={onClose} onClick={e=>{if(e.target===dialog.current)onClose();}}>
    <label><Search size={20}/><input ref={input} value={query} onChange={e=>{setQuery(e.target.value);setActive(0);}} placeholder="Gitmek istediğin aracı yaz…" aria-label="Araç bul" role="combobox" aria-expanded={open} aria-controls="tool-results" aria-autocomplete="list" aria-activedescendant={matches.length?`tool-result-${active}`:undefined} onKeyDown={e=>{
      if(e.key==="ArrowDown"||e.key==="ArrowUp"){
        e.preventDefault();if(matches.length)setActive(i=>(i+(e.key==="ArrowDown"?1:-1)+matches.length)%matches.length);
      }else if(e.key==="Enter"){e.preventDefault();choose(active);}
    }}/><kbd>Esc</kbd></label>
    <div id="tool-results" role="listbox" aria-label="Araçlar">{matches.map((p,i)=><button role="option" aria-label={translate(toolLabel(p),language)} aria-selected={i===active} id={`tool-result-${i}`} key={p} onClick={()=>choose(i)}><span>{toolLabel(p)}<small>{toolDescriptions[p]}</small></span><ArrowUpRight size={16}/></button>)}{!matches.length&&<p role="status">Eşleşen araç bulunamadı. Bir araç adı veya yapmak istediğin işlemi yaz.</p>}</div>
    <small>↑ ↓ ile seç · Enter ile aç · Esc ile kapat</small>
  </dialog>;
}
