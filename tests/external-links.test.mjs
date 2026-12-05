import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';
import ts from 'typescript';

async function fixture(native=true,fail=false) {
 const module={exports:{}},listeners=new Map(),calls=[],errors=[];
 class Element { constructor(href,download=false){this.href=href;this.download=download;} closest(){return this;} hasAttribute(name){return name==='download'&&this.download;} }
 const source=await readFile(new URL('../src/external-links.ts',import.meta.url),'utf8');
 vm.runInNewContext(ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText,{
  module,exports:module.exports,URL,Element,location:{href:'http://tauri.localhost/',origin:'http://tauri.localhost'},
  document:{addEventListener:(name,fn)=>listeners.set(name,fn),removeEventListener:name=>listeners.delete(name)},
  require:name=>{assert.equal(name,'@tauri-apps/api/core');return {isTauri:()=>native,invoke:async(command,args)=>{calls.push({command,args});if(fail)throw Error('Browser unavailable');}};}
 });
 const dispose=module.exports.installExternalLinks(message=>errors.push(message));
 return {listeners,calls,errors,dispose,click(href,options={}){let prevented=false;listeners.get(options.middle?'auxclick':'click')?.({button:options.middle?1:0,defaultPrevented:false,target:new Element(href,options.download),preventDefault(){prevented=true;}});return prevented;}};
}
test('VirusTotal report and API links use the native default browser command',async()=>{
 const f=await fixture();
 for(const href of ['https://www.virustotal.com/gui/file/'+'a'.repeat(64),'https://www.virustotal.com/gui/my-apikey'])assert.equal(f.click(href),true);
 assert.equal(f.click('https://example.com/',{middle:true}),true);
 assert.equal(f.calls.length,3);assert.equal(f.calls[0].command,'open_external');assert.equal(f.calls[0].args.url,'https://www.virustotal.com/gui/file/'+'a'.repeat(64));
 f.dispose();assert.equal(f.listeners.size,0);
});
test('Internal navigation, Blob downloads and browser preview keep normal behavior',async()=>{
 const f=await fixture();
 for(const href of ['http://tauri.localhost/#details','blob:http://tauri.localhost/fixture','data:text/plain,test'])assert.equal(f.click(href),false);
 assert.equal(f.click('https://example.com/file',{download:true}),false);assert.equal(f.calls.length,0);
 const browser=await fixture(false);assert.equal(browser.listeners.size,0);
});
test('Default browser failures are shown instead of silently losing the click',async()=>{
 const f=await fixture(true,true);assert.equal(f.click('https://www.virustotal.com/gui/my-apikey'),true);await new Promise(setImmediate);
 assert.match(f.errors[0],/Browser unavailable/);
});
