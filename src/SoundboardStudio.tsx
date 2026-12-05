import {useEffect,useRef,useState} from 'react';
import type {DiscordClient,Guild,Member,Role} from './discord';
import {id} from './discord';
import {GuildPicker,SelectionToolbar} from './Pickers';
import {UserText} from './UserText';
import type {Operation} from './OperationDialog';
import {canUploadSound,readSound,trimSound,uploadSounds,type SoundUpload} from './soundboard';
import {taskControls} from './task-control';
import './new-tools.css';

type Sound={sound_id:string;name:string;volume:number;available?:boolean};
async function soundList(client:DiscordClient,guild:string){
  const data=await client.get<{items:Sound[]}>('/guilds/'+id(guild)+'/soundboard-sounds');
  if(!Array.isArray(data.items)||data.items.length>1000)throw Error('Ses listesi geçersiz.');
  return data.items.map(s=>{id(s.sound_id);if(typeof s.name!=='string'||!Number.isFinite(s.volume)||s.volume<0||s.volume>1)throw Error('Ses kaydı geçersiz.');return s;});
}
async function checkDestination(client:DiscordClient,guild:string,actor:string,names:string[]){
  const info=await client.get<{id:string;owner_id:string}>('/guilds/'+id(guild));
  if(info.id!==guild)throw Error('Hedef sunucu doğrulanamadı.');
  if(actor!==info.owner_id){
    const roles=await client.get<Role[]>('/guilds/'+guild+'/roles'),member=await client.get<Member>('/guilds/'+guild+'/members/'+id(actor));
    if(member.user.id!==actor)throw Error('Hedef üyelik doğrulanamadı.');
    let permissions=0n;for(const role of roles.filter(r=>r.id===guild||member.roles.includes(r.id)))permissions|=BigInt(role.permissions);
    if(!(permissions&8n)&&!(permissions&(1n<<43n)))throw Error('Hedefte Sunucu İfadeleri Oluştur yetkisi gerekli.');
  }
  const current=await soundList(client,guild),used=new Set(current.map(s=>s.name.toLocaleLowerCase('tr')));
  for(const name of names){const key=name.trim().toLocaleLowerCase('tr');if(used.has(key))throw Error('Hedefte aynı adlı ses var: '+name+'. Yerel yüklemede adı değiştirebilirsin.');used.add(key);}
}
async function decode(bytes:ArrayBuffer){const context=new AudioContext();try{return await context.decodeAudioData(bytes);}finally{await context.close();}}

