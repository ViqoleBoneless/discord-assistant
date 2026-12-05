import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {unzipSync, strFromU8} from 'fflate';
import {makeBackup, advancePage} from '../src/backups.ts';
import {exportBackup} from '../src/backup-export.ts';
import {transcriptMessage, transcriptData, transcriptRuntime} from '../src/transcript-viewer.ts';

test('Discord transcript preserves rich content without interpreting archived script or URLs',()=>{
  const html=transcriptMessage({id:'4',content:'**kalın** <img src=x onerror=alert(1)> [zararlı](javascript:alert(1))',timestamp:'2026-11-08T10:00:00Z',author:{id:'1',username:'<script>name</script>'},embeds:[{title:'<img>',description:'**embed**',fields:[{name:'alan',value:'`kod`'}]}],components:[{type:10,content:'bileşen'},{type:2,label:'hata',url:'javascript:alert(1)'}],referenced_message:{author:{username:'Önceki'},content:'yanıt'}} ,[]);
  assert.match(html,/<strong>kalın<\/strong>/);
  assert.match(html,/&lt;img src=x onerror=alert\(1\)&gt;/);
  assert.match(html,/&lt;script&gt;name/);
  assert.match(html,/<strong>embed<\/strong>/);
  assert.match(html,/bileşen/);
  assert.match(html,/Yanıt: Önceki/);
  assert.doesNotMatch(html,/<script|href="javascript:|<img src=x/);
  assert.match(transcriptMessage({id:'5', content:'Eski mesaj', timestamp:'', author:{username:'Arşiv'}}, []), /data-tone="0"/);
  const data=transcriptData({text:'</script><script>alert(1)</script>\u2028'});
  assert.doesNotMatch(data,/<script|<\/script/);
  assert.equal(JSON.parse(data).text,'</script><script>alert(1)</script>\u2028');
  assert.doesNotThrow(()=>new vm.Script(transcriptRuntime));
});

test('ZIP includes one local HTML reader and retains the original JSON',async()=>{
  let job=makeBackup('1',{id:'2',name:'Test'},[{id:'3',name:'genel'},{id:'5',name:'diğer'}],false);
  const pages=[];
  for(const channel of ['3','5']) {
    const result=advancePage(job,channel,[{id:channel==='3'?'9':'8',timestamp:'2026-11-08T10:00:00Z',author:{id:'1',username:'Test'},content:'<script>safe</script>'}]);
    job=result.job;pages.push(result.page);
  }
  job.phase='done';
  const files=unzipSync((await exportBackup(job,pages,[])).bytes);
  assert.ok(files['messages/3/page-00001.json']);
  assert.deepEqual(Object.keys(files).filter(name=>name.endsWith('.html')), ['index.html']);
  assert.ok(files['viewer/style.css']);
  const index=strFromU8(files['index.html']);
  assert.match(index,/id="analysisButton"/);
  assert.match(index,/id="query"/);
  assert.match(index,/viewer\/app.js/);
  assert.match(index,/id="moreMessages"/);
  assert.doesNotMatch(index,/Önceki|Sonraki/);
  const window={}; vm.runInNewContext(strFromU8(files['viewer/catalog.js']),{window});
  assert.equal(window.transcriptCatalog.channels.length,2);
  assert.equal(window.transcriptCatalog.pages.length,2);
  let received;window.transcriptPage=rows=>received=rows;
  vm.runInNewContext(strFromU8(files['viewer/data/3/page-00001.js']),{window});
  assert.equal(received[0].text,'<script>safe</script>');
  assert.doesNotMatch(received[0].html,/<script>/);
  assert.match(strFromU8(files['viewer/app.js']),/createElement\('script'\)/);
  assert.doesNotMatch(strFromU8(files['viewer/app.js']),/fetch\(/);
});

test('a DM transcript includes rich content, local media and deduplicated profile photos', async () => {
  const png = new Blob([new Uint8Array([1, 2, 3])]);
  const avatarPng = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/l9sAAAAASUVORK5CYII=', 'base64');
  const calls = [];
  const hash = 'a'.repeat(32);
  let job = makeBackup('1', {id:'1', name:'Test DM'}, [{id:'3', name:'Test DM'}], true);
  const message = {
    id:'9', timestamp:'2026-11-08T10:00:00Z', author:{id:'2', username:'Test', bot:true, avatar:hash},
    content:'# Başlık\n- **kalın** ve *italik*\n<@4> [https://example.com](https://example.com/target)',
    mentions:[{id:'4', username:'<Arşiv>'}],
    embeds:[{title:'Özet', color:0x5865f2, fields:[{name:'Alan', value:'Değer', inline:true}]}],
    components:[{type:17, components:[
      {type:10, content:'**Bileşen**'}, {type:12, items:[{media:{url:'attachment://resim.png'}, description:'Örnek'}]},
      {type:1, components:[{type:3, placeholder:'Seçenekler', options:[{label:'Birinci'}]}]},
    ]}],
    attachments:[{id:'15', filename:'resim.png', size:png.size, url:'https://cdn.discordapp.com/attachments/3/15/resim.png'}],
  };
  const step = advancePage(job, '3', [
    message,
    {id:'8', timestamp:message.timestamp, author:message.author, content:'Aynı kullanıcı'},
    {id:'7', timestamp:message.timestamp, author:{id:'3',username:'Arşiv',avatar:'b'.repeat(32)}, content:'Fotoğrafı erişilemiyor'},
  ]);
  job = {...step.job, phase:'done'};
  const files = unzipSync((await exportBackup(job, [step.page], step.assets.map(asset => ({...asset, status:'saved', data:png})), {
    transport: async (url, init) => {
      assert.equal(init.credentials, 'omit');
      calls.push(url);
      return url.includes('/avatars/2/')
        ? new Response(avatarPng,{headers:{'content-type':'image/png'}})
        : new Response(null,{status:404});
    }
  })).bytes);
  const index = strFromU8(files['index.html']);
  let rows;
  vm.runInNewContext(strFromU8(files['viewer/data/3/page-00001.js']), {window:{transcriptPage:value=>{rows=value;}}});
  const page = rows[2].html;
  assert.match(index, /id="channelTitle">Test DM</);
  assert.doesNotMatch(index, /class="channelRail"/);
  assert.equal(rows[2].day, '8 Kasım 2026');
  assert.deepEqual(calls.sort(), [`https://cdn.discordapp.com/avatars/2/${hash}.png?size=64`,`https://cdn.discordapp.com/avatars/3/${'b'.repeat(32)}.png?size=64`]);
  assert.deepEqual(Buffer.from(files[`viewer/avatars/2-${hash}.png`]), avatarPng);
  assert.match(page, /class="avatar"[^>]*>TE<img src="viewer\/avatars\/2-a+\.png"/);
  assert.doesNotMatch(rows[0].html, /viewer\/avatars/);
  assert.match(page, /<ul><li><strong>kalın<\/strong> ve <em>italik<\/em>/);
  assert.match(page, /class="mention">@&lt;Arşiv&gt;/);
  assert.match(page, /<a href="https:\/\/example\.com\/target"[^>]*>https:\/\/example\.com<\/a>/);
  assert.match(page, /--card-accent:#5865f2/);
  assert.match(page, /class="componentCard"/);
  assert.match(page, /class="componentGallery"><figure><img loading="lazy" src="attachments\/3\/15_resim\.png"/);
  assert.match(page, /<summary>Seçenekler<\/summary><ul><li>Birinci/);
  assert.doesNotMatch(page, /cdn\.discordapp\.com/);
});
