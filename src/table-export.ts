import { saveBlob } from "./file-save.ts";
export function tableText(columns:string[],rows:unknown[][],format:"csv"|"md"|"txt"){
 const value=(x:unknown)=>String(x??"");
 if(format==="csv"){const quote=(x:unknown)=>{let s=value(x);if(/^[=+@-]/.test(s))s="'"+s;return '"'+s.replaceAll('"','""')+'"';};return "\uFEFF"+[columns,...rows].map(r=>r.map(quote).join(",")).join("\r\n");}
 if(format==="md"){const quote=(x:unknown)=>value(x).replaceAll("|","\\|").replace(/[\r\n]+/g," ");return [columns,columns.map(()=>"---"),...rows].map(r=>"| "+r.map(quote).join(" | ")+" |").join("\n");}
 return [columns,...rows].map(r=>r.map(x=>value(x).replace(/[\t\r\n]+/g," ")).join("\t")).join("\n");
}
export function downloadTable(name:string,columns:string[],rows:unknown[][],format:"csv"|"md"|"txt") {
  return saveBlob(name+"."+format,new Blob([tableText(columns,rows,format)],{type:format==="csv"?"text/csv;charset=utf-8":"text/plain;charset=utf-8"}));
}
