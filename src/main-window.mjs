// Windows fallback for clients without elicitation. Repository data goes through stdin only.
import {childEnv} from './network.mjs';
import {execFile} from 'node:child_process';
import {join} from 'node:path';
import {Notice} from './budget.mjs';
const script=`
$ErrorActionPreference = "Stop"
[Console]::InputEncoding = [System.Text.UTF8Encoding]::new($false)
$msg = [Console]::In.ReadToEnd()
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
[Windows.Forms.Application]::EnableVisualStyles()
$f = New-Object Windows.Forms.Form
$f.Text = "Morphe MCP | Confirm stable release"
$f.ClientSize = New-Object Drawing.Size(720,520)
$f.StartPosition = "CenterScreen"
$f.FormBorderStyle = "FixedDialog"
$f.MaximizeBox = $false
$f.Font = New-Object Drawing.Font("Segoe UI",10)
$description = New-Object Windows.Forms.TextBox
$description.SetBounds(16,16,688,304)
$description.Multiline = $true
$description.ReadOnly = $true
$description.ScrollBars = "Vertical"
$description.Text = $msg.Replace([string][char]10,[Environment]::NewLine)
$tested = New-Object Windows.Forms.CheckBox
$tested.SetBounds(16,330,686,36)
$tested.Text = "I have finished testing this dev revision and approve it for main."
$label = New-Object Windows.Forms.Label
$label.SetBounds(16,377,680,25)
$label.Text = "Type the exact sentence shown at the end of the review above."
$field = New-Object Windows.Forms.TextBox
$field.SetBounds(16,405,688,32)
$yes = New-Object Windows.Forms.Button
$yes.SetBounds(438,464,154,36)
$yes.Text = "Approve main"
$yes.DialogResult = [Windows.Forms.DialogResult]::OK
$yes.Enabled = $false
$tested.Add_CheckedChanged({$yes.Enabled = $tested.Checked})
$no = New-Object Windows.Forms.Button
$no.SetBounds(600,464,104,36)
$no.Text = "Cancel"
$no.DialogResult = [Windows.Forms.DialogResult]::Cancel
$f.CancelButton = $no
$f.Controls.AddRange(@($description,$tested,$label,$field,$yes,$no))
$no.TabIndex=0
$f.ActiveControl=$no
if ($f.ShowDialog() -eq [Windows.Forms.DialogResult]::OK -and $tested.Checked) {
  [Console]::Out.Write($field.Text)
}
$f.Dispose()
`;
export function windowsMain(message,signal) {
  if(process.platform!=='win32')throw new Notice('Use a client with MCP form support for main approval. No approval was accepted.');
  const exe=join(process.env.SystemRoot||'C:\\Windows','System32','WindowsPowerShell','v1.0','powershell.exe');
  return new Promise((resolve,reject)=>{
    const child=execFile(exe,['-NoProfile','-NonInteractive','-STA','-Command',script],
      {env:childEnv(),signal,timeout:180000,windowsHide:true,encoding:'utf8',maxBuffer:65536},(error,stdout)=>{
        if(error)return reject(new Notice('No local confirmation received. Use a client with MCP forms or Windows PowerShell on your PC.'));
        resolve(stdout?{testingComplete:true,phrase:stdout}:false);
      });
    child.stdin.on('error',()=>{});
    child.stdin.end(message,'utf8');
  });
}
