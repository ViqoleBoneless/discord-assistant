import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';

test('Windows bootstrap installs missing Git and Node, and skips tools already present',{skip:process.platform!=='win32'},()=>{
 const script=readFileSync(new URL('../src-tauri/src/bootstrap-source.ps1',import.meta.url),'utf8');
 const temp=mkdtempSync(join(tmpdir(),'studio-bootstrap-'));
 try {
  for(const missing of [false,true]){
   const file=join(temp,'bootstrap.ps1'),record=join(temp,'calls.json');
   const harness=`
$script:gitReady=$${!missing};$script:nodeReady=$${!missing};$script:calls=@()
function Get-Command($Name) {
 if($Name -eq 'git.exe' -and $script:gitReady){return @{Source='mock-git'}}
 if($Name -eq 'node.exe' -and $script:nodeReady){return @{Source='mock-node'}}
 if($Name -eq 'winget.exe'){return @{Source='mock-winget'}}
 return $null
}
function winget.exe { $script:calls += $args[2]; if($args[2] -eq 'Git.Git'){$script:gitReady=$true};if($args[2] -eq 'OpenJS.NodeJS.LTS'){$script:nodeReady=$true};$global:LASTEXITCODE=0 }
function node.exe { return 'v24.22.0' }
$env:STUDIO_NEED_GIT='1';$env:STUDIO_PNPM_VERSION=''
`;
   // Replace process exits only in this isolated fixture so assertions can inspect its calls.
   const fixture=script.replaceAll('exit 0','return').replaceAll('exit 1','throw');
   writeFileSync(file,harness+'\n& {\n'+fixture+'\n}\nConvertTo-Json -InputObject @($script:calls) -Compress | Set-Content -LiteralPath $env:STUDIO_TEST_RECORD -Encoding utf8');
   const result=spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',file],{encoding:'utf8',windowsHide:true,env:{...process.env,STUDIO_TEST_RECORD:record}});
   assert.equal(result.status,0,result.stdout+result.stderr);
   assert.deepEqual(JSON.parse(readFileSync(record,'utf8').replace(/^\uFEFF/,'')),missing?['Git.Git','OpenJS.NodeJS.LTS']:[]);
  }
 } finally {rmSync(temp,{recursive:true,force:true});}
});
