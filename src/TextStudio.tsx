import {useRef,useState} from 'react';
import {Copy, Check, Clock3, Palette} from 'lucide-react';
import {ansiBlock,plainAnsi,styleAnsi,timestampStyles,timestampTag,localDateTime,type AnsiChar,type AnsiStyle} from './text-tools';
import {getLocale} from './i18n/language';
import './new-tools.css';

const colors=[{code:31,name:'Kırmızı',hex:'#ef7272'},{code:32,name:'Yeşil',hex:'#7acb88'},{code:33,name:'Sarı',hex:'#ead66a'},{code:34,name:'Mavi',hex:'#80aaff'},{code:35,name:'Mor',hex:'#c590e2'},{code:36,name:'Turkuaz',hex:'#6bc9d1'},{code:37,name:'Beyaz',hex:'#e5e9ef'}];
const labels={t:'Kısa saat',T:'Uzun saat',d:'Kısa tarih',D:'Uzun tarih',f:'Tarih ve saat',F:'Tam tarih',R:'Göreceli zaman'};
export function TextStudio(){
  const [tab,setTab]=useState<'time'|'ansi'>('time'),[date,setDate]=useState(localDateTime),[chars,setChars]=useState<AnsiChar[]>(()=>plainAnsi('Discord için renkli bir duyuru hazırla.')),[status,setStatus]=useState(''),[copied,setCopied]=useState('');
  const input=useRef<HTMLTextAreaElement>(null),selection=useRef({start:0,end:0});
  const text=chars.map(c=>c.text).join(''),block=ansiBlock(chars);
  async function copy(value:string,key:string){try{await navigator.clipboard.writeText(value);setCopied(key);setStatus('Panoya kopyalandı.');}catch{setStatus('Kopyalanamadı. Kodu seçip Ctrl+C ile kopyalayabilirsin.');}}
  function apply(patch:AnsiStyle,clear=false){
    const {start,end}=selection.current;if(start===end){setStatus('Önce düzenleyicide biçimlendirmek istediğin metni seç.');return;}
    const from=Array.from(text.slice(0,start)).length,to=from+Array.from(text.slice(start,end)).length;
    setChars(old=>styleAnsi(old,from,to,patch,clear));setCopied('');setStatus('Seçili metnin biçimi güncellendi.');input.current?.focus();input.current?.setSelectionRange(start,end);
  }
  function edit(next:string){
    const old=Array.from(text),value=Array.from(next);let a=0,b=0;
    while(a<old.length&&a<value.length&&old[a]===value[a])a++;
    while(b<old.length-a&&b<value.length-a&&old[old.length-1-b]===value[value.length-1-b])b++;
    setChars([...chars.slice(0,a),...plainAnsi(value.slice(a,value.length-b).join('')),...(b?chars.slice(chars.length-b):[])]);setCopied('');
  }
  let valid=true;try{timestampTag(date);}catch{valid=false;}
  return <section className="textStudio"><div className="intro"><h1>Metin & Markdown Stüdyosu</h1><p>Discord zaman damgaları ve renkli ANSI metinleri hazırla.</p></div>
    <div className="managerTabs" role="group" aria-label="Metin araçları"><button aria-pressed={tab==='time'} onClick={()=>setTab('time')}><Clock3 size={16}/>Zaman damgası</button><button aria-pressed={tab==='ansi'} onClick={()=>setTab('ansi')}><Palette size={16}/>ANSI renk editörü</button></div>
    {tab==='time'?<section className="toolSection"><h2>Bir tarih ve saat seç</h2><label className="hookInput">Yerel tarih ve saat<input type="datetime-local" value={date} onChange={e=>{setDate(e.target.value);setCopied('');}}/></label><p className="resourceHint">Saat dilimi: {Intl.DateTimeFormat().resolvedOptions().timeZone}. Discord, zamanı her okuyucunun kendi saat diliminde gösterir.</p>
      {!valid&&<p role="alert">Geçerli bir tarih ve saat seç.</p>}
      {valid&&<><p>Önizleme: {new Date(date).toLocaleString(getLocale(),{dateStyle:'full',timeStyle:'short'})}</p><div className="timestampRows">{timestampStyles.map(style=><div className="resourceRow" key={style}><div><strong>{labels[style]}</strong><code translate="no">{timestampTag(date,style)}</code></div><button className="textButton" onClick={()=>copy(timestampTag(date,style),style)}>{copied===style?<Check size={15}/>:<Copy size={15}/>}Kopyala</button></div>)}</div><p className="resourceHint">Göreceli zaman Discord’da sürekli güncellenir.</p></>}
    </section>:<section className="toolSection"><h2>Metni seç, biçimini uygula</h2><div className="ansiPalette" role="group" aria-label="ANSI renk ve biçimleri">{colors.map(color=><button key={color.code} className="textButton" onMouseDown={e=>e.preventDefault()} onClick={()=>apply({color:color.code})}><i style={{background:color.hex}}/>{color.name}</button>)}<button className="textButton" onMouseDown={e=>e.preventDefault()} onClick={()=>apply({bold:true})}>Kalın</button><button className="textButton" onMouseDown={e=>e.preventDefault()} onClick={()=>apply({underline:true})}>Altı çizili</button><button className="textButton" onMouseDown={e=>e.preventDefault()} onClick={()=>apply({},true)}>Biçimi temizle</button></div>
      <label className="hookInput">Düzenlenecek metin<textarea ref={input} rows={6} maxLength={1800} value={text} onChange={e=>edit(e.target.value)} onSelect={e=>{selection.current={start:e.currentTarget.selectionStart,end:e.currentTarget.selectionEnd};}}/></label>
      <h3>Renk önizlemesi</h3><div className="ansiPreview" translate="no">{chars.map((c,i)=><span key={i} style={{color:colors.find(color=>color.code===c.color)?.hex,fontWeight:c.bold?700:400,textDecoration:c.underline?'underline':undefined}}>{c.text}</span>)}</div>
      <label className="hookInput">Discord’a yapıştırılacak kod<textarea className="jsonSource" translate="no" readOnly rows={5} value={block}/></label><div className="fieldTools"><button className="primary" disabled={block.length>2000||!text} onClick={()=>copy(block,'ansi')}><Copy size={16}/>ANSI kodunu kopyala</button><span>{block.length} / 2000 karakter</span></div>{block.length>2000&&<p role="alert">Biçim kodlarıyla birlikte 2000 karakter sınırı aşılıyor. Metni veya biçimleri azalt.</p>}<p className="resourceHint">Renk görünümü Discord istemcisine ve temasına göre değişebilir.</p>
    </section>}<p className="workspaceStatus" role="status">{status}</p></section>;
}