export function SoundboardStudio({client,actor,guilds,busy,onBusy,onOperation}:{client:DiscordClient;actor:string;guilds:Guild[];busy:boolean;onBusy:(b:boolean)=>void;onOperation:(op:Operation)=>void}){
  const [guild,setGuild]=useState(guilds[0]?.id||''),[target,setTarget]=useState(''),[sounds,setSounds]=useState<Sound[]>([]),[selected,setSelected]=useState(new Set<string>()),[status,setStatus]=useState(''),[working,setWorking]=useState(false),[preview,setPreview]=useState(''),[buffer,setBuffer]=useState<AudioBuffer>(),[name,setName]=useState('yeni_ses'),[start,setStart]=useState(0),[end,setEnd]=useState(5),[draft,setDraft]=useState<SoundUpload>(),[volume,setVolume]=useState(1);
  const destinations=guilds.filter(g=>canUploadSound(g,actor));
  useEffect(()=>{if(target&&!destinations.some(g=>g.id===target))setTarget('');},[guilds,actor,target]);
  const stop=useRef<AbortController|null>(null),mounted=useRef(true),url=useRef(''),file=useRef<HTMLInputElement>(null);
  useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;stop.current?.abort();if(url.current)URL.revokeObjectURL(url.current);};},[]);
  async function work(title:string,run:(signal:AbortSignal)=>Promise<void>){if(busy||stop.current)return;const c=new AbortController();stop.current=c;onBusy(true);setWorking(true);setStatus('');const release=taskControls.begin({key:crypto.randomUUID(),title,detail:guild,route:{page:'Discord',view:'Sunucu medyası'},stop:()=>c.abort()});try{await run(c.signal);}catch(e){if(mounted.current)setStatus(c.signal.aborted?'İşlem durduruldu.':String(e));}finally{release();stop.current=null;onBusy(false);if(mounted.current)setWorking(false);}}
  function show(sound:SoundUpload){if(url.current)URL.revokeObjectURL(url.current);url.current=URL.createObjectURL(new Blob([new Uint8Array(sound.bytes)],{type:sound.mime}));setPreview(url.current);}
  async function load(){await work('Soundboard listesini çek',async signal=>{const rows=await soundList(client,guild);signal.throwIfAborted();setSounds(rows);setSelected(new Set());setStatus(rows.length+' soundboard sesi bulundu.');});}
  async function listen(sound:Sound){await work('Ses önizlemesini hazırla',async signal=>{const audio=await readSound(sound.sound_id,sound.name,sound.volume,signal);signal.throwIfAborted();show(audio);setStatus('Önizleme: '+sound.name);});}
  async function openLocal(source?:File){if(!source)return;await work('Yerel sesi aç',async signal=>{if(source.size>32*1024*1024)throw Error('Yerel ses en fazla 32 MiB olabilir.');if(!/\.(mp3|wav)$/i.test(source.name))throw Error('MP3 veya WAV dosyası seç.');const decoded=await decode(await source.arrayBuffer());signal.throwIfAborted();if(decoded.duration>600)throw Error('En fazla 10 dakikalık bir kaynak ses seç.');setBuffer(decoded);setDraft(undefined);setStart(0);setEnd(Math.min(5,decoded.duration));setName(source.name.replace(/\.[^.]+$/,'').slice(0,32).padEnd(2,'_'));setStatus(decoded.duration.toFixed(2)+' saniyelik kaynak açıldı. Başlangıç ve bitişi seç.');});}
  async function trim(){await work('Ses parçasını hazırla',async signal=>{if(!buffer)throw Error('Önce ses dosyası seç.');const sound=await trimSound(buffer,start,end);signal.throwIfAborted();setDraft(sound);show(sound);setStatus(sound.duration.toFixed(2)+' saniye · '+Math.ceil(sound.bytes.length/1024)+' KB MP3 hazır.');});}
  async function review(local:boolean){await work('Ses aktarımını hazırla',async signal=>{
    if(!target||!local&&target===guild)throw Error('Farklı bir hedef sunucu seç.');
    const uploads:SoundUpload[]=[];
    if(local){if(!draft)throw Error('Önce ses parçasını hazırla.');uploads.push({...draft,name:name.trim(),volume});}
    else for(const sound of sounds.filter(s=>selected.has(s.sound_id))){if(sound.available===false)throw Error('Ses kullanılamıyor: '+sound.name);const upload=await readSound(sound.sound_id,sound.name,sound.volume,signal),decoded=await decode(new Uint8Array(upload.bytes).buffer);upload.duration=decoded.duration;if(upload.duration>5.2)throw Error('Kaynak ses 5,2 saniye sınırını aşıyor: '+sound.name);uploads.push(upload);setStatus(uploads.length+' ses hazırlandı…');}
    if(!uploads.length)throw Error('Aktarılacak sesleri seç.');
    if(uploads.some(s=>s.name.length<2||s.name.length>32))throw Error('Ses adı 2–32 karakter olmalı.');
    const destination=target;await checkDestination(client,destination,actor,uploads.map(s=>s.name));signal.throwIfAborted();
    onOperation({title:local?'Soundboard sesi yükle':'Soundboard seslerini aktar',stoppable:true,detail:(guilds.find(g=>g.id===destination)?.name||destination)+' / '+destination+' · '+uploads.length+' ses: '+uploads.map(s=>s.name+' ('+s.duration.toFixed(2)+' sn)').join(', ')+'. Mevcut sesler değiştirilmez.',run:async signal=>{await checkDestination(client,destination,actor,uploads.map(s=>s.name));signal.throwIfAborted();return uploadSounds(client,destination,uploads,signal,n=>setStatus('Yüklendi: '+n));}});
  });}
  return <section className="soundboardStudio"><h2>Soundboard yöneticisi</h2><p className="resourceHint">Sunucu seslerini dinle ve başka sunucuya aktar. MP3 / WAV dosyasından en fazla 5 saniyelik, 512 KB altında MP3 hazırla.</p>
    <GuildPicker guilds={guilds} value={guild} disabled={busy} onChange={value=>{setGuild(value);setSounds([]);setSelected(new Set());}} label="Kaynak sunucu"/>
    <div className="fieldTools"><button className="primary" disabled={busy||!guild} onClick={()=>void load()}>Sesleri listele</button>{working&&<button className="textButton" onClick={()=>stop.current?.abort()}>Durdur</button>}</div>
    {sounds.length>0&&<><SelectionToolbar ids={sounds.map(s=>s.sound_id)} selected={selected} onChange={setSelected} disabled={busy}/><div className="dmRecipients">{sounds.map(sound=><div className="entityRow" key={sound.sound_id}><input type="checkbox" aria-label={sound.name} checked={selected.has(sound.sound_id)} disabled={busy||sound.available===false} onChange={()=>setSelected(old=>{const n=new Set(old);n.has(sound.sound_id)?n.delete(sound.sound_id):n.add(sound.sound_id);return n;})}/><span><strong><UserText>{sound.name}</UserText></strong><small>{sound.sound_id}{sound.available===false?' · Kullanılamıyor':''}</small></span><button className="textButton" disabled={busy} onClick={()=>void listen(sound)}>Dinle</button></div>)}</div></>}
    <div className="toolSection"><h3>Yerel ses dosyası</h3><button className="textButton" disabled={busy} onClick={()=>file.current?.click()}>MP3 / WAV seç</button><input ref={file} hidden type="file" accept=".mp3,.wav,audio/mpeg,audio/wav" onChange={e=>{const f=e.target.files?.[0];e.target.value='';void openLocal(f);}}/>
    {buffer&&<><p>Kaynak süre: {buffer.duration.toFixed(2)} saniye</p><div className="soundTrimControls"><label className="hookInput">Başlangıç (saniye)<input type="number" min="0" max={buffer.duration} step="0.01" value={start} disabled={busy} onChange={e=>{setStart(e.target.valueAsNumber);setDraft(undefined);}}/></label><label className="hookInput">Bitiş (saniye)<input type="number" min="0" max={buffer.duration} step="0.01" value={end} disabled={busy} onChange={e=>{setEnd(e.target.valueAsNumber);setDraft(undefined);}}/></label><label className="hookInput">Ses adı<input maxLength={32} value={name} disabled={busy} onChange={e=>setName(e.target.value)}/></label><label className="hookInput">Ses düzeyi · {Math.round(volume*100)}%<input type="range" min="0" max="1" step="0.01" value={volume} disabled={busy} onChange={e=>setVolume(Number(e.target.value))}/></label></div><button className="textButton" disabled={busy} onClick={()=>void trim()}>Parçayı hazırla ve önizle</button></>}
    {preview&&<div className="soundPreview"><audio controls src={preview} preload="metadata"/></div>}</div>
    <GuildPicker guilds={destinations} value={target} onChange={setTarget} disabled={busy} label="Seslerin yükleneceği hedef sunucu"/>
    <div className="fieldTools"><button className="primary" disabled={busy||!target||target===guild||!selected.size} onClick={()=>void review(false)}>Seçili sesleri aktarmayı incele · {selected.size}</button><button className="textButton" disabled={busy||!target||!draft} onClick={()=>void review(true)}>Yerel sesi yüklemeyi incele</button></div>
    <p className="workspaceStatus" role="status">{status}</p>
  </section>;
}
