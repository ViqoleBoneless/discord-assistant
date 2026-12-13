import {id,type Channel,type DiscordClient,type User} from "./discord.ts";
import {privateChannels} from "./discovery.ts";
export type DmTarget = {id: string; user: User};
export async function resolveDmTarget(api: Pick<DiscordClient,"get"|"openDM">, raw: string, actor: string, signal: AbortSignal, listedChannels?: readonly Channel[]): Promise<{target: DmTarget; channel: Channel}> {
  let userId: string;
  try {userId=id(raw.trim());} catch {throw Error("Geçerli bir Discord kullanıcı ID’si gir.");}
  if (userId === actor) throw Error("Kendi hesabının ID’si yerine konuştuğun kişinin ID’sini gir.");
  signal.throwIfAborted();
  const channels=listedChannels ?? await privateChannels(api);
  signal.throwIfAborted();
  const existing=channels.find(channel=>channel.type===1 && channel.recipients?.some(user=>user.id===userId));
  const candidate=existing || await api.openDM(userId,signal);
  signal.throwIfAborted();
  id(candidate.id);
  const recipients=candidate.recipients?.filter(user=>user.id!==actor);
  if(candidate.type!==1 || !recipients || recipients.length!==1 || recipients[0].id!==userId || typeof recipients[0].username!=="string")
    throw Error("DM konuşmasının alıcısı doğrulanamadı. İşlem başlatılmadı.");
  const user=recipients[0];
  return {target:{id:userId,user},channel:{...candidate,name:user.global_name||user.username||userId}};
}
