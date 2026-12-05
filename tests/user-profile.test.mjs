import test from 'node:test';import assert from 'node:assert/strict';
import {lookupUserProfile} from '../src/user-profile.ts';
import {DiscordClient,DiscordError} from '../src/discord.ts';
const user={id:'401',username:'User',public_flags:64};
const restricted=()=>new DiscordError('Denied',403,50001);
test('User accounts use the profile endpoint and flatten verified public profile fields',async()=>{
 const calls=[];const result=await lookupUserProfile({isBot:false,get:async path=>{calls.push(path);return {user,user_profile:{bio:'About me',pronouns:'they/them',banner:'a'.repeat(32),accent_color:1234}};}},' 401 ');
 assert.deepEqual(calls,['/users/401/profile?with_mutual_guilds=false&with_mutual_friends_count=false']);assert.equal(result.id,'401');assert.equal(result.bio,'About me');assert.equal(result.banner,'a'.repeat(32));assert.equal(result.public_flags,64);
});
test('Bot accounts retain the bot user endpoint without relationship/profile probes',async()=>{
 const calls=[];assert.equal((await lookupUserProfile({isBot:true,get:async path=>{calls.push(path);return user;}},'401')).username,'User');assert.deepEqual(calls,['/users/401']);
});
test('Restricted profiles fall back to matching blocked/friend/request data',async()=>{
 const calls=[];const result=await lookupUserProfile({isBot:false,get:async path=>{calls.push(path);if(path.includes('/profile'))throw restricted();return [{type:2,user}];}},'401');
 assert.equal(result.limited,true);assert.match(result.limitedSource,/engel/);assert.equal(calls.length,2);
});
test('Nonfriend DM recipients can supply limited data without opening or changing DMs',async()=>{
 const calls=[];const result=await lookupUserProfile({isBot:false,get:async path=>{calls.push(path);if(path.includes('/profile'))throw restricted();if(path.endsWith('/relationships'))return [];return [{type:1,recipients:[user]}];}},'401');
 assert.equal(result.limited,true);assert.equal(result.limitedSource,'Mevcut DM konuşmaları');assert.equal(result.id,'401');assert.equal(calls.length,3);
});
test('Invalid ID and mismatched user responses cannot render another profile',async()=>{
 let reads=0;const api={isBot:false,get:async()=>{reads++;return {user:{...user,id:'402'}};}};
 await assert.rejects(lookupUserProfile(api,'bad'));assert.equal(reads,0);
 await assert.rejects(lookupUserProfile(api,'401'),/doğrulanamadı/);assert.equal(reads,1);
});
test('Authentication/rate limits are preserved and restricted unknown users receive clear errors',async()=>{
 for(const status of [401,429]){let reads=0;const error=new DiscordError('Stop',status);await assert.rejects(lookupUserProfile({isBot:false,get:async()=>{reads++;throw error;}},'401'),err=>err===error);assert.equal(reads,1);}
 await assert.rejects(lookupUserProfile({isBot:false,get:async path=>{if(path.includes('/profile'))throw restricted();return [];}},'401'),/paylaşmıyor/);
 await assert.rejects(lookupUserProfile({isBot:false,get:async path=>{if(path.includes('/profile'))throw new DiscordError('Missing',404);return [];}},'401'),/bulunamadı/);
});
test('Cancelled profile reads cannot start fallback lookups',async()=>{
 const stop=new AbortController();let finish,reads=0;
 const pending=lookupUserProfile({isBot:false,get:()=>{reads++;return new Promise(resolve=>finish=resolve);}},'401',stop.signal);
 stop.abort();finish({user});await assert.rejects(pending);assert.equal(reads,1);
});

test('Real DiscordClient accepts only the bounded profile GET route and reaches transport',async()=>{
 const calls=[];const client=new DiscordClient('fixture-user',async(url,options)=>{calls.push(String(url));assert.equal(options.method,'GET');return Response.json({user});});
 assert.equal((await lookupUserProfile(client,'401')).username,'User');assert.match(calls[0],/\/users\/401\/profile\?with_mutual_guilds=false&with_mutual_friends_count=false$/);
 await assert.rejects(client.get('/users/401/profile?other=1'),/Desteklenmeyen/);assert.equal(calls.length,1);
});
