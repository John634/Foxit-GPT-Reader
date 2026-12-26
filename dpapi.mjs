import {spawnSync} from 'node:child_process';
const PS = 'powershell.exe';
function transform(mode, bytes) {
  if (process.platform !== 'win32') throw Error('Windows DPAPI is required.');
  const op = mode === 'encrypt' ? 'Protect' : 'Unprotect';
  const script = "$ErrorActionPreference='Stop'; Add-Type -AssemblyName System.Security; $b=[Convert]::FromBase64String([Console]::In.ReadToEnd()); $o=[Security.Cryptography.ProtectedData]::"+op+"($b,$null,[Security.Cryptography.DataProtectionScope]::CurrentUser); [Console]::Write([Convert]::ToBase64String($o))";
  const p=spawnSync(PS,['-NoProfile','-NonInteractive','-Command',script],{input:Buffer.from(bytes).toString('base64'),encoding:'utf8',windowsHide:true,timeout:10000,maxBuffer:32*1024*1024});
  if(p.status!==0 || !p.stdout) throw Error('Windows DPAPI could not protect local credentials.');
  return Buffer.from(p.stdout.trim(),'base64');
}
export const credentialEncryption={
 id:'windows-dpapi-current-user-v1',
 isAvailable(){try {const probe=Buffer.from('dpapi-probe');return transform('decrypt',transform('encrypt',probe)).equals(probe)}catch{return false}},
 encrypt(plaintext){return transform('encrypt',Buffer.from(plaintext,'utf8'))},
 decrypt(ciphertext){return transform('decrypt',ciphertext).toString('utf8')}
};
export async function openBrowser(url){
 const dest=new URL(url);
 if(!['https://auth.openai.com','https://chatgpt.com'].includes(dest.origin))throw Error('Unexpected sign-in destination.');
 // The URL is data on stdin, not a PowerShell command or an argument containing credentials.
 const p=spawnSync(PS,['-NoProfile','-NonInteractive','-Command',"$u=[Console]::In.ReadToEnd(); Start-Process -FilePath $u"],{input:dest.href,encoding:'utf8',windowsHide:true,timeout:10000});
 if(p.error||p.status!==0)throw Error('Unable to open the system browser.');
}
