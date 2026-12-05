import test from 'node:test';
import assert from 'node:assert/strict';
import {terminalTool} from '../src/terminal-tools.ts';
import {executeCommand, safeCommandHistory} from '../src/commands.ts';

test('V1 tool aliases open pages; unsupported mutation arguments never execute',async()=>{
  let calls=0;const services={tool:async()=>{calls++;return 'ok';}};
  assert.equal((await executeCommand('transcript',services)).navigate,'Konuşmalar');
  assert.equal((await executeCommand('messagecleaner',services)).navigate,'Dm Temizleyici');
  assert.equal((await executeCommand('/friends list',services)).text,'ok');
  await assert.rejects(executeCommand('servercloner 123 456',services),/ekranında/);
  assert.equal(calls,1);
  assert.equal(safeCommandHistory('webhook https://secret'), 'webhook [gizli parametreler]');
});
test('Terminal queries validate scope and work without native Discord writes',async()=>{
  const calls=[];const context={native:async()=>{throw Error('Unexpected native');},client:{
    get:async path=>{calls.push(path);return [{id:'12',name:'Example',permissions:'0'}];},
    guilds:async()=>[{id:'10',name:'Guild'}]
  }};
  assert.match(await terminalTool('roles',['10','csv'],context),/Example/);
  assert.deepEqual(calls,['/guilds/10/roles']);
  await assert.rejects(terminalTool('roles',['10','invalid'],context),/Kullanım/);
  await assert.rejects(terminalTool('friends',['remove','12'],context),/Kullanım/);
  assert.match(await terminalTool('lookup',['snowflake','123'],{native:context.native}),/2015/);
  let theme; assert.match(await terminalTool('settings',['dark'],{native:context.native,setTheme:v=>theme=v}),/dark/);
  assert.equal(theme,'dark');
});
