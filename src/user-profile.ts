import {id,DiscordError,type DiscordClient,type User} from "./discord.ts";
export type InspectedUser=User & {banner?:string|null;accent_color?:number|null;public_flags?:number;bio?:string;pronouns?:string;limited?:boolean;limitedSource?:string};
function checkedUser(value:unknown,target:string):InspectedUser {
 const user=value as InspectedUser;
 if(!user||user.id!==target||typeof user.username!=="string")throw Error("Profil yanıtındaki kullanıcı ID’si doğrulanamadı.");
 const flags=Number(user.public_flags);
 return {...user,public_flags:Number.isSafeInteger(flags)&&flags>=0?flags:0};
}
function readableRestriction(error:unknown){return error instanceof DiscordError && [403,404].includes(error.status);}
function stopOnSessionOrRateLimit(error:unknown){if(error instanceof DiscordError && [401,429].includes(error.status))throw error;}
export async function lookupUserProfile(api:Pick<DiscordClient,"get"|"isBot">,raw:string,signal?:AbortSignal):Promise<InspectedUser>{
 const target=id(raw.trim());signal?.throwIfAborted();
 if(api.isBot){
  try{const user=await api.get<unknown>("/users/"+target);signal?.throwIfAborted();return checkedUser(user,target);}
  catch(error){if(readableRestriction(error))throw Error("Bot hesabı bu kullanıcı bilgisine erişemiyor. Kullanıcı ID’sini ve bot erişimini kontrol et.");throw error;}
 }
 let failure:unknown;
 try{
  const response=await api.get<{user?:unknown;user_profile?:{banner?:unknown;accent_color?:unknown;bio?:unknown;pronouns?:unknown}}>("/users/"+target+"/profile?with_mutual_guilds=false&with_mutual_friends_count=false");
  signal?.throwIfAborted();
  const user=checkedUser(response?.user,target),profile=response.user_profile;
  if(profile){
   if(typeof profile.banner==="string"||profile.banner===null)user.banner=profile.banner;
   if(typeof profile.accent_color==="number"&&Number.isInteger(profile.accent_color)&&profile.accent_color>=0&&profile.accent_color<=0xffffff)user.accent_color=profile.accent_color;
   if(typeof profile.bio==="string")user.bio=profile.bio;
   if(typeof profile.pronouns==="string")user.pronouns=profile.pronouns;
  }
  return user;
 }catch(error){signal?.throwIfAborted();if(!readableRestriction(error))throw error;failure=error;}
 try{
  const rows=await api.get<unknown>("/users/@me/relationships");signal?.throwIfAborted();
  if(Array.isArray(rows)){
   const known=rows.find(row=>row?.user?.id===target&&typeof row.user.username==="string");
   if(known)return {...checkedUser(known.user,target),limited:true,limitedSource:"Arkadaş/engel/istek listesi"};
  }
 }catch(error){signal?.throwIfAborted();stopOnSessionOrRateLimit(error);}
 try{
  const rows=await api.get<unknown>("/users/@me/channels");signal?.throwIfAborted();
  if(Array.isArray(rows))for(const channel of rows){
   if(![1,3].includes(channel?.type)||!Array.isArray(channel.recipients))continue;
   const known=channel.recipients.find((user:any)=>user?.id===target&&typeof user.username==="string");
   if(known)return {...checkedUser(known,target),limited:true,limitedSource:"Mevcut DM konuşmaları"};
  }
 }catch(error){signal?.throwIfAborted();stopOnSessionOrRateLimit(error);}
 throw Error(failure instanceof DiscordError&&failure.status===404?"Bu kullanıcı bulunamadı veya profili hesabına görünmüyor. Kullanıcı ID’sini kontrol et.":"Discord bu kullanıcının profil bilgilerini hesabınla paylaşmıyor. Arkadaş/engel listende veya erişilebilir DM’lerinde de kullanıcı kaydı bulunamadı.");
}
