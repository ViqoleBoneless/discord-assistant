import {Mp3Encoder} from '@breezystack/lamejs';
import {appFetch} from './network.ts';
import {mediaFormat} from './media.ts';
import {id,type DiscordClient} from './discord.ts';
export type SoundUpload={name:string;bytes:Uint8Array;mime:'audio/mpeg'|'audio/ogg';volume:number;duration:number};
export function encodeSoundPcm(samples:Float32Array,sampleRate:number):Uint8Array{
  if(!Number.isFinite(sampleRate)||sampleRate<8000||sampleRate>96000||!samples.length||samples.length/sampleRate>5.001)throw Error('Ses parçası en fazla 5 saniye olabilir.');
  const pcm=new Int16Array(samples.length);for(let i=0;i<samples.length;i++){const sample=Math.max(-1,Math.min(1,Number.isFinite(samples[i])?samples[i]:0));pcm[i]=Math.round(sample*(sample<0?32768:32767));}
  const encoder=new Mp3Encoder(1,sampleRate,128),chunks:Uint8Array[]=[];
  for(let i=0;i<pcm.length;i+=1152){const b=encoder.encodeBuffer(pcm.subarray(i,i+1152));if(b.length)chunks.push(new Uint8Array(b));}chunks.push(new Uint8Array(encoder.flush()));
  const size=chunks.reduce((n,b)=>n+b.length,0);if(size>512*1024)throw Error('Kodlanan ses 512 KB sınırını aşıyor.');const out=new Uint8Array(size);let at=0;for(const chunk of chunks){out.set(chunk,at);at+=chunk.length;}return out;
}
export async function trimSound(buffer:AudioBuffer,start:number,end:number):Promise<SoundUpload>{
  if(!Number.isFinite(start)||!Number.isFinite(end)||start<0||end<=start||end>buffer.duration+.001||end-start>5)throw Error('Başlangıç ve bitişi en fazla 5 saniyelik bir parça olacak şekilde seç.');
  const frames=Math.floor((end-start)*44100);if(frames<1)throw Error('Ses parçası çok kısa. Başlangıç ve bitişi değiştir.');
  const offline=new OfflineAudioContext(1,frames,44100),source=offline.createBufferSource();source.buffer=buffer;source.connect(offline.destination);source.start(0,start,end-start);const result=await offline.startRendering();
  const bytes=encodeSoundPcm(result.getChannelData(0),44100);return {name:'yeni_ses',bytes,mime:'audio/mpeg',volume:1,duration:end-start};
}
export function soundDataUri(upload:SoundUpload){
  if(!upload.bytes.length||upload.bytes.length>512*1024||!Number.isFinite(upload.duration)||upload.duration>5.2||upload.duration<=0||!Number.isFinite(upload.volume)||upload.volume<0||upload.volume>1||Array.from(upload.name.trim()).length<2||Array.from(upload.name.trim()).length>32||/[\u0000-\u001f\u007f]/.test(upload.name)||!['audio/mpeg','audio/ogg'].includes(upload.mime))throw Error('Ses adı, süresi veya dosya boyutu geçersiz.');
  let binary='';for(let i=0;i<upload.bytes.length;i+=8192)binary+=String.fromCharCode(...upload.bytes.subarray(i,i+8192));return 'data:'+upload.mime+';base64,'+btoa(binary);
}
export async function readSound(sound:string,name:string,volume:number,signal:AbortSignal):Promise<SoundUpload>{
  const response=await appFetch('https://cdn.discordapp.com/soundboard-sounds/'+id(sound),{credentials:'omit',redirect:'error',signal});if(!response.ok)throw Error('Ses dosyası alınamadı (HTTP '+response.status+').');
  const reader=response.body?.getReader();if(!reader)throw Error('Ses dosyası boş.');const chunks:Uint8Array[]=[];let size=0;
  try{for(;;){signal.throwIfAborted();const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>512*1024)throw Error('Soundboard dosyası 512 KB sınırını aşıyor.');chunks.push(value);}}finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
  const bytes=new Uint8Array(size);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.length;}const format=mediaFormat({id:sound,name,kind:'sound'},bytes);return {name,bytes,mime:format==='ogg'?'audio/ogg':'audio/mpeg',volume,duration:5.2};
}
export async function uploadSounds(client:DiscordClient,guild:string,sounds:SoundUpload[],signal:AbortSignal,progress:(name:string)=>void){
  let done=0;try{for(const sound of sounds){signal.throwIfAborted();const result=await client.createSound<{sound_id:string;name:string}>(guild,sound.name,soundDataUri(sound),sound.volume,signal);if(!result?.sound_id||result.name!==sound.name.trim())throw Error('Yükleme sonucu doğrulanamadı; hedef sunucuyu kontrol et.');id(result.sound_id);done++;progress(sound.name);if(done<sounds.length)await new Promise<void>((resolve,reject)=>{const abort=()=>{clearTimeout(timer);reject(new DOMException('Durduruldu','AbortError'));};const timer=setTimeout(()=>{signal.removeEventListener('abort',abort);resolve();},1100);signal.addEventListener('abort',abort,{once:true});});}return done+' ses hedef sunucuda doğrulandı.';}catch(e){throw Error(done+' ses doğrulandı; sıra durdu. '+String(e));}
}

export function canUploadSound(guild:{owner?:boolean;owner_id?:string;permissions?:string},actor:string){
  if(guild.owner||guild.owner_id===actor)return true;
  if(typeof guild.permissions!=="string"||!/^\d+$/.test(guild.permissions))return false;
  const permissions=BigInt(guild.permissions);return !!(permissions & (8n|(1n<<43n)));
}
