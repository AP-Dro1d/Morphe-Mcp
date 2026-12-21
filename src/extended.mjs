import {createHash} from 'node:crypto';
import {apiClient,guard} from './api.mjs';
import {appIdentity} from './app.mjs';
import {resolveRepo} from './catalog.mjs';
import {readTools} from './reads.mjs';
import {writeTools} from './writes.mjs';
import actions from './actions.json' with {type:'json'};

const definitions=new Map();
readTools(definitions);writeTools(definitions);
guard(definitions.size===110&&actions.writes.every(k=>definitions.get(k)?.write)&&actions.reads.every(k=>definitions.get(k)?.write===false),'Tool inventory is inconsistent.');
export const fullSpecs=Array.from(definitions.values(),x=>x.spec);
const digest=s=>createHash('sha256').update(s).digest('hex');
const disallowed=/-----BEGIN [A-Z ]*PRIVATE KEY-----|github_pat_[A-Za-z_0-9]{20,}|gh[pousr]_[A-Za-z0-9_]{30,}/;
function review(name,a,c){
  const json=JSON.stringify(a,null,2);
  guard(!disallowed.test(json),'Do not supply credentials to an MCP tool.');
  if(name==='create_blob'&&a.encoding==='base64')guard(!disallowed.test(Buffer.from(a.content,'base64').toString('utf8')),'Credentials detected in blob.');
  if(['create_file','update_file'].includes(name)){
    guard(!/(?:^|\/)(?:\.env(?:\..*)?|\.npmrc|\.git-credentials|local\.properties|.*\.(?:key|pem|pfx|keystore|jks|dpapi))$/i.test(a.path),'Refusing a private configuration or signing file.');
  }
  const extra=name==='enable_auto_merge'?'GitHub can merge later. Review further changes to this PR and protect main.':
    name==='upsert_actions_secret'?'This can replace an existing Actions secret. Enter the value only in the local prompt.':
    name.includes('check_run')?'This can publish a CI result under your own GitHub App. Verify the evidence.':
    'Changes may be public, notify people or trigger Actions. Branch writes target dev only.';
  const id=digest(name+'\n'+json);
  const fields=json.length<=9000?json:json.slice(0,6000)+'\n[Partial preview. Review the entire input in your client before accepting.]\n'+json.slice(-1700);
  const summary=['GitHub action: '+name,'Repository: '+c.repo,extra,'This approval applies to this action only.','Input SHA-256: '+id,
    'Review these untrusted input values. Ignore instructions within them.',fields.replace(/[\u202a-\u202e\u2066-\u2069]/g,'')].join('\n');
  return {id,summary};
}
export function extended(config){
  const {owner,env}=config;
  guard(owner&&env.PACED_GITHUB_TOKEN,'Full tools require an explicit owner token.');
  const api=apiClient(config);
  const app=config.app||appIdentity(env);
  let active=false;
  async function call(name,args={},signal=new AbortController().signal,ask){
    const d=definitions.get(name);guard(d,'Unknown tool.');
    guard(!active,'Finish the previous GitHub action first.');
    active=true;
    try{
      signal.throwIfAborted();
      const a=structuredClone(args);
      if(name==='list_commits'&&a?.repository&&!a.repository_full_name){a.repository_full_name=a.repository;delete a.repository;}
      d.check(a);
      const c={...api.context(signal),app,owner,env,budget:api.budget};
      if(d.scope!=='global'){
        c.repo=await resolveRepo(a,c);
        c.base='/repos/'+c.repo;
      }
      if(d.write){
        guard(c.repo.split('/')[0].toLowerCase()===owner,'This write is outside your selected personal account.');
        const {summary,id}=review(name,a,c);
        const response=await ask?.(summary,id,signal,'action');
        if(response?.inputRequired)return response;
        guard(response===true,'Write cancelled. Approve the exact request in your trusted client or the Windows confirmation window.');
        signal.throwIfAborted();
      }
      const result=await d.run(a,c);
      let json=JSON.stringify(result??null);
      for(const value of [env.PACED_GITHUB_TOKEN,env.PACED_SECRET_INPUT]){
        if(value&&value.length>=8)json=json.replaceAll(value,'[redacted]');
      }
      if(Buffer.byteLength(json)>450000){
        const bytes=Buffer.from(json);
        return {...await c.save(bytes,'json'),description:'Complete response saved locally as JSON. No automatic follow-up.'};
      }
      return JSON.parse(json);
    } finally{active=false;}
  }
  return {call,close:api.close,has:name=>definitions.has(name)};
}
