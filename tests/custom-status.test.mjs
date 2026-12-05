import test from 'node:test';
import assert from 'node:assert/strict';
import {customStatusPayload} from '../src/custom-status.ts';
import {DiscordClient} from '../src/discord.ts';

test('Özel durum taslağı yalnız metin/Unicode emoji içerir; kaldırma açıkça ayrılır', () => {
  assert.deepEqual(customStatusPayload('Yerel deneme', ' 🌿 '), {custom_status:{text:'Yerel deneme',emoji_name:'🌿'}});
  assert.deepEqual(customStatusPayload('', '', true), {custom_status:null});
  for (const [text,emoji] of [['',''],['x'.repeat(129),''],['satır\niki',''],['x','<:test:123>']])
    assert.throws(()=>customStatusPayload(text,emoji));
});
test('Özel durum 200 yanıtında metin ve emoji doğrulanır; belirsiz sonuç tekrar edilmez', async () => {
  let calls=0;
  const api=new DiscordClient('fixture-only', async (url,init)=>{
    calls++;
    assert.equal(url,'https://discord.com/api/v10/users/@me/settings');
    assert.equal(init.method,'PATCH');
    return Response.json(JSON.parse(init.body));
  });
  assert.equal(await api.customStatus('Test','🌿',false,new AbortController().signal),'updated');
  assert.equal(await api.customStatus('','',true,new AbortController().signal),'updated');
  assert.equal(calls,2);
  let unknown=0;
  const ambiguous=new DiscordClient('fixture-only',async()=>{unknown++;return Response.json({custom_status:{text:'Farklı'}})});
  await assert.rejects(ambiguous.customStatus('Test','',false,new AbortController().signal),/doğrulanamadı/);
  assert.equal(unknown,1);
});
test('Bot özel durumu, geçersiz taslak ve önceden iptal ağ isteği başlatmaz',async()=>{
  let calls=0;
  const transport=async()=>{calls++;return new Response(null,{status:204})};
  const api=new DiscordClient('fixture-only',transport);
  await assert.rejects(new DiscordClient('Bot fixture-only',transport).customStatus('Test','',false,new AbortController().signal),/kullanıcı hesabı/);
  await assert.rejects(api.customStatus('','',false,new AbortController().signal));
  const control=new AbortController();control.abort();
  await assert.rejects(api.customStatus('Test','',false,control.signal));
  assert.equal(calls,0);
});
