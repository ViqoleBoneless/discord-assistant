import test from 'node:test';
import assert from 'node:assert/strict';
import {newBlock,moveBlock,copyBlock} from '../src/component-blocks.ts';
import {validateComponents} from '../src/webhook-components.ts';
test('Editor defaults generate valid V2 structure after the gallery URL is filled',()=>{
 const rows=[10,12,14,9,17,1].map(newBlock);rows[1].items[0].media.url='https://example.com/image.png';assert.equal(validateComponents(rows),rows);
 assert.throws(()=>validateComponents([newBlock(12)]));
});
test('Moves and duplicates are independent and preserve child data without duplicate IDs',()=>{
 const first={...newBlock(17),id:1};first.components[0].id=2;const cloned=copyBlock(first);assert.equal(cloned.id,undefined);assert.equal(cloned.components[0].id,undefined);cloned.components[0].content='Changed';assert.equal(first.components[0].content,'Yeni metin');assert.doesNotThrow(()=>validateComponents([first,cloned]));assert.throws(()=>validateComponents([first,first]),/yinelenemez/);
 const rows=[newBlock(10),newBlock(14)];assert.equal(moveBlock(rows,0,1)[1].type,10);assert.equal(rows[0].type,10);assert.equal(moveBlock(rows,0,-1)[0].type,10);
});
test('Invalid component options and excessive text cannot reach a send payload',()=>{
 assert.throws(()=>validateComponents([{type:14,divider:'true'}]));assert.throws(()=>validateComponents([{type:10,content:'x'.repeat(4001)}]));assert.throws(()=>validateComponents([{type:1,components:[{type:2,style:1,label:'not a URL button',url:'https://example.com'}]}]));
});
