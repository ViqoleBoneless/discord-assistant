import test from 'node:test';
import assert from 'node:assert/strict';
import {saveBlob} from '../src/file-save.ts';

test('Native save chunks bytes, commits once and cancels on failure without fallback', async () => {
  const calls=[]; globalThis.isTauri=true;
  globalThis.window={isTauri:true, dispatchEvent(){}, __TAURI_INTERNALS__:{invoke:async(command,args)=>{
    calls.push({command,args}); return command==='export_begin'?'ticket':undefined;
  }}};
  const bytes=new Uint8Array(600000).fill(123);
  assert.equal(await saveBlob('test.zip',new Blob([bytes])),true);
  assert.deepEqual(calls.map(c=>c.command),['export_begin','export_chunk','export_chunk','export_chunk','export_finish']);
  assert.equal(calls.filter(c=>c.command==='export_chunk').reduce((sum,c)=>sum+c.args.bytes.length,0),bytes.length);
  calls.length=0;
  window.__TAURI_INTERNALS__.invoke=async command=>{calls.push(command);return null;};
  assert.equal(await saveBlob('cancel.json',new Blob(['no'])),false);
  assert.deepEqual(calls,['export_begin']);
  calls.length=0;
  window.__TAURI_INTERNALS__.invoke=async command=>{calls.push(command);if(command==='export_begin')return 'ticket';if(command==='export_chunk')throw Error('Disk full');};
  assert.equal(await saveBlob('failure.zip',new Blob(['no'])),false);
  assert.deepEqual(calls,['export_begin','export_chunk','export_cancel']);
  delete globalThis.window; delete globalThis.isTauri;
});
