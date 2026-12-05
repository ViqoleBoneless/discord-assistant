import assert from 'node:assert/strict';
import {mkdir, writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';

if (!process.env.STUDIO_PLAYWRIGHT) throw Error('Set STUDIO_PLAYWRIGHT to the bundled Playwright index.mjs');
const {chromium} = await import(pathToFileURL(process.env.STUDIO_PLAYWRIGHT).href);
const browser = await chromium.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe', headless:true});
await mkdir('qa-results/seven-issues', {recursive:true});
const results = [];
let lastPage;
try {
  const context = await browser.newContext({viewport:{width:1200,height:900},locale:'tr-TR',reducedMotion:'reduce'});
  await context.route(/^https?:/, route => route.abort());
  await context.addInitScript(() => {
    localStorage.setItem('discordasistan.language','tr');
    window.isTauri = true;
    window.calls = []; window.exports = []; window.exportBytes = [];
    const guild = {id:'100',name:'Test topluluğu',owner:true,owner_id:'300',permissions:'8'};
    const channels = [{id:'200',name:'genel',type:0,position:0,permission_overwrites:[]}];
    const roles = [{id:'100',name:'@everyone',permissions:'8',position:0,color:0}];
    const relation = (id,type,username) => ({id,type,user:{id,username}});
    const relationships = [relation('401',1,'Arkadaş'),relation('402',2,'Engellenen'),relation('403',3,'Gelen istek'),relation('404',4,'Giden istek')];
    window.__TAURI_INTERNALS__ = {invoke:async (cmd,args={}) => {
      window.calls.push({cmd,args});
      if (cmd === 'system_region') return 'TR';
      if (['library','vault_list','source_login_targets','source_clients','manager_report','template_list'].includes(cmd)) return [];
      if (cmd === 'archive_capabilities') return {version:0};
      if (cmd === 'manager_disconnect' || cmd === 'manager_tick') return {};
      if (cmd === 'manager_automations') return {active:false,tasks:[]};
      if (cmd === 'manager_context') return {guild,channels,roles,actor:'300',member:{user:{id:'300'},roles:[]}};
      if (cmd === 'security_analyze') return {findings:[],coverage:[],inventory:{roles:1,channels:1,members:0,webhooks:0,invites:0,automod:0,panels:0}};
      if (cmd === 'export_begin') {window.exports.push(args.name);window.exportBytes=[];return 'fixture-export';}
      if (cmd === 'export_chunk') {window.exportBytes.push(...args.bytes);return;}
      if (cmd === 'export_finish') return;
      if (cmd !== 'native_request') throw Error('Unexpected native command: '+cmd);
      const request = args.request;
      if (request.method !== 'GET') throw Error('Unexpected Discord write: '+request.method);
      const url = new URL(request.url), path=url.pathname.replace('/api/v10','');
      const json = value => ({status:200,headers:{},body:JSON.stringify(value)});
      if (path === '/users/@me') return json({id:'300',username:'Test hesabı'});
      if (path === '/users/@me/guilds') return json([guild]);
      if (path === '/users/@me/relationships') return json(relationships);
      if (path === '/users/@me/channels') return json([]);
      if (path === '/guilds/100') return json(guild);
      if (path === '/guilds/100/channels') return json(channels);
      if (path === '/guilds/100/roles') return json(roles);
      if (/^\/guilds\/100\/(emojis|webhooks|invites|auto-moderation\/rules)$/.test(path)) return json([]);
      if (path === '/channels/200/messages') return json(Array.from({length:url.searchParams.has('before')?1:100},(_,i)=>({id:String((url.searchParams.has('before')?500:1000)-i),channel_id:'200',content:'Mesaj '+i,timestamp:'2026-11-15T10:00:00Z',author:{id:'300',username:'Test hesabı'},attachments:[],pinned:false})));
      throw Error('Unexpected Discord route: '+path);
    }};
  });
  const p = await context.newPage(), errors=[];
  lastPage=p;p.setDefaultTimeout(10000);
  p.on('pageerror',error=>errors.push(error.message));
  const click = async name => {
    const route = ({'Toplu Sunucu İşlemleri':'Sunucu çıkıcı','DM ve Arkadaşlar':'Dm Temizleyici'})[name] || name;
    await p.evaluate(route=>{
      const button=[...document.querySelectorAll('.sidebar [data-tool]')].find(b=>b.dataset.tool===route);
      const toggle=button?.closest('.navGroup')?.querySelector('.navGroupToggle');
      if(toggle?.getAttribute('aria-expanded')==='false')toggle.click();
    },route);
    await p.getByRole('button',{name,exact:true}).filter({visible:true}).click();
  };
  const tool = async name => {await click(name);await p.waitForFunction(()=>!document.querySelector('.accountBar')||!document.querySelector('.sidebar button[data-tool][disabled].selected'));};
  const screenshot = async name => {await p.evaluate(async()=>{await document.fonts.ready;await Promise.all(document.getAnimations().filter(a=>a.effect.getTiming().iterations!==Infinity).map(a=>a.finished.catch(()=>{})));});await p.screenshot({path:`qa-results/seven-issues/${name}.png`,fullPage:true});};
  await p.goto(pathToFileURL(resolve('DiscordAsistan.html')).href);
  await p.locator('#loginToken').fill('fixture-only');await click('Giriş yap');
  await p.locator('.guildList button[aria-label="Test topluluğu"]').click();
  await p.locator('.resourceRow').waitFor();
  assert.equal(await p.getByRole('button',{name:'Ayrılmayı incele',exact:true}).count(),0);
  const initialPaths=await p.evaluate(()=>window.calls.filter(c=>c.cmd==='native_request').map(c=>c.args.request.url));
  assert.equal(initialPaths.some(path=>/\/(roles|emojis)$/.test(path)),false);
  results.push('Channel view reads channels only; departure control and obsolete tab paths removed');
  await click('Mesajları aç');await p.locator('.resourcePanel .message').first().waitFor();
  assert.equal(await p.locator('.resourcePanel .inlineChannelBackup').count(),1);
  assert.equal(await p.getByRole('button',{name:'Kütüphaneye kaydet',exact:true}).count(),0);
  await click('Yüklenen 100 mesajı JSON indir');
  await p.waitForFunction(()=>window.calls.some(c=>c.cmd==='export_finish'));
  assert.equal(await p.evaluate(()=>JSON.parse(new TextDecoder().decode(new Uint8Array(window.exportBytes))).length),100);
  assert.equal(await p.evaluate(()=>window.calls.some(c=>c.cmd==='import_backup')),false);
  await click('Daha eski 100 mesajı yükle');await p.getByRole('button',{name:'Yüklenen 101 mesajı JSON indir',exact:true}).waitFor();
  await click('Bildirimi kapat');
  await screenshot('channel-scoped-export');
  results.push('Full backup remains; partial library capture removed; JSON scope follows 100 then 101 loaded messages');
  await tool('Toplu Sunucu İşlemleri');await p.locator('.batchManager').waitFor();
  await p.getByRole('button',{name:'Bildirimleri sessize al',exact:true}).waitFor();
  assert.equal(await p.locator('.sidebar [data-tool="Sunucu çıkıcı"]').innerText(),'Toplu Sunucu İşlemleri');
  results.push('Bulk server actions exposes departure and notification modes under the new label');
  await tool('DM ve Arkadaşlar');await p.locator('.friendRecipients .entityRow').waitFor();
  await p.locator('.friendRecipients input').check();
  await click('Arkadaşlık / İstek Yöneticisi');await p.locator('.friendManagement .entityRow').first().waitFor();
  assert.equal(await p.locator('.friendManagement .entityRow').count(),1);
  assert.equal(await p.locator('.friendManagement input:checked').count(),0);
  assert.equal(await p.locator('.friendManagement > button.primary').count(),1);
  assert.equal(await p.locator('.dmIdLookup').count(),0);
  const groups = p.getByRole('group', {name:'Arkadaşlık ve istekler', exact:true});
  await groups.getByRole('button',{name:'Engellenenler',exact:true}).click();
  assert.equal(await p.locator('.friendManagement .friendRecipients').count(),1);
  assert.ok(await p.getByRole('button',{name:'Engeli kaldırmayı incele',exact:true}).count());
  await groups.getByRole('button',{name:'Arkadaşlar',exact:true}).click();
  await p.locator('.friendManagement input').check();
  for (const action of ['Kaldırmayı incele','Mesajları sil','Engellemeyi incele']) assert.ok(await p.locator('.friendManagement .fieldTools').getByRole('button',{name:action,exact:true}).count());
  await click('DM Mesaj Temizleyici');
  assert.equal(await p.locator('.friendRecipients input:checked').count(),0);
  await click('Arkadaşlık / İstek Yöneticisi');
  await groups.getByRole('button',{name:'İstekler',exact:true}).click();
  assert.equal(await p.locator('.friendManagement .entityRow').count(),2);
  assert.ok(await p.getByRole('button',{name:'İptal etmeyi incele',exact:true}).count());
  await click('Kabul etmeyi incele');
  await p.locator('dialog[open]').waitFor();
  assert.equal(await p.locator('dialog[open] .operationConfirm input').count(),1);
  await click('Vazgeç');
  await screenshot('friends-visible-management');
  results.push('Friend/request/blocked management is visible in its own tab; selections reset between tasks; review still requires confirmation');
  await tool('Sunucu Yönetimi');await p.locator('.managerForm').waitFor();
  assert.equal(await p.getByRole('button',{name:'Özel emoji ekle',exact:true}).count(),0);
  await p.locator('[aria-label="Yönetim işlemi ara"]').fill('emoji');
  assert.equal(await p.locator('.managerActions > button').count(),0);
  await p.locator('[aria-label="Yönetim işlemi ara"]').fill('');await click('Sunucu şablonları');
  await p.getByRole('button',{name:'Sunucu şablonu kaydet',exact:true}).waitFor();
  assert.match(await p.locator('.managerForm').innerText(),/Mesaj ve medya yedekleri/);
  assert.equal(await p.locator('.serverManager .managerTabs').getByRole('button',{name:'Yedekler',exact:true}).count(),0);
  await screenshot('server-structure-templates');
  results.push('Emoji action excluded from management categories and search; structural templates clearly distinguished from message/media backups');
  await tool('Emojiler');await p.locator('.emojiStudio').waitFor();
  await click('Dosyadan');await p.locator('.emojiFileImport').waitFor();
  await tool('Güvenlik');await p.locator('.securityStudio').waitFor();
  results.push('Independent emoji import and security tools remain reachable');
  await tool('DM ve Arkadaşlar');await click('Arkadaşlık / İstek Yöneticisi');
  for (const width of [1200,760]) for (const language of ['tr','en']) {
    await p.setViewportSize({width,height:width===760?580:900});
    await click(language==='tr'?'Türkçe':'English');
    assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,`${width}px ${language}`);
    assert.equal(await p.locator('.sidebar [data-tool="Dm Temizleyici"]').innerText(),language==='tr'?'DM ve Arkadaşlar':'DMs and Friends');
    assert.equal(await p.locator('.friendManagement .entityRow').count(),1);
    await screenshot(`friends-${width}-${language}`);
  }
  await p.keyboard.press('Control+k');await p.locator('.commandPalette input').fill('Bulk Server Actions');
  await p.getByRole('option',{name:'Bulk Server Actions',exact:true}).waitFor();await p.keyboard.press('Enter');
  await p.locator('.batchManager').waitFor();
  await click('Türkçe');
  for (const view of ['Arkadaşlar','Toplu işlemler']) {
    await p.evaluate(view=>window.dispatchEvent(new CustomEvent('studio-task-navigation',{detail:{page:'Discord',view}})),view);
    await p.locator(view==='Arkadaşlar'?'.friendsPanel':'.batchManager').waitFor();
  }
  assert.equal(await p.evaluate(()=>window.calls.filter(c=>c.cmd==='native_request'&&c.args.request.method!=='GET').length),0);
  assert.deepEqual(errors,[]);
  results.push('TR/EN at 1200/760px, English tool search and legacy saved-task routes pass; zero Discord writes');
  await writeFile('qa-results/seven-issues/results.json',JSON.stringify({passed:true,mockServices:true,results},null,2));
  console.log(results.map(s=>'PASS '+s).join('\n'));
} catch(error) {
  if(lastPage){await lastPage.screenshot({path:'qa-results/seven-issues/failure.png',fullPage:true});console.error(await lastPage.locator('.friendManagement').evaluateAll(nodes=>nodes.map(node=>{const rows=[];for(let el=node;el;el=el.parentElement){const style=getComputedStyle(el);rows.push({tag:el.tagName,class:el.className,hidden:el.hidden,display:style.display,visibility:style.visibility,contentVisibility:style.contentVisibility,rect:el.getBoundingClientRect().toJSON()});}return rows;})));}
  throw error;
} finally {await browser.close();}
