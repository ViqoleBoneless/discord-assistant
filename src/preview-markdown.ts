export type Inline={kind:string;text?:string;children?:Inline[];url?:string};
export type MarkdownBlock={kind:string;level?:number;ordered?:boolean;lines?:Inline[][];children?:Inline[];text?:string;language?:string};
export function inlineMarkdown(text:string,depth=0):Inline[]{
 if(depth>8)return [{kind:'text',text}];
 const pattern=/\\([\\`*_~|\[\]()])|`([^`\n]+)`|\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)|\*\*\*([^\n]+?)\*\*\*|\*\*([^\n]+?)\*\*|__([^\n]+?)__|~~([^\n]+?)~~|\|\|([\s\S]+?)\|\||\*([^*\n]+?)\*|_([^_\n]+?)_/g;
 const out:Inline[]=[];let at=0;for(const m of text.matchAll(pattern)){if(m.index!>at)out.push({kind:'text',text:text.slice(at,m.index)});at=m.index!+m[0].length;
 if(m[1])out.push({kind:'text',text:m[1]});else if(m[2])out.push({kind:'code',text:m[2]});else if(m[3]){try{const url=new URL(m[4]);if(url.username||url.password)throw Error();out.push({kind:'link',children:inlineMarkdown(m[3],depth+1),url:url.href});}catch{out.push({kind:'text',text:m[3]});}}
 else{const n=m.slice(5).findIndex(Boolean),kinds=['bolditalic','strong','underline','strike','spoiler','em','em'];out.push({kind:kinds[n],children:inlineMarkdown(m[5+n],depth+1)});}}
 if(at<text.length)out.push({kind:'text',text:text.slice(at)});return out;
}
export function previewMarkdown(source:string):MarkdownBlock[]{
 const lines=source.replace(/\r\n?/g,'\n').split('\n'),out:MarkdownBlock[]=[];
 for(let i=0;i<lines.length;i++){const line=lines[i],fence=/^```([^`]*)$/.exec(line);if(fence){const code:string[]=[];while(++i<lines.length&&!/^```\s*$/.test(lines[i]))code.push(lines[i]);out.push({kind:'codeblock',text:code.join('\n'),language:fence[1].trim()});continue;}
 const heading=/^(#{1,3}) (.*)$/.exec(line);if(heading){out.push({kind:'heading',level:heading[1].length,children:inlineMarkdown(heading[2])});continue;}
 if(line.startsWith('-# ')){out.push({kind:'subtext',children:inlineMarkdown(line.slice(3))});continue;}
 if(/^> ?/.test(line)){const quotes=[line.replace(/^> ?/,'')];while(i+1<lines.length&&/^> ?/.test(lines[i+1]))quotes.push(lines[++i].replace(/^> ?/,''));out.push({kind:'quote',children:inlineMarkdown(quotes.join('\n'))});continue;}
 const list=/^\s*(?:([-*]) |(\d+)\. )(.*)$/.exec(line);if(list){const ordered=!!list[2],items=[inlineMarkdown(list[3])];while(i+1<lines.length){const next=/^\s*(?:([-*]) |(\d+)\. )(.*)$/.exec(lines[i+1]);if(!next||!!next[2]!==ordered)break;i++;items.push(inlineMarkdown(next[3]));}out.push({kind:'list',ordered,lines:items});continue;}
 out.push({kind:line?'paragraph':'blank',children:inlineMarkdown(line)});
 }return out;
}
