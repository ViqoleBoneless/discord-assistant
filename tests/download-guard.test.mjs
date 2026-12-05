import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';
import ts from 'typescript';

async function nativeFixture() {
 const source=await readFile(new URL('../public/plugins/DiscordAsistanLogin/native.ts',import.meta.url),'utf8');
 const calls=[],listeners=new Map(),module={exports:{}};
 let enabled=true,online=true,now=10000;
 const session={on(name,fn){listeners.set(name,fn);},removeListener(name,fn){if(listeners.get(name)===fn)listeners.delete(name);}};
 const request=(options,respond)=>{
  const req={on(){return req;},setTimeout(){return req;},destroy(){},end(body){
   calls.push({options,body});if(!online)throw Error('Offline');
   const events={},res={statusCode:options.path==='/capture'?202:200,setEncoding(){},on(name,fn){events[name]=fn;return res;}};
   respond(res);events.data?.(JSON.stringify(options.path==='/health'?{app:'DiscordAsistanDownloadGuard',enabled,nonce:'fixture'}:{id:'1'}));events.end?.();
  }};return req;
 };
 vm.runInNewContext(ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText,{module,exports:module.exports,Buffer,Error,Promise,URL,Date:{now:()=>now},require:name=>{assert.equal(name,'http');return {request};}});
 return {api:module.exports,calls,listeners,event:{sender:{session}},disable:()=>enabled=false,offline:()=>online=false,expire:()=>now+=7000};
}
test('Discord download is stopped before capture; other sites and CDN avatars continue',async()=>{
 const f=await nativeFixture();assert.equal((await f.api.downloadGuardPulse(f.event)).enabled,true);
 let blocked=0;
 for(const url of ['https://example.com/file.exe','https://cdn.discordapp.com/avatars/1/2.png','https://cdn.discordapp.com.evil.test/attachments/1/2/a.exe'])f.listeners.get('will-download')({preventDefault(){blocked++;}},{getURL:()=>url});
 assert.equal(blocked,0);
 f.listeners.get('will-download')({preventDefault(){blocked++;}},{getURL:()=> 'https://cdn.discordapp.com/attachments/1/2/a.exe?ex=123&hm=abc'});
 assert.equal(blocked,1);await new Promise(setImmediate);
 assert.equal(f.calls.at(-1).options.path,'/capture');assert.equal(f.calls.at(-1).options.hostname,'127.0.0.1');assert.equal(f.calls.at(-1).options.port,48232);
 assert.equal(JSON.parse(f.calls.at(-1).body).nonce,'fixture');
 f.api.downloadGuardStop();assert.equal(f.listeners.size,0);
});
test('Disabled, offline and expired guard never hijacks a download',async()=>{
 for(const mode of ['disable','offline','expire']){
  const f=await nativeFixture();await f.api.downloadGuardPulse(f.event);f[mode]();if(mode!=='expire')await f.api.downloadGuardPulse(f.event);
  let blocked=false;f.listeners.get('will-download')({preventDefault(){blocked=true;}},{getURL:()=> 'https://cdn.discordapp.com/attachments/1/2/a.exe'});
  assert.equal(blocked,false,mode);await assert.rejects(f.api.downloadGuardCapture(null,'https://cdn.discordapp.com/attachments/1/2/a.exe'));
 }
});
test('Renderer cannot use capture bridge for arbitrary addresses or large inputs',async()=>{
 const f=await nativeFixture();await f.api.downloadGuardPulse(f.event);
 for(const url of ['https://127.0.0.1/attachments/1/2/a','http://cdn.discordapp.com/attachments/1/2/a','https://evil.test/attachments/1/2/a','a'.repeat(4097)])await assert.rejects(f.api.downloadGuardCapture(null,url));
 assert.equal(f.calls.filter(x=>x.options.path==='/capture').length,0);
});
