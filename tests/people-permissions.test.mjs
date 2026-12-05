import test from "node:test";import assert from "node:assert/strict";import {parseFriendName,relationshipChange,memberPage} from "../src/people.ts";import {DiscordClient} from "../src/discord.ts";import {effectivePermissions,memberAccessReport} from "../src/permissions.ts";
test("Modern ve eski kullanıcı adları ayrıştırılır, geçersiz giriş reddedilir",()=>{
 assert.deepEqual(parseFriendName("new.name"),{username:"new.name",discriminator:null});assert.deepEqual(parseFriendName("Adı#1234"),{username:"Adı",discriminator:1234});for(const raw of ["<bad>","a","abc#0000","a\nb#1234","abc#12"])assert.throws(()=>parseFriendName(raw));
});
test("Değişen ilişki durumu yazmadan durur; engel/kabul/kaldırma ayrı uygulanır",async()=>{
 const target={id:"2",type:1,user:{id:"2",username:"A"}},writes=[];
 const api={get:async()=>[{...target,type:2}],setRelationship:async(...args)=>writes.push(args),removeRelationship:async id=>writes.push(id)};
 await assert.rejects(relationshipChange(api,target,"block",new AbortController().signal),/değişti/);assert.equal(writes.length,0);
 api.get=async()=>[target];await relationshipChange(api,target,"block",new AbortController().signal);assert.equal(writes[0][1],true);
 api.get=async()=>[{...target,type:3}];await relationshipChange(api,{...target,type:3},"accept",new AbortController().signal);assert.equal(writes[1][1],false);
 api.get=async()=>[{...target,type:2}];await relationshipChange(api,{...target,type:2},"unblock",new AbortController().signal);assert.equal(writes[2],"2");
 api.get=async()=>[];await relationshipChange(api,{...target,type:0},"block",new AbortController().signal);assert.equal(writes.length,4);
});
test("Üye sayfası sıralanır, yinelenen veya geriye giden imleç reddedilir",async()=>{
 const user=id=>({user:{id,username:"U"},roles:[]});
 const page=await memberPage({get:async()=>[user("4"),user("3")]},"1","2");assert.deepEqual(page.rows.map(m=>m.user.id),["3","4"]);assert.equal(page.next,"4");assert.equal(page.complete,true);
 await assert.rejects(memberPage({get:async()=>[user("3"),user("3")]},"1"),/ilerlemiyor/);
 await assert.rejects(memberPage({get:async()=>[user("2")]},"1","2"),/ilerlemiyor/);
});
test("İlişki PUT gövdesi ve davet POST 204 tek seferde doğru işlenir",async()=>{
 const calls=[];const api=new DiscordClient("test-only",async(url,init)=>{calls.push({url,method:init.method,body:JSON.parse(init.body)});return new Response(null,{status:204});});
 await api.setRelationship("2",true,new AbortController().signal);await api.inviteFriend("new.name",null,new AbortController().signal);
 assert.deepEqual(calls[0].body,{type:2});assert.deepEqual(calls[1].body,{username:"new.name",discriminator:null});assert.equal(calls.length,2);
});
test("Ek doğrulama isteği çözülmeye çalışılmadan anlaşılır hata verir",async()=>{
 let calls=0;const api=new DiscordClient("test-only",async()=>{calls++;return Response.json({captcha_key:["required"]},{status:400});});
 await assert.rejects(api.inviteFriend("new.name",null,new AbortController().signal),/resmi Discord/);assert.equal(calls,1);
});
const roles=[{id:"1",name:"@everyone",permissions:"1024",color:0,position:0},{id:"2",name:"A",permissions:"2048",color:0,position:1},{id:"3",name:"B",permissions:"0",color:0,position:2}];
const member={user:{id:"4",username:"U"},roles:["2","3"]};
test("Rol overwrite birleşiminde izin kazanır; üye reddi en son uygulanır",()=>{
 const channel={id:"5",name:"X",type:0,permission_overwrites:[{id:"2",type:0,allow:"0",deny:"2048"},{id:"3",type:0,allow:"2048",deny:"0"}]};
 assert.equal(effectivePermissions("1","99",member,roles,channel).send,true);
 channel.permission_overwrites.push({id:"4",type:1,allow:"0",deny:"2048"});assert.equal(effectivePermissions("1","99",member,roles,channel).send,false);
 channel.permission_overwrites.push({id:"1",type:0,allow:"0",deny:"1024"});const hidden=effectivePermissions("1","99",member,roles,channel);assert.equal(hidden.view,false);assert.equal(hidden.send,false);
});
test("Sunucu sahibi/Yönetici overwrite reddini aşar, eksik rol raporlanır",()=>{
 const channel={id:"5",name:"X",type:0,permission_overwrites:[{id:"4",type:1,allow:"0",deny:"1024"}]};
 assert.equal(effectivePermissions("1","4",member,roles,channel).view,true);
 assert.equal(effectivePermissions("1","99",member,roles.map(r=>r.id==="2"?{...r,permissions:"8"}:r),channel).administrator,true);
 assert.throws(()=>effectivePermissions("1","99",member,roles.filter(r=>r.id!=="2"),channel),/eksik/);
 assert.equal(memberAccessReport("1","99",member,roles,[channel]).channels.length,1);
});
