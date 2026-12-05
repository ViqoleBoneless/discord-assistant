import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';
import ts from 'typescript';
test('Native bridge fixes destination and limits request methods, paths and body size',async()=>{
 const source=await readFile(new URL('../public/plugins/DiscordAsistanLogin/native.ts',import.meta.url),'utf8');
 const module={exports:{}},calls=[];
 const request=(options,respond)=>{
  const req={on(){return req;},setTimeout(){return req;},destroy(){},end(body){
   calls.push({options,body});const events={};const res={statusCode:202,setEncoding(){},on(name,fn){events[name]=fn;return res;}};
   respond(res);events.data?.('{}');events.end?.();
  }};return req;
 };
 vm.runInNewContext(ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText,{module,exports:module.exports,Buffer,Error,Promise,require:name=>{assert.equal(name,'http');return {request};}});
 const bridge=module.exports.bridgeRequest;
 for(const [path,body] of [['http://evil.test'],['/health','{}'],['/auth'],['/decline','a'.repeat(4097)],['/other'],['/online-members','a'.repeat(4_000_001)]])await assert.rejects(bridge(null,path,body));
 assert.equal(calls.length,0);
 await bridge(null,'/health');await bridge(null,'/auth','{"nonce":"fixture","automatic":false}');
 assert.equal(calls[0].options.hostname,'127.0.0.1');assert.equal(calls[0].options.port,48231);assert.equal(calls[0].options.method,'GET');
 assert.equal(calls[1].options.method,'POST');assert.equal(calls[1].options.headers['Content-Length'],Buffer.byteLength(calls[1].body));
 await bridge(null,'/online-members');await bridge(null,'/online-members','ciphertext');
 assert.deepEqual(calls.slice(2).map(({options})=>[options.hostname,options.port,options.method]),[
   ['127.0.0.1',48233,'GET'],['127.0.0.1',48233,'POST']
 ]);
});
