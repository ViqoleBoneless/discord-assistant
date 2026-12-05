"""Restore incomplete extracted crates from verified local archives; no network or dependency changes."""
import hashlib, pathlib, sys, tarfile, tomllib
root=pathlib.Path(sys.argv[1]).resolve()
lock=tomllib.loads(pathlib.Path('src-tauri/Cargo.lock').read_text(encoding='utf-8'))
cache=root/'registry/cache/index.crates.io-1949cf8c6b5b557f'
target=root/'registry/src/index.crates.io-1949cf8c6b5b557f'
if root.name!='discord-v2-cargo' or not target.is_dir(): raise RuntimeError('Unexpected Cargo cache')
for folder in [target,*target.parents]:
 if folder.is_symlink() or folder.stat().st_file_attributes&0x400: raise RuntimeError('Reparse point in cache path')
restored=0
restored_files=0
for p in lock['package']:
 if not p.get('source','').startswith('registry+'): continue
 name=f"{p['name']}-{p['version']}";archive=cache/(name+'.crate')
 if not archive.is_file():continue
 if hashlib.sha256(archive.read_bytes()).hexdigest()!=p['checksum']:raise RuntimeError('Archive checksum mismatch: '+name)
 with tarfile.open(archive) as source:
  members=source.getmembers()
  for member in members:
   parts=pathlib.PurePosixPath(member.name).parts
   if not parts or parts[0]!=name or '..' in parts or member.issym() or member.islnk():raise RuntimeError('Unexpected archive member')
   out=target.joinpath(*parts)
   for parent in [out,*out.parents]:
    if parent==target:break
    if parent.exists() and (parent.is_symlink() or parent.stat().st_file_attributes&0x400):raise RuntimeError('Reparse point in extracted crate')
  missing=[member for member in members if not target.joinpath(*pathlib.PurePosixPath(member.name).parts).exists()]
  if missing:
   source.extractall(target,members=missing,filter='data')
   restored_files+=len(missing)
   restored+=1
print(f'Restored {restored_files} missing entries from {restored} checksum-verified local crate archives; existing files preserved.')
