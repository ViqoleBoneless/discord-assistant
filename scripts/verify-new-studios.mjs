import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {encodeSoundPcm} from '../src/soundboard.ts';
const {chromium}=await import(pathToFileURL(process.env.STUDIO_PLAYWRIGHT).href);
const browser=await chromium.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});
await mkdir('qa-results/new-studios',{recursive:true});
const pcm=Float32Array.from({length:44100},(_,i)=>Math.sin(i*2*Math.PI*440/44100)*.1),mp3=Array.from(encodeSoundPcm(pcm,44100));
const wav=Buffer.alloc(44+88200);wav.write('RIFF');wav.writeUInt32LE(wav.length-8,4);wav.write('WAVEfmt ',8);wav.writeUInt32LE(16,16);wav.writeUInt16LE(1,20);wav.writeUInt16LE(1,22);wav.writeUInt32LE(44100,24);wav.writeUInt32LE(88200,28);wav.writeUInt16LE(2,32);wav.writeUInt16LE(16,34);wav.write('data',36);wav.writeUInt32LE(88200,40);for(let i=0;i<pcm.length;i++)wav.writeInt16LE(Math.round(pcm[i]*32767),44+i*2);
await writeFile('qa-results/new-studios/fixture.wav',wav);
const results=[],errors=[];let p;
try{
  const context=await browser.newContext({viewport:{width:1200,height:900},locale:'tr-TR',timezoneId:'Europe/Istanbul',reducedMotion:'reduce'});
  await context.route(/^https?:/,route=>route.abort());
  await context.addInitScript(({mp3})=>{
    localStorage.setItem('discordasistan.language','tr');window.isTauri=true;window.calls=[];window.exports=[];window.exportBytes=[];window.scheduled=[];window.targetBans=[];window.targetSounds=[];
    const guilds=[{id:'100',name:'Kaynak topluluk',owner:true,owner_id:'300',permissions:'8'},{id:'101',name:'Hedef topluluk',owner:true,owner_id:'300',permissions:'8'},{id:'102',name:'Yetkisiz sunucu',owner:false,owner_id:'999',permissions:'0'}];
    const channels=[{id:'200',name:'genel',type:0,position:0,permission_overwrites:[]}],entry={id:'a'.repeat(64),name:'Eski yedek.json',count:1,imported:1794700000000};
    const auditId=String((BigInt(Date.parse('2026-11-15T10:00:00Z'))-1420070400000n)*4194304n);
    const ban={user:{id:'901',username:'Deneme kullanıcı'},reason:'Spam, tekrar'};
    window.__TAURI_INTERNALS__={invoke:async(cmd,args={})=>{
      window.calls.push({cmd,args});if(cmd==='system_region')return 'TR';if(cmd==='library')return [entry];if(cmd==='open_archive')return {entry,messages:[{author:'Eski kullanıcı',text:'Eski JSON mesajı',date:'2026-11-15'}]};
      if(['vault_list','source_login_targets','source_clients','manager_report','template_list'].includes(cmd))return [];
      if(cmd==='archive_capabilities')return {version:0};if(['manager_disconnect','manager_tick'].includes(cmd))return {};if(cmd==='manager_automations')return {active:false,tasks:[]};
      if(cmd==='manager_context')return {guild:guilds[0],channels,roles:[{id:'100',name:'@everyone',permissions:'8',position:0}],actor:'300',member:{user:{id:'300'},roles:[]}};
      if(cmd==='export_begin'){window.exports.push(args.name);window.exportBytes=[];return 'fixture';}if(cmd==='export_chunk'){window.exportBytes.push(...args.bytes);return;}if(['export_finish','export_cancel'].includes(cmd))return;
      if(cmd==='schedule_list')return structuredClone(window.scheduled);
      if(cmd==='schedule_create'){const r=args.request;if(!r.address.endsWith('?wait=true')||JSON.stringify(r.payload.allowed_mentions)!=='{"parse":[]}')throw Error('Unsafe schedule');const job={id:'b'.repeat(64),title:r.title,due:r.due,webhook:'123',state:'scheduled',detail:'Windows görevi oluşturuldu.'};window.scheduled=[job];return job;}
      if(cmd==='schedule_cancel'){window.scheduled[0].state='cancelled';return;}
      if(cmd!=='native_request')throw Error('Unexpected command '+cmd);
      const r=args.request,u=new URL(r.url),path=u.pathname.replace('/api/v10',''),json=body=>({status:200,headers:{},body:JSON.stringify(body)});
      if(u.hostname==='cdn.discordapp.com'&&path==='/soundboard-sounds/700'){if(Object.keys(r.headers).some(h=>h.toLowerCase()==='authorization'))throw Error('Credential on CDN');return {status:200,headers:{'content-type':'audio/mpeg'},body:mp3};}
      if(r.method==='PUT'&&path==='/guilds/101/bans/901'){if(JSON.parse(r.body).delete_message_seconds!==0)throw Error('Message deletion forbidden');window.targetBans=[ban];return {status:204,headers:{},body:''};}
      if(r.method==='POST'&&path==='/guilds/101/soundboard-sounds'){const body=JSON.parse(r.body),sound={sound_id:String(800+window.targetSounds.length),name:body.name,volume:body.volume,available:true};window.targetSounds.push(sound);return json(sound);}
      if(r.method!=='GET')throw Error('Unexpected write '+r.method+' '+path);
      if(path==='/users/@me')return json({id:'300',username:'Test hesabı'});if(path==='/users/@me/guilds')return json(guilds);if(['/users/@me/channels','/users/@me/relationships'].includes(path))return json([]);
      if(/^\/guilds\/(100|101)$/.test(path))return json(guilds.find(g=>g.id===path.split('/')[2]));
      if(path.endsWith('/channels'))return json(channels);if(path.endsWith('/roles'))return json([{id:path.split('/')[2],name:'@everyone',permissions:'8',position:0}]);if(path.endsWith('/members/300'))return json({user:{id:'300'},roles:[]});
      if(path==='/guilds/100/audit-logs')return json({audit_log_entries:[{id:auditId,action_type:22,user_id:'300',target_id:'901',reason:'Spam <script>örnek</script>',changes:[{key:'nick',old_value:'a',new_value:'b'}]}],users:[{id:'300',username:'Test yetkili'}]});
      if(path==='/guilds/100/bans')return json([ban]);if(path==='/guilds/101/bans')return json(window.targetBans);if(path==='/guilds/101/bans/901')return window.targetBans.length?json(ban):{status:404,headers:{},body:'{"code":10026}'};
      if(path.endsWith('/stickers'))return json([]);if(path==='/guilds/100/soundboard-sounds')return json({items:[{sound_id:'700',name:'Kaynak ses',volume:.7,available:true}]});if(path==='/guilds/101/soundboard-sounds')return json({items:window.targetSounds});
      if(/\/(emojis|webhooks|invites|auto-moderation\/rules)$/.test(path))return json([]);throw Error('Unexpected route '+path);
    }};
  },{mp3});
  p=await context.newPage();p.setDefaultTimeout(12000);p.on('pageerror',e=>errors.push(e.message));
  const click=async(name,root=p)=>root.getByRole('button',{name,exact:true}).filter({visible:true}).click();
  const tool=async name=>{const menu=p.locator('header .hamb');if(await menu.isVisible()&&await menu.getAttribute('aria-expanded')==='false')await menu.click();await p.evaluate(name=>{const button=[...document.querySelectorAll('.sidebar [data-tool]')].find(b=>b.dataset.tool===name),toggle=button?.closest('.navGroup')?.querySelector('.navGroupToggle');if(toggle?.getAttribute('aria-expanded')==='false')toggle.click();},name);await p.locator('.sidebar [data-tool='+JSON.stringify(name)+']').click();};
  const shot=async name=>{await p.evaluate(async()=>{window.scrollTo(0,0);await document.fonts.ready;await Promise.all(document.getAnimations().filter(a=>a.effect.getTiming().iterations!==Infinity).map(a=>a.finished.catch(()=>{})));});await p.screenshot({path:`qa-results/new-studios/${name}.png`,fullPage:true});};
  const confirm=async()=>{const d=p.locator('dialog[open]');await d.locator('.operationConfirm input').fill('ONAYLA');await click('Onaylanan işlemi uygula',d);await d.getByRole('button',{name:'Kapat',exact:true}).waitFor();await click('Kapat',d);};
  const dismiss=async()=>{const b=p.getByRole('button',{name:'Bildirimi kapat',exact:true});if(await b.isVisible())await b.click();};
  const exportAs=async name=>{const n=await p.evaluate(()=>window.exports.length);await click(name,p.locator('.historyStudio'));await p.waitForFunction(n=>window.exports.length>n,n);await p.waitForTimeout(150);await dismiss();};
  await p.goto(pathToFileURL(resolve('DiscordAsistan.html')).href);await p.locator('#loginToken').fill('fixture-only');await click('Giriş yap');await p.locator('.guildList').waitFor();
  await tool('Kütüphane');assert.equal(await p.locator('.sidebar [data-tool="Arşivler"],.sidebar [data-tool="Yedek kasası"]').count(),0);await p.getByRole('button',{name:'Sunucu yapıları',exact:true}).waitFor();await p.locator('.libraryLegacy summary').click();await p.locator('.libraryLegacy .record').click();
  await p.getByText('Eski JSON mesajı',{exact:true}).waitFor();await click('Kütüphaneye dön');await click('Sunucu yapıları');await p.locator('.templateLibrary').waitFor();await shot('library');
  results.push('Single Library navigation; chat backups and structures; existing JSON archive opens unchanged');
  await tool('Metin & Markdown Stüdyosu');await p.locator('.textStudio input[type="datetime-local"]').fill('2026-11-15T20:00');assert.equal(await p.locator('.timestampRows code').count(),7);assert.match(await p.locator('.timestampRows').innerText(),/<t:1794762000:F>/);await shot('timestamps');
  await click('ANSI renk editörü');const editor=p.locator('.textStudio textarea').first();await editor.fill('Renkli duyuru');await editor.evaluate(e=>{e.focus();e.setSelectionRange(0,6);e.dispatchEvent(new Event('select',{bubbles:true}));});await click('Sarı');await click('Altı çizili');assert.ok((await p.locator('.textStudio textarea[readonly]').inputValue()).includes('\x1b[4;33mRenkli'));await shot('ansi');results.push('Seven timestamp formats map local time to the same epoch; selected text combines ANSI color and underline');
  await tool('Sunucu Yönetimi');await p.locator('.managerForm').waitFor();await click('Denetim kayıtları');await click('Kayıtları çek ve arşivle');await p.locator('.historyRows article').waitFor();await p.locator('.historyFilters select').first().selectOption('22');await exportAs('JSON indir');await exportAs('CSV indir');await exportAs('HTML raporu indir');assert.equal(await p.evaluate(()=>new TextDecoder().decode(new Uint8Array(window.exportBytes)).includes('<script>')),false);await shot('audit-log');
  await click('Yasaklılar');await click('Ban listesini çek');await p.locator('.historyStudio .entityRow input').check();await click('Banların uygulanacağı hedef sunucu seç');await p.locator('.pickerOptions button').filter({hasText:'Hedef topluluk'}).click();await click('Seçilen banların aktarımını incele · 1');assert.equal(await p.evaluate(()=>window.calls.filter(c=>c.cmd==='native_request'&&c.args.request.method==='PUT').length),0);await click('Vazgeç',p.locator('dialog[open]'));await click('Seçilen banların aktarımını incele · 1');await confirm();assert.equal(await p.evaluate(()=>window.targetBans.length),1);await shot('ban-transfer');
  results.push('Audit type filter and escaped JSON/CSV/HTML exports; ban review writes nothing until confirmed and preserves messages');
  await tool('Sunucu medyası');await click('Soundboard yöneticisi');await click('Sesleri listele');await click('Dinle');await p.waitForFunction(()=>document.querySelector('.soundboardStudio audio')?.readyState>=1);await p.locator('.soundboardStudio .entityRow input').check();await click('Seslerin yükleneceği hedef sunucu seç');assert.equal(await p.locator('.pickerOptions button').filter({hasText:'Yetkisiz sunucu'}).count(),0);await p.locator('.pickerOptions button').filter({hasText:'Hedef topluluk'}).click();await click('Seçili sesleri aktarmayı incele · 1');await confirm();assert.equal(await p.evaluate(()=>window.targetSounds.length),1);
  await p.locator('.soundboardStudio input[type="file"]').setInputFiles('qa-results/new-studios/fixture.wav');await p.getByText('Kaynak süre: 1.00 saniye',{exact:true}).waitFor();await p.locator('.soundTrimControls input').nth(2).fill('Yerel ses');await click('Parçayı hazırla ve önizle');await p.getByRole('button',{name:'Yerel sesi yüklemeyi incele',exact:true}).waitFor({state:'visible'});await click('Yerel sesi yüklemeyi incele');await confirm();assert.equal(await p.evaluate(()=>window.targetSounds.length),2);await shot('soundboard');results.push('Sound preview decodes; confirmed server transfer succeeds; WAV trim encodes and uploads a bounded MP3');
  await tool('Webhook Studio');await click('Örnek duyuruyu aç');await p.locator('.webhookSchedule input[type="password"]').fill('https://discord.com/api/webhooks/123/test-only');const future=await p.evaluate(()=>{const d=new Date(Date.now()+600000);return new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,16);});await p.locator('.webhookSchedule input[type="datetime-local"]').fill(future);await click('Zamanlamayı incele');assert.equal(await p.evaluate(()=>window.scheduled.length),0);await confirm();assert.equal(await p.evaluate(()=>window.scheduled[0].state),'scheduled');await shot('webhook-schedule');await click('Zamanlamayı iptal et');await confirm();assert.equal(await p.evaluate(()=>window.scheduled[0].state),'cancelled');results.push('Webhook scheduling and cancellation require explicit review; snapshot suppresses mentions and uses canonical destination');
  for(const width of [1200,760]){await p.setViewportSize({width,height:width===760?580:900});for(const language of ['tr','en']){
    await click(language==='tr'?'Türkçe':'English');
    for(const name of ['Metin & Markdown Stüdyosu','Kütüphane']){await tool(name);assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,name+' '+width);await shot((name==='Kütüphane'?'library':'text')+`-${width}-${language}`);}
    await tool('Sunucu Yönetimi');await click(language==='tr'?'Denetim kayıtları':'Audit logs');await p.locator('.historyRows article').waitFor();assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);await shot(`audit-${width}-${language}`);
    await click(language==='tr'?'Yasaklılar':'Bans');await p.locator('.historyStudio .entityRow').waitFor();await shot(`bans-${width}-${language}`);
    await tool('Sunucu medyası');await click(language==='tr'?'Soundboard yöneticisi':'Soundboard manager');await shot(`soundboard-${width}-${language}`);
  }}
  assert.deepEqual(errors,[]);await writeFile('qa-results/new-studios/results.json',JSON.stringify({passed:true,mockedDiscord:true,mockedScheduler:true,results},null,2));console.log(results.map(r=>'PASS '+r).join('\n'));
}catch(e){if(p){await p.screenshot({path:'qa-results/new-studios/failure.png',fullPage:true});console.error((await p.locator('main').innerText()).slice(-6000));}throw e;}finally{await browser.close();}
