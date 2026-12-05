import {id, DiscordError, type DiscordClient, type Guild} from "./discord.ts";
import {appFetch} from "./network.ts";
import {saveBlob} from "./file-save.ts";

export type InspectedGuild = Guild & {banner?:string|null;description?:string|null;owner_id?:string;approximate_member_count?:number;approximate_presence_count?:number;premium_tier?:number;premium_subscription_count?:number;features?:string[]};
export async function lookupGuildProfile(api:Pick<DiscordClient,"get">,raw:string,signal?:AbortSignal):Promise<InspectedGuild>{
 const target=id(raw.trim());signal?.throwIfAborted();
 try {
  const guild=await api.get<InspectedGuild>("/guilds/"+target+"?with_counts=true");
  signal?.throwIfAborted();
  if(!guild||guild.id!==target||typeof guild.name!=="string")throw Error("Sunucu yanıtındaki ID doğrulanamadı.");
  return guild;
 }catch(error){
  signal?.throwIfAborted();
  if(error instanceof DiscordError&&[403,404].includes(error.status))throw Error("Sunucu bulunamadı veya bu hesap sunucuya erişemiyor. Sunucu ID’sini ve hesabın sunucu üyeliğini kontrol et.");
  throw error;
 }
}
export function profileAsset(entity:{id:string;avatar?:string|null;icon?:string|null;banner?:string|null;discriminator?:string},kind:"user"|"guild",part:"avatar"|"banner"){
 const target=id(entity.id),hash=entity[part==="avatar"&&kind==="guild"?"icon":part];
 if(!hash&&part==="avatar"&&kind==="user"){
  const legacy=entity.discriminator&&/^\d{4}$/.test(entity.discriminator)&&entity.discriminator!=="0000";
  const index=legacy?Number(entity.discriminator)%5:Number((BigInt(target)>>22n)%6n);
  return {url:`https://cdn.discordapp.com/embed/avatars/${index}.png`,name:`user-${target}-avatar.png`};
 }
 if(typeof hash!=="string"||!/^(a_)?[a-f0-9]{32}$/i.test(hash))return null;
 const extension=hash.startsWith("a_")?"gif":"png",folder=part==="banner"?"banners":kind==="guild"?"icons":"avatars";
 return {url:`https://cdn.discordapp.com/${folder}/${target}/${hash}.${extension}?size=4096`,name:`${kind}-${target}-${part}.${extension}`};
}
export async function downloadProfileAsset(asset:{url:string;name:string},signal?:AbortSignal){
 const response=await appFetch(asset.url,{signal,credentials:"omit",redirect:"error"});
 if(!response.ok)throw Error("Görsel indirilemedi (HTTP "+response.status+"). Tekrar dene.");
 const blob=await response.blob();
 signal?.throwIfAborted();
 if(!blob.size||blob.size>16*1024*1024)throw Error("Görsel boş veya 16 MB sınırını aşıyor.");
 if(!["image/png","image/gif"].includes(blob.type.split(";")[0]))throw Error("Discord geçerli bir görsel döndürmedi.");
 return saveBlob(asset.name,blob);
}
