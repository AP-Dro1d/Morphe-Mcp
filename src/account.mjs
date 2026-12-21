// Explicit personal-account mode. Only the owner login and project appear in launch arguments.
import {spawnSync} from 'node:child_process';
import {join} from 'node:path';
import {Notice} from './budget.mjs';
import {childEnv} from './network.mjs';

export function login(value) {
  if (typeof value!=='string'||!/^[a-z0-9][a-z0-9-]{0,38}$/i.test(value))
    throw new Notice('Enter your GitHub username without an @ or URL.');
  return value.toLowerCase();
}

const location=String.raw`
$ErrorActionPreference='Stop'
$dir=Join-Path ([Environment]::GetFolderPath('LocalApplicationData')) 'GitHub-Paced-MCP'
$file=Join-Path $dir ('pat-'+$env:PACED_PROFILE+'.dpapi')
`;
const save=location+String.raw`
if (Test-Path -LiteralPath $file) {
  $choice=Read-Host 'Token already saved. Press Enter to reuse it or type REPLACE to update it'
  if ([string]::IsNullOrEmpty($choice)) { exit 0 }
  if ($choice -cne 'REPLACE') { exit 1 }
}
$secure=Read-Host ('Fine-grained GitHub token for '+$env:PACED_PROFILE+' (hidden)') -AsSecureString
try {
  $value=[System.Net.NetworkCredential]::new('', $secure).Password
  if ($value -cnotmatch '^github_pat_[a-zA-Z0-9_]{20,}$') {
    Write-Host 'Expected a fine-grained GitHub token. Nothing saved.'
    exit 1
  }
  $value=$null
  $cipher=ConvertFrom-SecureString -SecureString $secure
  [void][IO.Directory]::CreateDirectory($dir)
  [IO.File]::WriteAllText($file,$cipher,[Text.Encoding]::ASCII)
  Write-Host 'Encrypted locally for this Windows user. No GitHub request made.'
} finally { if ($null -ne $secure) { $secure.Dispose() } }
`;
const load=location+String.raw`
$secure=ConvertTo-SecureString -String ([IO.File]::ReadAllText($file))
try { [Console]::Out.Write([System.Net.NetworkCredential]::new('', $secure).Password) }
finally { $secure.Dispose() }
`;
function windowsCredential(owner,write){
  if(process.platform!=='win32')throw new Notice('The local Windows token option requires Windows. Use --owner-token with a client secret store on other systems.');
  const exe=join(process.env.SystemRoot||'C:\\Windows','System32','WindowsPowerShell','v1.0','powershell.exe');
  const args=['-NoLogo','-NoProfile',...(write?[]:['-NonInteractive']),'-Command',write?save:load];
  const result=spawnSync(exe,args,{env:{...childEnv(),PACED_PROFILE:login(owner)},
    stdio:write?'inherit':['ignore','pipe','pipe'],encoding:'utf8',windowsHide:!write,
    timeout:write?300000:15000,maxBuffer:16384});
  if(result.status!==0)throw new Notice('Token setup or retrieval failed. Run Setup-Token-Windows.cmd from the same Windows account.');
  return write?undefined:result.stdout;
}
export function saveWindowsCredential(owner){windowsCredential(owner,true);}

export function configure(argv,source,read=owner=>windowsCredential(owner,false)){
  const env={...source};
  const args=[...argv];
  // A public installer must remain read-only even when launched by a configured client.
  if (args[0] === '--read-only') {
    if (args.length !== 1) throw new Notice('Use --read-only by itself.');
    const publicEnv = {};
    for (const key of ['PACED_REPOS', 'PACED_RPM', 'PACED_HOURLY']) {
      if (env[key] !== undefined) publicEnv[key] = env[key];
    }
    return {env: publicEnv, full: false};
  }
  if (args[0] === '--github-token') {
    if (args.length !== 1) throw new Notice('Use --github-token alone. Set project options in the environment.');
    const token = env.GITHUB_PERSONAL_ACCESS_TOKEN?.trim();
    if (!/^github_pat_[a-zA-Z0-9_]{20,}$/.test(token || '')) {
      throw new Notice('Set GITHUB_PERSONAL_ACCESS_TOKEN to a fine-grained GitHub personal access token.');
    }
    if (env.PACED_REPOS !== undefined || env.PACED_GITHUB_TOKEN !== undefined) {
      throw new Notice('Remove PACED_REPOS and PACED_GITHUB_TOKEN when using --github-token.');
    }
    if (!!env.PACED_PROJECT !== !!env.PACED_TARGET) {
      throw new Notice('Configure PACED_PROJECT and PACED_TARGET together.');
    }
    env.PACED_GITHUB_TOKEN = token;
    delete env.GITHUB_PERSONAL_ACCESS_TOKEN;
    return {env, full: true, autoOwner: true};
  }
  const full=args[0]==='--full';
  if(full)args.shift();
  if(full&&args[0]==='--app'){
    args.shift();
    env.PACED_APP_ID=args.shift();env.PACED_APP_KEY_FILE=args.shift();
    if(!/^[1-9]\d{0,15}$/.test(env.PACED_APP_ID||'')||!env.PACED_APP_KEY_FILE)
      throw new Notice('Use --app NUMERIC_APP_ID ABSOLUTE_PEM_PATH.');
  }
  let owner;
  const mode=args[0];
  if(mode==='--owner-token'||mode==='--windows-token') {
    args.shift();owner=login(args.shift());
    if(env.PACED_REPOS!==undefined)throw new Notice('Remove the old PACED_REPOS list from this server entry to opt into account mode.');
  }
  if(args.length){
    if(args.length!==4||args[0]!=='--project'||args[2]!=='--repo')throw new Notice('Use --project ABSOLUTE_PATH --repo OWNER/NAME.');
    env.PACED_PROJECT=args[1];env.PACED_TARGET=args[3];
  }
  if(owner){
    if(env.PACED_TARGET&&env.PACED_TARGET.split('/')[0].toLowerCase()!==owner)
      throw new Notice('The upload destination must belong to the selected account.');
    if(mode==='--windows-token')env.PACED_GITHUB_TOKEN=read(owner);
    const pat=env.PACED_GITHUB_TOKEN?.trim();
    if(!pat||!/^github_pat_[A-Za-z0-9_]{20,}$/.test(pat))throw new Notice('Account mode requires a fine-grained PAT from the selected secret store.');
    env.PACED_GITHUB_TOKEN=pat;
  }
  return {env,owner,full};
}
