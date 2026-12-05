import test from 'node:test';
import assert from 'node:assert/strict';
import {resolveDmTarget} from '../src/dm-target.ts';
const signal=()=>new AbortController().signal;
const channel={id:'100',type:1,recipients:[{id:'401',username:'NotFriend',global_name:'Former friend'}]};
test('Existing DM is found by recipient ID without friendship, relationship changes or reopening',async()=>{
 const calls=[];const api={get:async path=>{calls.push(path);return [channel,{id:'102',type:3,name:'Group',recipients:[{id:'401',username:'NotFriend'}]}];},openDM:async()=>{throw Error('Must reuse existing DM');}};
 const result=await resolveDmTarget(api,' 401 ','300',signal());
 assert.equal(result.target.id,'401');assert.equal(result.channel.id,'100');assert.equal(result.channel.name,'Former friend');assert.deepEqual(calls,['/users/@me/channels']);
});
test('Closed or unlisted DM is resolved through openDM without sending messages',async()=>{
 const calls=[];const result=await resolveDmTarget({get:async()=>[],openDM:async(user,stop)=>{calls.push(user);assert.equal(stop.aborted,false);return channel;}},'401','300',signal());
 assert.deepEqual(calls,['401']);assert.equal(result.channel.id,'100');
});
test('Invalid IDs and own account are rejected before any network operation',async()=>{
 const api={get:async()=>{throw Error('Network must not be called');},openDM:async()=>{throw Error('Network must not be called');}};
 for(const user of ['','abc','../401','0','18446744073709551616','300'])await assert.rejects(resolveDmTarget(api,user,'300',signal()),/ID/);
});
test('Wrong recipients and group channels are never admitted to the cleaner',async()=>{
 for(const row of [{...channel,type:3},{...channel,recipients:[{id:'402',username:'Wrong'}]},{...channel,recipients:[]},{...channel,recipients:[...channel.recipients,{id:'402',username:'Extra'}]}]){
  await assert.rejects(resolveDmTarget({get:async()=>[],openDM:async()=>row},'401','300',signal()),/alıcısı/);
 }
});
test('Cancelling while listing DMs cannot open a channel or supply a stale target',async()=>{
 const stop=new AbortController();let finish,opened=false;
 const pending=resolveDmTarget({get:()=>new Promise(resolve=>finish=resolve),openDM:async()=>{opened=true;return channel;}},'401','300',stop.signal);
 stop.abort();finish([]);await assert.rejects(pending);assert.equal(opened,false);
});
test('Inaccessible users surface the Discord failure without trying to unblock them',async()=>{
 await assert.rejects(resolveDmTarget({get:async()=>[],openDM:async()=>{throw Error('Discord access denied');}},'401','300',signal()),/access denied/);
});
