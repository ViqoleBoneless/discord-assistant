import {DiscordClient,DiscordError,id,type User,type Member,type Role} from './discord.ts';
import {tableText} from './table-export.ts';
export type AuditEntry={id:string;action_type:number;user_id:string|null;target_id:string|null;reason?:string;changes?:unknown[];options?:unknown};
export type AuditArchive={format:'discordasistan-audit';version:1;guild:string;actor:string;captured:string;complete:boolean;entries:AuditEntry[];users:User[]};
export type BanRow={user:User;reason:string|null};
export type BanArchive={format:'discordasistan-bans';version:1;guild:string;actor:string;captured:string;complete:boolean;bans:BanRow[]};
export const actionNames:Record<number,string>={1:'Sunucu güncelleme',10:'Kanal oluşturma',11:'Kanal güncelleme',12:'Kanal silme',13:'Kanal izin oluşturma',14:'Kanal izin güncelleme',15:'Kanal izin silme',20:'Üye atma (Kick)',21:'Üye budama',22:'Yasaklama (Ban)',23:'Yasağı kaldırma',24:'Üye güncelleme',25:'Üye rol değişikliği',26:'Üye taşıma',27:'Bağlantı kesme',28:'Bot ekleme',30:'Rol oluşturma',31:'Rol güncelleme',32:'Rol silme',40:'Davet oluşturma',41:'Davet güncelleme',42:'Davet silme',50:'Webhook oluşturma',51:'Webhook güncelleme',52:'Webhook silme',60:'Emoji oluşturma',61:'Emoji güncelleme',62:'Emoji silme',72:'Mesaj silme',73:'Toplu mesaj silme',83:'Konu oluşturma',84:'Konu güncelleme',85:'Konu silme',130:'Soundboard oluşturma',131:'Soundboard güncelleme',132:'Soundboard silme'};
export const auditDate=(snowflake:string)=>new Date(Number((BigInt(id(snowflake))>>22n)+1420070400000n)).toISOString();
export const auditName=(action:number)=>actionNames[action]||'İşlem '+action;
export async function collectAudit(api:DiscordClient,guild:string,actor:string,signal:AbortSignal,progress:(n:number)=>void,previous?:AuditArchive):Promise<AuditArchive>{
  id(guild);id(actor);const rows=new Map<string,AuditEntry>(),users=new Map<string,User>();let before='',complete=false;
  if(previous?.guild===guild && previous.actor===actor){previous.entries.forEach(e=>rows.set(e.id,e));previous.users.forEach(u=>users.set(u.id,u));}
  for(let page=0;page<1000;page++){
    signal.throwIfAborted();const data=await api.auditPage<{audit_log_entries:AuditEntry[];users?:User[]}>(guild,before,signal);
    if(!Array.isArray(data.audit_log_entries)||data.audit_log_entries.length>100)throw Error('Denetim kaydı yanıtı geçersiz.');
    for(const user of data.users||[]) {id(user.id);users.set(user.id,user);}
    for(const e of data.audit_log_entries){id(e.id);if(!Number.isInteger(e.action_type)||e.user_id!==null&&e.user_id!==undefined&&!/^[1-9]\d{0,19}$/.test(e.user_id))throw Error('Denetim kaydı biçimi geçersiz.');rows.set(e.id,e);}
    progress(rows.size);if(data.audit_log_entries.length<100){complete=true;break;}
    const next=data.audit_log_entries.reduce((min,e)=>BigInt(e.id)<BigInt(min)?e.id:min,data.audit_log_entries[0].id);
    if(before&&BigInt(next)>=BigInt(before))throw Error('Denetim kaydı sayfalaması ilerlemiyor.');before=next;
  }
  signal.throwIfAborted();return {format:'discordasistan-audit',version:1,guild,actor,captured:new Date().toISOString(),complete,entries:[...rows.values()].sort((a,b)=>BigInt(a.id)>BigInt(b.id)?-1:1),users:[...users.values()]};
}
export async function collectBans(api:DiscordClient,guild:string,actor:string,signal:AbortSignal,progress:(n:number)=>void):Promise<BanArchive>{
  id(guild);id(actor);const bans=new Map<string,BanRow>();let after='',complete=false;
  for(let page=0;page<100;page++){
    signal.throwIfAborted();const rows=await api.bansPage<BanRow[]>(guild,after,signal);
    if(!Array.isArray(rows)||rows.length>1000)throw Error('Ban listesi yanıtı geçersiz.');
    for(const row of rows){id(row.user?.id);if(typeof row.user.username!=='string'||row.reason!==null&&typeof row.reason!=='string')throw Error('Ban kaydı biçimi geçersiz.');bans.set(row.user.id,row);}
    progress(bans.size);if(rows.length<1000){complete=true;break;}
    const next=rows.reduce((max,row)=>BigInt(row.user.id)>BigInt(max)?row.user.id:max,rows[0].user.id);
    if(after&&BigInt(next)<=BigInt(after))throw Error('Ban listesi sayfalaması ilerlemiyor.');after=next;
  }
  signal.throwIfAborted();return {format:'discordasistan-bans',version:1,guild,actor,captured:new Date().toISOString(),complete,bans:[...bans.values()]};
}
export function filterAudit(archive:AuditArchive,filter:{action?:string;actor?:string;target?:string;from?:string;to?:string;query?:string}){
  const users=new Map(archive.users.map(u=>[u.id,u]));
  return archive.entries.filter(e=>{
    const date=auditDate(e.id).slice(0,10),user=users.get(e.user_id||''),text=[e.reason,user?.username,e.user_id,e.target_id,JSON.stringify(e.changes)].join(' ').toLocaleLowerCase('tr');
    return (!filter.action||e.action_type===Number(filter.action))&&(!filter.actor||e.user_id===filter.actor)&&(!filter.target||String(e.target_id||'').includes(filter.target))&&(!filter.from||date>=filter.from)&&(!filter.to||date<=filter.to)&&(!filter.query||text.includes(filter.query.toLocaleLowerCase('tr')));
  });
}
export function auditTable(archive:AuditArchive,entries:AuditEntry[]){const users=new Map(archive.users.map(u=>[u.id,u]));return entries.map(e=>[e.id,auditDate(e.id),e.action_type,auditName(e.action_type),e.user_id,users.get(e.user_id||'')?.username||'',e.target_id,e.reason||'',JSON.stringify(e.changes||[])]);}
export const auditColumns=['ID','UTC tarih','İşlem kodu','İşlem','Yetkili ID','Yetkili','Hedef ID','Sebep','Değişiklikler'];
const escapeHtml=(value:unknown)=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));
export function auditHtml(archive:AuditArchive,entries:AuditEntry[]){return '<!doctype html><html lang="tr"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'"><title>Discord denetim raporu</title><style>body{font:14px system-ui;margin:24px;color:#20242c}table{border-collapse:collapse;width:100%}td,th{text-align:left;vertical-align:top;border:1px solid #bbb;padding:8px;white-space:pre-wrap;overflow-wrap:anywhere}h1{font-size:24px}</style><h1>Denetim kaydı arşivi</h1><p>Sunucu '+escapeHtml(archive.guild)+' · '+entries.length+' kayıt · '+escapeHtml(archive.captured)+' · '+(archive.complete?'API taraması tamamlandı':'Eksik kapsam')+'</p><table><thead><tr>'+auditColumns.map(c=>'<th>'+escapeHtml(c)+'</th>').join('')+'</tr></thead><tbody>'+auditTable(archive,entries).map(row=>'<tr>'+row.map(c=>'<td>'+escapeHtml(c)+'</td>').join('')+'</tr>').join('')+'</tbody></table></html>';}
export function parseCsv(raw:string):string[][]{
  const out:string[][]=[];let row:string[]=[],value='',quoted=false;
  const input=raw.replace(/^\uFEFF/,'');
  for(let i=0;i<input.length;i++){const c=input[i];if(c==='"'){if(quoted&&input[i+1]==='"'){value+='"';i++;}else if(!quoted&&value)throw Error('CSV tırnak biçimi geçersiz.');else quoted=!quoted;}else if(!quoted&&(c===','||c==='\n'||c==='\r')){row.push(value);value='';if(c!==','){if(c==='\r'&&input[i+1]==='\n')i++;if(row.some(Boolean))out.push(row);row=[];}}else value+=c;}
  if(quoted)throw Error('CSV içinde kapanmayan tırnak var.');row.push(value);if(row.some(Boolean))out.push(row);return out;
}
export function parseBanImport(raw:string,format:'json'|'csv'):BanRow[]{
  if(raw.length>8*1024*1024)throw Error('Ban dosyası en fazla 8 MiB olabilir.');let values:any[];
  if(format==='json'){const data=JSON.parse(raw.replace(/^\uFEFF/,''));values=Array.isArray(data)?data:data.bans;if(!Array.isArray(values))throw Error('JSON içinde bans listesi bekleniyor.');}
  else{const [head,...rows]=parseCsv(raw);if(!head)throw Error('CSV boş.');const normalized=head.map(h=>h.toLowerCase().replace(/[ _]/g,'')),uid=normalized.findIndex(h=>['userid','kullanıcıid','id'].includes(h)),username=normalized.findIndex(h=>['username','kullanıcıadı'].includes(h)),reason=normalized.findIndex(h=>['reason','bansebebi','sebep'].includes(h));if(uid<0)throw Error('CSV içinde user_id sütunu gerekli.');values=rows.map(r=>({user:{id:r[uid],username:username>=0?r[username]:r[uid]},reason:reason>=0?r[reason]:null}));}
  if(values.length>10000)throw Error('Bir aktarımda en fazla 10.000 ban kaydı kullanılabilir.');const unique=new Map<string,BanRow>();
  for(const value of values){const user=value.user||{id:value.user_id||value.id,username:value.username||value.user_id||value.id};id(user.id);if(typeof user.username!=='string'||user.username.length>128||value.reason!==null&&value.reason!==undefined&&typeof value.reason!=='string'||(value.reason?.length||0)>512)throw Error('Ban kimliği, kullanıcı adı veya sebebi geçersiz.');unique.set(user.id,{user:{id:user.id,username:user.username},reason:value.reason||null});}return [...unique.values()];
}
export const bansCsv=(bans:BanRow[])=>tableText(['user_id','username','reason'],bans.map(b=>[b.user.id,b.user.username,b.reason]),'csv');
type BanContext={owner:string;roles:Role[];member:Member;highest:number};
async function banContext(api:DiscordClient,guild:string,actor:string):Promise<BanContext>{
  const info=await api.get<{id:string;owner_id:string}>('/guilds/'+id(guild));if(info.id!==guild)throw Error('Hedef sunucu kimliği eşleşmiyor.');
  const roles=await api.get<Role[]>('/guilds/'+guild+'/roles'),member=await api.get<Member>('/guilds/'+guild+'/members/'+id(actor));
  if(!Array.isArray(roles)||member.user.id!==actor)throw Error('Hedef yetkiler doğrulanamadı.');
  let permissions=0n;for(const r of roles.filter(r=>r.id===guild||member.roles.includes(r.id)))permissions|=BigInt(r.permissions);
  if(actor!==info.owner_id&&!(permissions&8n)&&!(permissions&4n))throw Error('Hedef sunucuda Üyeleri Yasakla yetkisi gerekli.');
  return {owner:info.owner_id,roles,member,highest:Math.max(0,...roles.filter(r=>member.roles.includes(r.id)).map(r=>r.position))};
}
async function checkBanTarget(api:DiscordClient,guild:string,actor:string,user:string,ctx:BanContext){
  if(user===actor||user===ctx.owner)throw Error('Kendi hesabın veya hedef sunucu sahibi ban aktarımına alınamaz.');
  if(actor===ctx.owner)return;
  try{const m=await api.get<Member>('/guilds/'+guild+'/members/'+user);if(m.user.id!==user)throw Error('Üye kimliği eşleşmiyor.');if(ctx.roles.some(r=>m.roles.includes(r.id)&&r.position>=ctx.highest))throw Error('Hedef üyenin rolü senin rolünle aynı veya daha yüksek: '+user);}
  catch(e){if(!(e instanceof DiscordError&&e.status===404))throw e;}
}
export type BanPlan={guild:string;actor:string;pending:BanRow[];existing:number};
export async function planBans(api:DiscordClient,guild:string,actor:string,bans:BanRow[],signal:AbortSignal):Promise<BanPlan>{
  const ctx=await banContext(api,guild,actor),existing=await collectBans(api,guild,actor,signal,()=>{});if(!existing.complete)throw Error('Hedef ban listesi eksik; aktarım hazırlanmadı.');
  const ids=new Set(existing.bans.map(b=>b.user.id)),pending=bans.filter(b=>!ids.has(b.user.id));
  if(pending.length>10000)throw Error('Bir aktarımda en fazla 10.000 ban kullanılabilir.');
  for(const row of pending){signal.throwIfAborted();await checkBanTarget(api,guild,actor,id(row.user.id),ctx);}
  return {guild,actor,pending:structuredClone(pending),existing:bans.length-pending.length};
}
export async function applyBans(api:DiscordClient,plan:BanPlan,signal:AbortSignal,progress:(user:string,state:string)=>void){
  let done=0;try{const ctx=await banContext(api,plan.guild,plan.actor);
    for(const row of plan.pending){signal.throwIfAborted();await checkBanTarget(api,plan.guild,plan.actor,row.user.id,ctx);const exists=await api.guildBan(plan.guild,row.user.id,signal);
      if(exists){progress(row.user.id,'Zaten yasaklı');continue;}
      await api.createBan(plan.guild,row.user.id,row.reason||'DiscordAsistan ban listesi aktarımı',signal);done++;progress(row.user.id,'Ban doğrulandı');
      if(done<plan.pending.length)await new Promise<void>((resolve,reject)=>{const abort=()=>{clearTimeout(timer);reject(new DOMException('Durduruldu','AbortError'));};const timer=setTimeout(()=>{signal.removeEventListener('abort',abort);resolve();},1100);signal.addEventListener('abort',abort,{once:true});});
    }return `${done} yeni ban doğrulandı. Mevcut banlar ve mesajlar korundu.`;
  }catch(e){throw Error(done+' ban doğrulandı; sıra durduruldu. '+String(e));}
}
