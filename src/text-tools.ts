export const timestampStyles = ['t','T','d','D','f','F','R'] as const;
export type TimestampStyle = typeof timestampStyles[number];
export function timestampTag(value: string | number, style: TimestampStyle = 'F') {
  const ms = typeof value === 'number' ? value : new Date(value).getTime();
  if (!Number.isFinite(ms) || ms < 0 || ms > 253402300799999 || !timestampStyles.includes(style)) throw Error('Geçerli bir tarih ve saat seç.');
  return `<t:${Math.floor(ms / 1000)}:${style}>`;
}
export type AnsiStyle = {color?: number; bold?: boolean; underline?: boolean};
export type AnsiChar = AnsiStyle & {text: string};
export function plainAnsi(text: string): AnsiChar[] {
  return Array.from(text.replace(/[\u0000-\u0008\u000B-\u001F\u007F]/g,'').replaceAll('```','`\u200b``')).map(text=>({text}));
}
export function styleAnsi(chars: AnsiChar[], start: number, end: number, patch: AnsiStyle, clear = false) {
  if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end < start || end > chars.length) throw Error('Biçimlendirilecek metni seç.');
  if (patch.color !== undefined && ![30,31,32,33,34,35,36,37].includes(patch.color)) throw Error('Desteklenmeyen ANSI rengi.');
  return chars.map((c,i)=>i>=start && i<end ? {text:c.text,...(clear?{}:{...c,...patch})} : {...c});
}
export function ansiBlock(chars: AnsiChar[]) {
  let output='',last='';
  for (const char of chars) {
    if (char.text.includes('\x1b')) throw Error('Metin kaçış karakteri içeremez.');
    const codes=[char.bold?1:0,char.underline?4:0,char.color||0].filter(Boolean).join(';');
    if (codes!==last) {if(last)output+='\x1b[0m';if(codes)output+=`\x1b[${codes}m`;last=codes;}
    output+=char.text;
  }
  if(last)output+='\x1b[0m';
  return '```ansi\n'+output.replaceAll('```','`\u200b``')+'\n```';
}
export function localDateTime(date = new Date()) {
  const local=new Date(date.getTime()-date.getTimezoneOffset()*60000);
  return local.toISOString().slice(0,16);
}
