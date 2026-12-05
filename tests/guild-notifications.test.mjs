import test from 'node:test';
import assert from 'node:assert/strict';
import {isGuildMuted,notificationEntries,notificationGuilds,readGuildNotifications} from '../src/guild-notifications.ts';
test('Notification filters respect mute expiry and preserve leave scope',()=>{
 const now=Date.parse('2026-11-08T10:00:00Z');
 const guilds=['1','2','3','4'].map(id=>({id,name:id}));
 const settings=[{guild_id:'1',muted:true},{guild_id:'2',muted:false},{guild_id:'3',muted:true,mute_config:{end_time:'2026-11-08T09:00:00Z'}}];
 assert.deepEqual(notificationGuilds(guilds,settings,'guilds-unmute',now).map(g=>g.id),['1']);
 assert.deepEqual(notificationGuilds(guilds,settings,'guilds-mute',now).map(g=>g.id),['2','3','4']);
 assert.equal(notificationGuilds(guilds,settings,'guilds-leave').length,4);
 assert.equal(isGuildMuted({muted:true,mute_config:{end_time:'2026-11-09T09:00:00Z'}},now),true);
 assert.deepEqual(notificationEntries({partial:false,entries:[{guild_id:null,muted:false},...settings]}),settings);
 assert.throws(()=>notificationEntries({partial:true,entries:settings}));
});
test('Gateway reads READY, identifies once and closes without retaining a connection',async()=>{
 const sent=[];let closed=false;
 const socket={send:raw=>sent.push(JSON.parse(raw)),close:()=>{closed=true;socket.onclose?.();}};
 const pending=readGuildNotifications('fixture-only',new AbortController().signal,url=>{assert.equal(url,'wss://gateway.discord.gg/?v=10&encoding=json');return socket;});
 socket.onmessage({data:JSON.stringify({op:10,d:{heartbeat_interval:45000}})});
 assert.equal(sent[0].op,2);assert.equal(sent[0].d.token,'fixture-only');
 socket.onmessage({data:JSON.stringify({op:0,t:'READY',d:{user_guild_settings:[{guild_id:'1',muted:true}]}})});
 assert.deepEqual(await pending,[{guild_id:'1',muted:true}]);assert.equal(closed,true);
});
test('Gateway cancellation and malformed data fail instead of inventing mute states',async()=>{
 for(const mode of ['abort','invalid','disconnect']){
  let closed=false;const stop=new AbortController();const socket={send(){},close(){closed=true;}};
  const pending=readGuildNotifications('fixture-only',stop.signal,()=>socket);
  if(mode==='abort')stop.abort();else if(mode==='disconnect')socket.onclose();else socket.onmessage({data:JSON.stringify({t:'READY',d:{user_guild_settings:{partial:true,entries:[]}}})});
  await assert.rejects(pending);assert.equal(closed,true);
 }
});
