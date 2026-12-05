import {portableChannel,channelSettingsMatch} from '../src/channel-settings.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {timestampTag,plainAnsi,styleAnsi,ansiBlock} from '../src/text-tools.ts';
import {collectAudit,collectBans,filterAudit,auditHtml,parseBanImport,bansCsv,planBans,applyBans} from '../src/guild-history.ts';
import {DiscordClient} from '../src/discord.ts';
import {canUploadSound,encodeSoundPcm,soundDataUri,uploadSounds} from '../src/soundboard.ts';
import {scheduleRequest} from '../src/schedule-tools.ts';
import {routePage} from '../src/navigation.ts';
import {validRoute} from '../src/task-control.ts';
const signal=()=>new AbortController().signal;
const row=id=>({user:{id,username:'Kullanıcı '+id},reason:'Sebep, "açıklama"\nyeni satır'});
const snow=(date,n=0)=>String((BigInt(Date.parse(date))-1420070400000n)*4194304n+BigInt(n));
test('Timestamp preserves the chosen instant and all formats; malformed or pre-epoch input is rejected',()=>{
  for(const format of ['t','T','d','D','f','F','R'])assert.equal(timestampTag('2026-11-15T20:00:00+03:00',format),`<t:1794762000:${format}>`);
  assert.throws(()=>timestampTag('invalid'));assert.throws(()=>timestampTag(-1));assert.throws(()=>timestampTag(0,'bad'));
});
test('ANSI selections use Unicode code points, combine styles and reset without injected escapes or fences',()=>{
  let chars=plainAnsi('A😀BC');chars=styleAnsi(chars,1,3,{color:33});chars=styleAnsi(chars,2,3,{underline:true});
  assert.equal(ansiBlock(chars),'```ansi\nA\x1b[33m😀\x1b[0m\x1b[4;33mB\x1b[0mC\n```');
  assert.equal(ansiBlock(styleAnsi(chars,0,4,{},true)),'```ansi\nA😀BC\n```');
  assert.equal(plainAnsi('\x1b[31m').some(c=>c.text==='\x1b'),false);assert.equal(plainAnsi('```').map(c=>c.text).join('').includes('```'),false);assert.throws(()=>styleAnsi(chars,0,10,{}));
  assert.equal(ansiBlock([...plainAnsi('``'),...plainAnsi('`')]).slice(8,-4).includes('```'),false);
});
test('Legacy library routes and audit/ban job routes remain navigable',()=>{
  for(const page of ['Arşivler','Yedek kasası','Sunucu şablonları'])assert.equal(routePage(page),'Kütüphane');
  assert.equal(routePage('Discord','Sunucu şablonları'),'Kütüphane');
  assert.ok(validRoute({page:'Discord',view:'Sunucu Yönetimi',management:'audit'}));assert.ok(validRoute({page:'Discord',view:'Sunucu Yönetimi',management:'bans'}));assert.equal(validRoute({page:'Discord',view:'Emojiler',management:'bans'}),false);
});
test('Audit collector pages by oldest ID, merges older saved history and refuses a stalled page',async()=>{
  const first=Array.from({length:100},(_,i)=>({id:String(1000-i),action_type:22,user_id:'300',target_id:'400'})),calls=[];
  const api={auditPage:async(g,b)=>{calls.push(b);return {audit_log_entries:b?[{id:'800',action_type:12,user_id:null,target_id:'200'}]:first,users:[{id:'300',username:'Yetkili'}]};}};
  const previous={guild:'100',actor:'300',entries:[{id:'700',action_type:20,user_id:null,target_id:null}],users:[]};
  const archive=await collectAudit(api,'100','300',signal(),()=>{},previous);assert.deepEqual(calls,['','901']);assert.equal(archive.entries.length,102);assert.equal(archive.complete,true);assert.equal(archive.entries.at(-1).id,'700');
  calls.length=0;const oldHistory={...previous,entries:Array.from({length:100000},(_,i)=>({id:String(i+10000),action_type:20,user_id:null,target_id:null}))};
  const refreshed=await collectAudit(api,'100','300',signal(),()=>{},oldHistory);assert.equal(refreshed.complete,true);assert.deepEqual(calls,['','901']);assert.equal(refreshed.entries.length,100101);
  await assert.rejects(collectAudit({auditPage:async()=>({audit_log_entries:first})},'100','300',signal(),()=>{}),/ilerlemiyor/);
});
test('Audit filters combine action, actor, target and UTC dates; HTML escapes archived text',()=>{
  const entry={id:snow('2026-11-15T10:00:00Z'),action_type:22,user_id:'300',target_id:'400',reason:'<script>alert(1)</script>'};
  const archive={guild:'100',actor:'300',captured:'2026-11-15',complete:true,entries:[entry,{...entry,id:snow('2026-11-14T10:00:00Z')}],users:[{id:'300',username:'Mod'}]};
  assert.equal(filterAudit(archive,{action:'22',actor:'300',target:'400',from:'2026-11-15',to:'2026-11-15',query:'mod'}).length,1);assert.equal(filterAudit(archive,{action:'12'}).length,0);
  const html=auditHtml(archive,[entry]);assert.ok(html.includes('&lt;script&gt;'));assert.equal(html.includes('<script>'),false);assert.ok(html.includes("default-src 'none'"));
});
test('Ban collector uses ascending user IDs beyond 1000; imports preserve quoted CSV fields and ID precision',async()=>{
  const first=Array.from({length:1000},(_,i)=>row(String(i+1))),calls=[];
  const archive=await collectBans({bansPage:async(g,a)=>{calls.push(a);return a?[row('1001')]:first;}},'100','300',signal(),()=>{});assert.deepEqual(calls,['','1000']);assert.equal(archive.bans.length,1001);assert.equal(archive.complete,true);
  const source=[row('18446744073709551615')];assert.deepEqual(parseBanImport(bansCsv(source),'csv'),source);assert.deepEqual(parseBanImport(JSON.stringify({bans:source}),'json'),source);
  assert.throws(()=>parseBanImport('[{"user":{"id":18446744073709551615,"username":"x"}}]','json'));assert.throws(()=>parseBanImport('user_id,reason\n123,"unclosed','csv'));
  assert.ok(bansCsv([{user:{id:'123',username:'=1+1'},reason:'@everyone'}]).includes("'=1+1"));
});
test('Ban transfer preflights every target before writing, skips existing bans and applies without deleting messages',async()=>{
  let writes=0;const api={get:async path=>path.endsWith('/roles')?[{id:'100',permissions:'4',position:0}]:path.includes('/members/')?{user:{id:'300'},roles:[]}:{id:'100',owner_id:'300'},bansPage:async()=>[row('900')],guildBan:async()=>null,createBan:async()=>{writes++;}};
  await assert.rejects(planBans(api,'100','300',[row('901'),row('300')],signal()),/Kendi hesabın/);assert.equal(writes,0);
  const plan=await planBans(api,'100','300',[row('900'),row('901')],signal());assert.equal(plan.existing,1);assert.equal(plan.pending.length,1);const receipts=[];await applyBans(api,plan,signal(),(id,state)=>receipts.push({id,state}));assert.equal(writes,1);assert.equal(receipts[0].id,'901');
});
test('Native-facing ban request encodes the reason, preserves messages and verifies the user ID',async()=>{
  const calls=[];const api=new DiscordClient('Bot fixture',async(url,opts)=>{calls.push({url,opts});return opts.method==='PUT'?new Response(null,{status:204}):Response.json(row('901'));});
  await api.createBan('100','901','Türkçe sebep',signal());assert.equal(calls[0].opts.headers['X-Audit-Log-Reason'],encodeURIComponent('Türkçe sebep'));assert.deepEqual(JSON.parse(calls[0].opts.body),{delete_message_seconds:0});assert.equal(calls[1].opts.method,'GET');api.close();
});
test('MP3 encoder creates a bounded Discord-compatible audio file; invalid durations and oversized uploads fail',()=>{
  const samples=Float32Array.from({length:44100},(_,i)=>Math.sin(2*Math.PI*440*i/44100)*.1),bytes=encodeSoundPcm(samples,44100);assert.ok(bytes.length>1000&&bytes.length<512*1024);assert.ok(bytes[0]===255||String.fromCharCode(...bytes.slice(0,3))==='ID3');
  assert.ok(soundDataUri({name:'test',bytes,mime:'audio/mpeg',volume:1,duration:1}).startsWith('data:audio/mpeg;base64,'));assert.throws(()=>encodeSoundPcm(new Float32Array(44100*6),44100));assert.throws(()=>soundDataUri({name:'test',bytes:new Uint8Array(524289),mime:'audio/mpeg',volume:1,duration:1}));
});
test('Sound transfer stops after ambiguous POST, with no retry or later upload',async()=>{
  const sound={name:'test',bytes:Uint8Array.of(255,251,0,0),mime:'audio/mpeg',volume:1,duration:1};let calls=0;
  await assert.rejects(uploadSounds({createSound:async()=>{calls++;throw Error('unknown');}},'100',[sound,sound],signal(),()=>{}),/0 ses doğrulandı/);assert.equal(calls,1);
  const client=new DiscordClient('Bot fixture',async()=>{calls++;return Response.json({message:'error'},{status:500});});await assert.rejects(client.createSound('100','test',soundDataUri(sound),1,signal()),/doğrulanamadı/);assert.equal(calls,2);client.close();
});
test('Scheduled announcements snapshot the draft, canonicalize targets and suppress mentions',()=>{
  const now=Date.parse('2026-11-15T10:00:00Z'),draft={content:'@everyone Duyuru',embeds:[{title:'Başlık'}],allowed_mentions:{parse:['everyone']}};
  const request=scheduleRequest(' Toplantı ','2026-11-15T12:00:00Z','https://discord.com/api/webhooks/123/test-only',draft,now);draft.embeds[0].title='değişti';assert.equal(request.payload.embeds[0].title,'Başlık');assert.deepEqual(request.payload.allowed_mentions,{parse:[]});assert.ok(request.address.endsWith('?wait=true'));
  assert.throws(()=>scheduleRequest('x','2026-11-15T10:00:01Z',request.address,draft,now));assert.throws(()=>scheduleRequest('x','invalid',request.address,draft,now));assert.throws(()=>scheduleRequest('x','2026-11-15T12:00:00Z','https://evil.com/a',draft,now));
});

test('Sound upload destinations exclude missing permissions and include owners, administrators and expression creators',()=>{
 for(const g of [{permissions:'0'},{permissions:'1073741824'},{}, {permissions:'invalid'}])assert.equal(canUploadSound(g,'300'),false);
 for(const g of [{owner:true},{owner_id:'300'},{permissions:'8'},{permissions:String(1n<<43n)}])assert.equal(canUploadSound(g,'300'),true);
});
test('Live channel state flags are stripped while writable settings survive and hidden channels fail',()=>{
 const channel={id:'100',type:0,name:'general',position:0,permission_overwrites:[],flags:4096};
 assert.equal(portableChannel(channel).flags,0);assert.equal(channel.flags,4096);
 assert.equal(portableChannel({...channel,type:15,flags:4096|16}).flags,16);
 assert.equal(portableChannel({...channel,type:16,flags:32768|4096}).flags,32768);
 assert.throws(()=>portableChannel({...channel,flags:131072}),/gizlenmiş/);
 assert.equal(channelSettingsMatch({...channel,flags:0},channel),true);
});
