export type Block={type:number;[key:string]:any};
export function newBlock(type:number):Block{
 if(type===10)return {type,content:'Yeni metin'};
 if(type===14)return {type,divider:true,spacing:1};
 if(type===12)return {type,items:[{media:{url:''},description:''}]};
 if(type===1)return {type,components:[{type:2,style:5,label:'Bağlantıyı aç',url:'https://discord.com'}]};
 if(type===9)return {type,components:[newBlock(10)],accessory:{type:2,style:5,label:'Ayrıntılar',url:'https://discord.com'}};
 return {type:17,components:[newBlock(10)],accent_color:5793266};
}
export function moveBlock(rows:Block[],index:number,delta:number){const copy=structuredClone(rows),to=index+delta;if(to<0||to>=copy.length)return copy;[copy[index],copy[to]]=[copy[to],copy[index]];return copy;}
export function copyBlock(block:Block):Block{const result=structuredClone(block);function strip(value:Block){delete value.id;value.components?.forEach(strip);if(value.accessory)strip(value.accessory);}strip(result);return result;}
