import type {Template} from "./templates.ts";
export type SnapshotChange={kind:"role"|"channel";id:string;name:string;change:"added"|"removed"|"changed";fields:{key:string;before:unknown;after:unknown;restorable:boolean}[]};
export const roleFields=["name","color","permissions","hoist","mentionable"];
export const channelFields=["name","topic","nsfw","rate_limit_per_user","bitrate","user_limit","rtc_region","video_quality_mode","default_auto_archive_duration","default_thread_rate_limit_per_user","default_sort_order","default_forum_layout","permission_overwrites"];
export function canonical(value:unknown):string{return JSON.stringify(value,(_,v)=>v&&typeof v==="object"&&!Array.isArray(v)?Object.fromEntries(Object.entries(v).sort(([a],[b])=>a.localeCompare(b))):v)??"undefined";}
export function compareSnapshots(before:Template,after:Template):SnapshotChange[]{
 if(before.source_guild_id!==after.source_guild_id)throw Error("Güvenilir kimlik eşleştirmesi için aynı sunucunun iki görüntüsünü seç.");
 const changes:SnapshotChange[]=[];for(const kind of ["role","channel"] as const){const left=new Map((kind==="role"?before.roles:before.channels).map(v=>[v.id,v])),right=new Map((kind==="role"?after.roles:after.channels).map(v=>[v.id,v]));
 for(const id of new Set([...left.keys(),...right.keys()])){const a=left.get(id),b=right.get(id);if(!a||!b){changes.push({kind,id,name:(a||b)!.name,change:a?"removed":"added",fields:[]});continue;}
 const fields=[];const allowed=kind==="role"?roleFields:channelFields;for(const key of new Set([...Object.keys(a),...Object.keys(b)])){if(key==="id"||key==="guild_id")continue;const va=(a as any)[key],vb=(b as any)[key];if(canonical(va)!==canonical(vb))fields.push({key,before:va,after:vb,restorable:allowed.includes(key)&&va!==undefined&&!(kind==="role"&&((a as any).managed||(b as any).managed))&&!(kind==="channel"&&(a as any).type!==(b as any).type)});}
 if(fields.length)changes.push({kind,id,name:b.name,change:"changed",fields});}}
 return changes;
}
