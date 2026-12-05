import {spawn} from 'node:child_process';
import {readdir,writeFile,mkdir,readFile} from 'node:fs/promises';
const selected=process.argv.slice(2);
const scripts=(await readdir('scripts')).filter(n=>n.startsWith('verify-')&&n.endsWith('.mjs')&&!['verify-ui-suite.mjs'].includes(n)&&(!selected.length||selected.includes(n)));
await mkdir('qa-results',{recursive:true});
const results=selected.length?JSON.parse(await readFile('qa-results/suite.json','utf8')).filter(r=>!scripts.includes(r.name)):[];let index=0;
async function worker(){while(index<scripts.length){const name=scripts[index++];const result=await new Promise(resolve=>{const p=spawn(process.execPath,['scripts/'+name],{windowsHide:true,env:process.env});let output='';p.stdout.on('data',b=>output+=b);p.stderr.on('data',b=>output+=b);let timeout=false;const t=setTimeout(()=>{timeout=true;p.kill()},45000);p.on('close',code=>{clearTimeout(t);resolve({name,code,timeout,output})});});await writeFile('qa-results/'+name+'.log',result.output);results.push({...result,output:undefined});console.log(result.code===0?'PASS':'FAIL',name,result.timeout?'timeout':'');await writeFile('qa-results/suite.json',JSON.stringify(results,null,2));}}
await Promise.all([worker(),worker()]);if(results.some(r=>r.code!==0))process.exitCode=1;
