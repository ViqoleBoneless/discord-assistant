import {targetFrom} from './delivery.ts';
import {validate,type Draft} from './webhook.ts';
export function scheduleRequest(title:string,local:string,address:string,draft:Draft,now=Date.now()){
  const due=new Date(local).getTime();
  if(!Number.isFinite(due)||due<now+30000||due>now+366*86400000)throw Error('Zamanı en az 30 saniye, en fazla 1 yıl sonrası olarak seç.');
  title=title.trim();if(!title||Array.from(title).length>120||/[\u0000-\u001f\u007f]/.test(title))throw Error('Duyuru başlığı 1–120 karakter olmalı.');
  const target=targetFrom(address),payload=validate({...structuredClone(draft),allowed_mentions:{parse:[]}});
  return {title,due,address:target.url,payload};
}
export const scheduleState:Record<string,string>={scheduled:'Bekliyor',sending:'Gönderiliyor',sent:'Gönderildi',failed:'Reddedildi / başarısız',unknown:'Teslim belirsiz — kanalı kontrol et',missed:'Zamanı kaçırıldı',cancelled:'İptal edildi',unavailable:'Kayıt okunamıyor'};
