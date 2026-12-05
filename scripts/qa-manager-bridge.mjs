// Read-only native fixtures for legacy browser suites. Production logic is covered by Rust tests.
export async function installManagerBridge(page){await page.evaluateOnNewDocument(()=>{
 const previous=window.__TAURI_INTERNALS__?.invoke;const fetchMock=window.fetch;window.isTauri=true;
 const native=async(request)=>{if(request.method==='GET'&&/^https:\/\/discord\.com\/api\/v10\/guilds\/[0-9]+$/.test(request.url))return{status:200,headers:{},body:JSON.stringify({id:request.url.split('/').at(-1),owner_id:'123',name:'Fixture guild',features:[],premium_tier:0})};if(previous)return previous('native_request',{request});const r=await fetchMock(request.url,{method:request.method,body:request.body||undefined,headers:request.headers,signal:new AbortController().signal});return{status:r.status,headers:Object.fromEntries(r.headers),body:await r.text()};};
 const read=async path=>{const r=await native({url:'https://discord.com/api/v10'+path,method:'GET',headers:{authorization:'fixture-only'}});if(r.status!==200)throw Error('Mock HTTP '+r.status);return JSON.parse(r.body);};
 window.__TAURI_INTERNALS__={invoke:async(cmd,args={})=>{
  if(cmd==='native_request')return native(args.request);
  if(['manager_report','template_list','vencord_profiles','client_inventory','source_history'].includes(cmd))return[];
  if(cmd==='manager_disconnect')return;
  if(cmd==='manager_automations')return{active:false,tasks:[]};
  if(cmd==='manager_context'){const roles=await read('/guilds/'+args.guild+'/roles'),channels=await read('/guilds/'+args.guild+'/channels');return{guild:{id:args.guild,name:'Fixture guild',owner_id:args.actor},roles,channels,actor:args.actor,member:{user:{id:args.actor},roles:[]}};}
  if(cmd==='security_analyze')return{findings:[{severity:'Bilgi',title:'Yönetici rolleri envanteri',detail:'Yönetici tek başına bir açık sayılmaz.',target:args.snapshot.guild.id}],coverage:args.snapshot.coverage,inventory:{roles:args.snapshot.roles.length,channels:args.snapshot.channels.length,members:0,webhooks:0,invites:0,automod:0,panels:0}};
  if(previous)return previous(cmd,args);if(cmd==='library'||cmd==='vault_list')return[];throw Error('Unexpected read-only fixture command '+cmd);
 }};
});}
