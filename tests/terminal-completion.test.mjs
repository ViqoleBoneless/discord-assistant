import test from 'node:test';
import assert from 'node:assert/strict';
import {commandSuggestions, executeCommand} from '../src/commands.ts';
test('Terminal tamamlama Türkçe bölüm adlarını ve yönetim komutlarını bulur, hiçbir komut çalıştırmaz', () => {
  assert.deepEqual(commandSuggestions('GİT AR'), ['git arşivler', 'git arkadaşlar']);
  assert.ok(commandSuggestions('channel-bulk').includes('channel-bulk-create'));
  assert.deepEqual(commandSuggestions('git arşivler'), []);
  assert.deepEqual(commandSuggestions(''), []);
  assert.deepEqual(commandSuggestions('channel-bulk-create 100 deneme'), []);
});
test('Uzun yönetim taslağı 160 karakterde kesilmeden incelenmeye gönderilir', async () => {
  const names = 'kanal'.repeat(45);
  const services = {archives:async()=>[],backups:async()=>[],jobs:()=>[],rpc:async()=>({connected:false,application_id:null})};
  const r = await executeCommand(`channel-bulk-create 100 "${names}" text`, services);
  assert.equal(r.managerDraft.values.names, names);
  assert.equal(r.navigate, 'Sunucu Yönetimi');
});
