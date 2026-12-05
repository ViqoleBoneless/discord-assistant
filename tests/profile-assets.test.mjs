import test from 'node:test';
import assert from 'node:assert/strict';
import {lookupGuildProfile,profileAsset,downloadProfileAsset} from '../src/profile-assets.ts';
import {DiscordClient,DiscordError} from '../src/discord.ts';
const hash='ab'.repeat(16);
test('Guild ID lookup reaches transport with counts and verifies identity',async()=>{
 const paths=[];const api=new DiscordClient('fixture',async url=>{paths.push(String(url));return Response.json({id:'100',name:'Server',banner:hash,approximate_member_count:12});});
 assert.equal((await lookupGuildProfile(api,' 100 ')).approximate_member_count,12);
 assert.ok(paths[0].endsWith('/guilds/100?with_counts=true'));
 await assert.rejects(api.get('/guilds/100?with_counts=false'),/Desteklenmeyen/);
 await assert.rejects(lookupGuildProfile({get:async()=>({id:'200',name:'Other'})},'100'),/doğrulanamadı/);
 let reads=0;await assert.rejects(lookupGuildProfile({get:async()=>{reads++;}},'bad'));assert.equal(reads,0);
});
test('Guild access errors are readable; session and rate errors survive',async()=>{
 for(const status of [403,404])await assert.rejects(lookupGuildProfile({get:async()=>{throw new DiscordError('Denied',status);}},'100'),/üyeliğini/);
 for(const status of [401,429]){const error=new DiscordError('Stop',status);await assert.rejects(lookupGuildProfile({get:async()=>{throw error;}},'100'),e=>e===error);}
 const stop=new AbortController();stop.abort();await assert.rejects(lookupGuildProfile({get:async()=>assert.fail()},'100',stop.signal));
});
test('User avatars, guild icons and both banners use original PNG/GIF assets',()=>{
 assert.equal(profileAsset({id:'100',avatar:hash},'user','avatar').url,`https://cdn.discordapp.com/avatars/100/${hash}.png?size=4096`);
 assert.equal(profileAsset({id:'100',icon:'a_'+hash},'guild','avatar').name,'guild-100-avatar.gif');
 for(const kind of ['user','guild'])assert.match(profileAsset({id:'100',banner:'a_'+hash},kind,'banner').url,/\/banners\/100\/a_.*\.gif\?size=4096$/);
 assert.match(profileAsset({id:'100'},'user','avatar').url,/\/embed\/avatars\/0.png$/);
 assert.match(profileAsset({id:'100',discriminator:'1234'},'user','avatar').url,/\/embed\/avatars\/4.png$/);
 assert.equal(profileAsset({id:'100'},'guild','avatar'),null);
 assert.equal(profileAsset({id:'100',banner:'../bad'},'user','banner'),null);
});
test('Downloads reject HTTP errors and invalid image content before saving',async()=>{
 const original=globalThis.fetch;
 try{
  globalThis.fetch=async()=>new Response('missing',{status:404});await assert.rejects(downloadProfileAsset({url:'https://cdn.discordapp.com/fixture',name:'test.png'}),/HTTP 404/);
  globalThis.fetch=async()=>Response.json({error:'bad'});await assert.rejects(downloadProfileAsset({url:'https://cdn.discordapp.com/fixture',name:'test.png'}),/geçerli bir görsel/);
 }finally{globalThis.fetch=original;}
});
