import test from 'node:test';
import assert from 'node:assert/strict';
import {zipSync,strToU8} from 'fflate';
import {readEmojiFiles,emojiImageType} from '../src/emoji-file-import.ts';
import {makeEmojiPlan,transferEmojis} from '../src/emoji-transfer.ts';
const png=Uint8Array.from([137,80,78,71,13,10,26,10,1]);
const gif=strToU8('GIF89a_fixture');
const jpeg=Uint8Array.from([255,216,255,224,1]);
const webp=strToU8('RIFF0000WEBPfixture');
const avif=strToU8('0000ftypavif0000');
const file=(bytes,name)=>new File([bytes],name);
test('Local emoji files detect all supported image types, normalize names and disambiguate duplicates',async()=>{
 const result=await readEmojiFiles([file(png,'smile.png'),file(gif,'smile.gif'),file(jpeg,'party.jpeg'),file(webp,'wave.webp'),file(avif,'other.avif'),file(strToU8('no'),'bad.png')]);
 assert.deepEqual(result.items.map(e=>e.mime),['image/png','image/gif','image/jpeg','image/webp','image/avif']);
 assert.equal(result.items[1].name,'smile_2');assert.equal(result.ignored.length,1);
 assert.ok(BigInt(result.source)>0n);assert.throws(()=>emojiImageType(strToU8('<html>')));
 const same=await readEmojiFiles([file(png,'smile.png'),file(gif,'smile.gif'),file(jpeg,'party.jpeg'),file(webp,'wave.webp'),file(avif,'other.avif')]);assert.equal(result.source,same.source);
});
test('ZIP imports preserve original Studio emoji names, ignore unrelated files and check CRC',async()=>{
 const bytes=zipSync({'emojis/original_100.png':png,'folder/animated.gif':gif,'notes.txt':strToU8('readme'),'manifest.json':strToU8(JSON.stringify({format:'discordasistan-emoji-archive',results:[{file:'emojis/original_100.png',name:'original'}]}))},{level:0});
 const result=await readEmojiFiles([file(bytes,'emojis.zip')]);assert.deepEqual(result.items.map(i=>i.name),['original','animated']);
 const corrupt=bytes.slice();const start=corrupt.findIndex((v,i)=>v===137&&corrupt[i+1]===80);corrupt[start+8]^=1;
 await assert.rejects(readEmojiFiles([file(corrupt,'bad.zip')]),/bütünlük/);
 await assert.rejects(readEmojiFiles([file(zipSync({'../escape.png':png}),'unsafe.zip')]),/ZIP yolu/);
});
test('Oversized, empty and invalid files cannot become upload candidates',async()=>{
 await assert.rejects(readEmojiFiles([]));
 await assert.rejects(readEmojiFiles([file(new Uint8Array(256*1024+1),'big.png')]),/geçerli/);
 await assert.rejects(readEmojiFiles([file(new Uint8Array(33*1024*1024),'big.zip')]),/32 MB/);
 await assert.rejects(readEmojiFiles([file(strToU8('notzip'),'bad.zip')]));
});
test('Local upload uses original MIME without downloading CDN media and keeps receipt metadata only',async()=>{
 const batch=await readEmojiFiles([file(webp,'wave.webp')]);
 const items=batch.items.map(({id,name,animated})=>({id,name,animated}));
 const plan=makeEmojiPlan('300',batch.source,'200','Target',items);const writes=[],saves=[];
 const result=await transferEmojis(plan,'300',{get:async()=>[],createEmoji:async(g,name,image)=>{writes.push(image);return {id:'900',name};}},async()=>{throw Error('CDN must not be called');},new AbortController().signal,p=>saves.push(p),async()=>({bytes:webp,mime:'image/webp'}));
 assert.match(writes[0],/^data:image\/webp;base64,/);assert.equal(result.created['1'],'900');
 assert.ok(saves.every(p=>p.items.every(item=>!('bytes' in item))));
});
