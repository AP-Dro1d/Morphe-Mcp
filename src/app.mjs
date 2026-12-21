import {readFileSync} from 'node:fs';
import {isAbsolute,join} from 'node:path';
import {sign,createPrivateKey} from 'node:crypto';
import {execFile,spawn} from 'node:child_process';
import {guard} from './api.mjs';
import {Notice} from './budget.mjs';
import {childEnv} from './network.mjs';
import {parseRepo} from './catalog.mjs';

export function appIdentity(env){
  const id=env.PACED_APP_ID;
  const jwt=()=>{
    guard(/^[1-9]\d{0,15}$/.test(id||'')&&isAbsolute(env.PACED_APP_KEY_FILE||''),'This action requires your own GitHub App. Configure PACED_APP_ID and PACED_APP_KEY_FILE locally.');
    const now=Math.floor(Date.now()/1000);
    const b64=x=>Buffer.from(JSON.stringify(x)).toString('base64url');
    const prefix=b64({alg:'RS256',typ:'JWT'})+'.'+b64({iat:now-60,exp:now+480,iss:id});
    const key=createPrivateKey(readFileSync(env.PACED_APP_KEY_FILE));
    guard(key.asymmetricKeyType==='rsa','Select the RSA private key of your own GitHub App.');
    return prefix+'.'+sign('RSA-SHA256',Buffer.from(prefix),key).toString('base64url');
  };
  async function installation(c,repo){
    const record=await c.get('/repos/'+parseRepo(repo)+'/installation',{},{auth:jwt()});
    guard(record.app_id===Number(id)&&Number.isSafeInteger(record.id),'Unexpected GitHub App installation.');
    return record;
  }
  async function token(c,installationId,repo,permissions){
    const body=repo?{repositories:[parseRepo(repo).split('/')[1]],permissions}:{permissions};
    const reply=await c.send('POST','/app/installations/'+installationId+'/access_tokens',body,jwt());
    guard(!!reply.token,'Could not authorize the selected GitHub App.');
    return reply.token;
  }
  return {id:Number(id),jwt,installation,token,
    async forRepo(c,permissions){
      const r=await installation(c,c.repo);
      return token(c,r.id,c.repo,permissions);
    }};
}

export function windowsDialog(message,signal,secret=false){
  guard(process.platform==='win32','Use an MCP client with confirmation forms. For secrets, use the local Windows dialog or the server-only secret input.');
  const script=String.raw`
$ErrorActionPreference = 'Stop'
[Console]::InputEncoding=[Text.UTF8Encoding]::new($false)
[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false)
$summary=[Console]::In.ReadToEnd()
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
$f=New-Object Windows.Forms.Form
$f.Text='Morphe MCP | Review this action'
$f.ClientSize=New-Object Drawing.Size(760,600)
$f.StartPosition='CenterScreen'
$f.Font=New-Object Drawing.Font('Segoe UI',10)
$f.FormBorderStyle='FixedDialog'
$msg=New-Object Windows.Forms.TextBox
$msg.SetBounds(15,12,730,440)
$msg.Multiline=$true
$msg.ScrollBars='Vertical'
$msg.ReadOnly=$true
$msg.Text=$summary.Replace([string][char]10,[Environment]::NewLine)
$label=New-Object Windows.Forms.Label
$label.SetBounds(15,463,730,26)
$field=New-Object Windows.Forms.TextBox
$field.SetBounds(15,492,730,30)
$field.UseSystemPasswordChar=$true
$label.Text='Review the destination and the entire change before accepting.'
$field.Visible=$false
if ($env:PACED_SECRET_DIALOG -eq 'yes') {
  $label.Text='Enter the new secret locally. It is sent only to GitHub via GitHub CLI.'
  $field.Visible=$true
}
$ok=New-Object Windows.Forms.Button
$ok.SetBounds(435,542,145,40)
$ok.Text='Confirm'
$ok.DialogResult='OK'
$cancel=New-Object Windows.Forms.Button
$cancel.SetBounds(594,542,145,40)
$cancel.Text='Cancel'
$cancel.DialogResult='Cancel'
$f.CancelButton=$cancel
$f.Controls.AddRange(@($msg,$label,$field,$ok,$cancel))
$f.ActiveControl=$cancel
if ($f.ShowDialog() -eq 'OK'){
  if ($env:PACED_SECRET_DIALOG -eq 'yes') { [Console]::Out.Write($field.Text) }
  else { [Console]::Out.Write('accepted') }
}
$f.Dispose()
`;
  const exe=join(process.env.SystemRoot||'C:\\Windows','System32','WindowsPowerShell','v1.0','powershell.exe');
  return new Promise((resolve,reject)=>{
    const child=execFile(exe,['-NoProfile','-NonInteractive','-STA','-Command',script],{
      env:{...childEnv(),PACED_SECRET_DIALOG:secret?'yes':'no'},signal,timeout:180000,windowsHide:true,encoding:'utf8',maxBuffer:100000},
    (e,out)=>e?reject(new Notice('No local confirmation.')):resolve(secret?out:out==='accepted'));
    child.stdin.on('error',()=>{});child.stdin.end(message,'utf8');
  });
}

export async function setSecret(a,c){
  const name=a.secret_name;
  guard(/^[A-Za-z_][A-Za-z_0-9]{0,254}$/.test(name)&&!/^GITHUB_/i.test(name),'Invalid secret name.');
  const key=c.repo+':'+name;
  const value=c.env.PACED_SECRET_TARGET===key&&c.env.PACED_SECRET_INPUT?
    c.env.PACED_SECRET_INPUT:await windowsDialog('Replace Actions secret '+name+' in '+c.repo+'?\nOnly enter the intended secret. Do not enter your MCP access token.',c.signal,true);
  guard(!!value&&Buffer.byteLength(value)<=49152&&value!==c.env.PACED_GITHUB_TOKEN,'Cancelled or invalid secret.');
  return c.charge(async charge=>{
    await new Promise((resolve,reject)=>{
      const child=spawn('gh',['secret','set',name,'--repo','github.com/'+c.repo,'--app','actions'],{
        stdio:['pipe','ignore','ignore'],env:childEnv(true,c.env.PACED_GITHUB_TOKEN),windowsHide:true,timeout:120000,signal:c.signal});
      const error=()=>reject(new Notice('GitHub CLI secret operation failed. Check Secrets write access. Verify before retrying.'));
      child.once('error',error);
      child.once('close',code=>code===0?resolve():error());
      child.stdin.on('error',error);child.stdin.end(value);
    });
    charge.status=200;
    return {repository:c.repo,secret_name:name,updated:true};
  });
}
