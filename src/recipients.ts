import {memberPage,relationships} from "./people.ts";
import {id,type DiscordClient,type Relationship,type Member} from "./discord.ts";
export async function guildRecipients(api:Pick<DiscordClient,"get">,guild:string,mode:"friends"|"directory",signal:AbortSignal):Promise<{rows:Relationship[];coverage:string}>{
 id(guild);const found=new Map<string,Member["user"]>();
 if(mode==="directory"){let after="";for(let page=0;page<100;page++){signal.throwIfAborted();const list=await memberPage(api,guild,after);list.rows.forEach(m=>found.set(m.user.id,m.user));if(list.complete)return{rows:[...found.values()].filter(u=>!u.bot).map(user=>({id:user.id,user,type:1})),coverage:"Tam üye dizini · botlar alıcı listesinde gösterilmez"};after=list.next;}throw Error("Üye listesi 100.000 kayıt sınırını aşıyor; eksik liste tam sayılmadı.");}
 for(const r of relationships(await api.get("/users/@me/relationships")).filter(r=>r.type===1)){signal.throwIfAborted();try{const m=await api.get<Member>("/guilds/"+guild+"/members/"+r.id);if(m.user?.id===r.id)found.set(r.id,r.user);}catch(e){if(!String(e).includes("404"))throw e;}}
 return{rows:[...found.values()].map(user=>({id:user.id,user,type:1})),coverage:"Sunucuda üyeliği doğrulanan arkadaşların"};
}
