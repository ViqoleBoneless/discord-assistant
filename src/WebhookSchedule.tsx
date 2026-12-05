import {useEffect,useState} from 'react';
import {invoke,isTauri} from '@tauri-apps/api/core';
import {OperationDialog,type Operation} from './OperationDialog';
import type {Draft} from './webhook';
import {UserText} from './UserText';
import {localDateTime} from './text-tools';
import {scheduleRequest,scheduleState} from './schedule-tools';
import './new-tools.css';
type Scheduled={id:string;title:string;due:number;webhook:string;state:string;detail:string;message?:string};
export function WebhookSchedule({draft,disabled=false}:{draft:Draft;disabled?:boolean}){
  const [address,setAddress]=useState(''),[title,setTitle]=useState('Duyuru'),[due,setDue]=useState(()=>localDateTime(new Date(Date.now()+5*60000))),[rows,setRows]=useState<Scheduled[]>([]),[status,setStatus]=useState(''),[busy,setBusy]=useState(false),[operation,setOperation]=useState<Operation|null>(null);
  async function refresh(){try{setRows(await invoke<Scheduled[]>('schedule_list'));}catch(e){setStatus(String(e));}}
  useEffect(()=>{if(!isTauri())return;let live=true;const load=()=>void invoke<Scheduled[]>('schedule_list').then(data=>{if(live)setRows(data);}).catch(e=>{if(live)setStatus(String(e));});load();const timer=setInterval(load,15000);return()=>{live=false;clearInterval(timer);};},[]);
  function prepare(){try{
    if(disabled)throw Error('Önce yukarıdaki taslağın JSON değişikliklerini uygula ve hatalarını düzelt.');
    const request=scheduleRequest(title,due,address,draft),date=new Date(request.due);
    setOperation({title:'Duyuruyu zamanla',detail:request.title+' · '+date.toLocaleString()+' ('+Intl.DateTimeFormat().resolvedOptions().timeZone+') · UTC '+date.toISOString()+' · Webhook '+request.address.split('/')[6]?.split('?')[0]+' · '+(request.payload.content||'')+' · '+(request.payload.embeds||[]).map(e=>[e.title,e.description].filter(Boolean).join(': ')).join(' / ')+'. Bilgisayar ve Windows oturumu açık olmalı. Etiket bildirimleri kapalı.',run:async()=>{const job=await invoke<Scheduled>('schedule_create',{request});await refresh();setAddress('');return 'Windows görevi oluşturuldu: '+job.title+' · '+date.toLocaleString();}});
  }catch(e){setStatus(String(e));}}
  function cancel(row:Scheduled){setOperation({title:'Zamanlanmış duyuruyu iptal et',detail:row.title+' · '+new Date(row.due).toLocaleString()+' · Webhook '+row.webhook,run:async()=>{await invoke('schedule_cancel',{id:row.id});await refresh();return 'Duyuru zamanlaması iptal edildi.';}});}
  const desktop=isTauri();
  return <section className="webhookSchedule settingsSection"><h2>Zamanlanmış duyurular</h2><p className="resourceHint">Yukarıdaki metin ve embed taslağının bir kopyası seçtiğin saatte gönderilir. Sonraki taslak değişiklikleri bu kaydı değiştirmez. Webhook adresi Windows kullanıcı hesabına bağlı şifrelemeyle saklanır.</p><p className="resourceHint">Uygulama ve Discord kapalı olabilir. Bilgisayar açık, Windows oturumu açık ve internet erişilebilir olmalı. Uyku ve kapalı bilgisayarda çalışmaz. En fazla 5 dakika gecikme kabul edilir; daha geç duyurular gönderilmez. Belirsiz teslimler otomatik tekrarlanmaz. Etiket bildirimleri kapalıdır.</p>
    {!desktop&&<p role="status">Zamanlama Windows EXE sürümünde kullanılabilir.</p>}
    <div className="scheduleFields"><label className="hookInput">Zamanlama adı<input maxLength={120} value={title} disabled={busy||!desktop} onChange={e=>setTitle(e.target.value)}/></label><label className="hookInput">Gönderim zamanı · {Intl.DateTimeFormat().resolvedOptions().timeZone}<input type="datetime-local" value={due} disabled={busy||!desktop} onChange={e=>setDue(e.target.value)}/></label><label className="hookInput">Webhook adresi<input type="password" autoComplete="off" spellCheck={false} value={address} disabled={busy||!desktop} onChange={e=>setAddress(e.target.value)}/></label></div>
    <div className="fieldTools"><button className="primary" disabled={busy||disabled||!desktop||!address} onClick={prepare}>Zamanlamayı incele</button><button className="textButton" disabled={busy||!desktop} onClick={()=>void refresh()}>Zamanlamaları yenile</button></div><p className="workspaceStatus" role="status">{status}</p>
    <div className="scheduleRows">{rows.map(row=><article key={row.id}><strong><UserText>{row.title}</UserText></strong><small>{row.due?new Date(row.due).toLocaleString():''} · Webhook {row.webhook}</small><p>{scheduleState[row.state]||row.state}</p><p className="resourceHint">{row.detail}{row.message&&' · Mesaj kimliği: '+row.message}</p>{row.state==='scheduled'&&<button className="textButton" disabled={busy} onClick={()=>cancel(row)}>Zamanlamayı iptal et</button>}</article>)}</div>
    <OperationDialog operation={operation} onClose={()=>setOperation(null)} onBusy={setBusy} onJob={j=>setStatus(j.message)} route={{page:'Webhook Studio'}}/>
  </section>;
}
