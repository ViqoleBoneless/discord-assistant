import type {AuditArchive,BanArchive} from './guild-history.ts';
type Archive=AuditArchive|BanArchive;
let db:Promise<IDBDatabase>|undefined;
function database(){return db??=new Promise<IDBDatabase>((resolve,reject)=>{const open=indexedDB.open('discordasistan-admin-archives-v1',1);open.onupgradeneeded=()=>open.result.createObjectStore('archives');open.onsuccess=()=>resolve(open.result);open.onerror=()=>{db=undefined;reject(Error('Yönetim arşivi açılamadı.'));};});}
const key=(actor:string,guild:string,kind:'audit'|'bans')=>`${actor}:${guild}:${kind}`;
export async function readAdminArchive<T extends Archive>(actor:string,guild:string,kind:'audit'|'bans'):Promise<T|undefined>{const db=await database();return new Promise((resolve,reject)=>{const tx=db.transaction('archives'),request=tx.objectStore('archives').get(key(actor,guild,kind));request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(Error('Yönetim arşivi okunamadı.'));});}
export async function saveAdminArchive(archive:Archive){const db=await database();return new Promise<void>((resolve,reject)=>{const tx=db.transaction('archives','readwrite');tx.objectStore('archives').put(archive,key(archive.actor,archive.guild,archive.format==='discordasistan-audit'?'audit':'bans'));tx.oncomplete=()=>resolve();tx.onerror=()=>reject(Error('Yerel arşiv kaydedilemedi. Dışa aktararak bir kopya sakla.'));});}
