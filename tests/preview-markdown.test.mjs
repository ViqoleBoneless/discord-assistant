import test from 'node:test';
import assert from 'node:assert/strict';
import {inlineMarkdown,previewMarkdown} from '../src/preview-markdown.ts';
test('Discord preview parses headings, lists, quotes, subtext and fenced code',()=>{
 const blocks=previewMarkdown('# Duyuru\n**Kalın**\n- bir\n- iki\n> alıntı\n-# küçük\n```js\nconst a = "**plain**";\n```');
 assert.deepEqual(blocks.map(b=>b.kind),['heading','paragraph','list','quote','subtext','codeblock']);assert.equal(blocks[0].level,1);assert.equal(blocks[2].lines.length,2);assert.equal(blocks.at(-1).text,'const a = "**plain**";');
});
test('Inline formatting nests safely while HTML stays plain text and unsafe links are not interpreted',()=>{
 const nodes=inlineMarkdown('**bold _italic_** __under__ ~~strike~~ ||secret|| `code` [site](https://example.com)');assert.equal(nodes[0].kind,'strong');assert.ok(nodes[0].children.some(n=>n.kind==='em'));assert.ok(nodes.some(n=>n.kind==='link'));
 assert.deepEqual(inlineMarkdown('<img src=x onerror=alert(1)>'),[{kind:'text',text:'<img src=x onerror=alert(1)>'}]);assert.equal(inlineMarkdown('[x](javascript:alert)').some(n=>n.kind==='link'),false);assert.equal(inlineMarkdown('[x](https://user:secret@example.com)').some(n=>n.kind==='link'),false);
 assert.equal(inlineMarkdown('\\*literal\\*').map(n=>n.text||'').join(''),'*literal*');
});
