import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {setTimeout as sleep} from 'node:timers/promises';
import {Notice} from './budget.mjs';
const exec=promisify(execFile);

export function childEnv(network=false,token) {
  const env={...process.env};
  for(const key of Object.keys(env)) if(/^(?:GIT_(?:DIR|COMMON_DIR|INDEX_FILE|WORK_TREE|PREFIX|OBJECT_DIRECTORY|ALTERNATE_OBJECT_DIRECTORIES|CONFIG.*|TRACE.*)|PACED_.*|GITHUB_PERSONAL_ACCESS_TOKEN|GH_DEBUG)$/i.test(key)) delete env[key];
  if(!network||token){
    for(const key of Object.keys(env)) if(/^(?:GH_TOKEN|GITHUB_TOKEN)$/i.test(key)) delete env[key];
  }
  if(network&&token)env.GH_TOKEN=token;
  return {...env,GH_HOST:'github.com',GH_NO_UPDATE_NOTIFIER:'1',GH_PROMPT_DISABLED:'1',GIT_TERMINAL_PROMPT:'0',LC_ALL:'C'};
}
export function parseHTTP(text) {
  const split=text.search(/\r?\n\r?\n/);
  if(split<0) return {status:0,headers:{}};
  const lines=text.slice(0,split).split(/\r?\n/);
  const status=Number(lines.shift().match(/^HTTP\/\S+\s+(\d{3})/)?.[1]||0);
  const headers={};
  for(const line of lines) {
    const pos=line.indexOf(':');
    if(pos>0) headers[line.slice(0,pos).toLowerCase()]=line.slice(pos+1).trim();
  }
  return {status,headers,body:text.slice(split).trim()};
}
// Git transport uses the same gate as REST. One reservation per external command,
// not per HTTP exchange inside Git. All subprocess output is captured, never sent to MCP stdout.
export function makeTransport(budget,execute=exec,clock=Date.now,token) {
  async function command(kind,args,cwd,signal,expires=Infinity) {
    const metadata=kind==='metadata'||kind==='runs';
    signal?.throwIfAborted();
    let ticket=budget.reserve(clock,330000,60000);
    if(ticket.delay) {
      await sleep(ticket.delay+15,undefined,{signal});
      ticket=budget.reserve(clock,330000,60000);
    }
    if(!ticket.id) throw new Notice('Rate limit busy. Stop and check rate_status.');
    if(clock()>=expires){
      budget.finish(ticket.id,{status:200,headers:{}},clock);
      throw new Notice('Review expired while waiting for the rate limit. Nothing pushed.');
    }
    let response={status:0,headers:{}},wait,missing=false;
    try {
      const opts={cwd,env:childEnv(true,token),windowsHide:true,timeout:metadata?20000:300000,maxBuffer:8*1024*1024,signal};
      const result=await execute(metadata?'gh':'git',args,opts);
      response=metadata?parseHTTP(result.stdout):{status:200,headers:{}};
    } catch(e) {
      missing=e.code==='ENOENT';
      if(metadata) response=parseHTTP(e.stdout||'');
      if(!response.status&&/rate limit|too many requests|\b429\b/i.test(e.stderr||''))response.status=429;
    } finally {wait=budget.finish(ticket.id,response,clock);}
    if(missing) throw new Notice('Install Git and GitHub CLI and restart the MCP client.');
    if(response.status!==200) {
      const advice=metadata?(token?'Check the token owner, Contents write permission and Actions read access.':'Check gh auth login, GitHub visibility and write access.'):
        kind==='fetch'?'Check the dev branch and GitHub CLI access.':'The push outcome is unconfirmed. Check the target branch on GitHub before trying again. A moved branch or branch protection may have blocked it.';
      throw new Notice(advice+' '+(response.status?'HTTP '+response.status+'. ':'')+'Pause '+wait+'s. No automatic retries.');
    }
    return response;
  }
  return {
    async metadata(slug,cwd,signal) {
      const result=await command('metadata',['api','--hostname','github.com','--include','--method','GET','repos/'+slug],cwd,signal);
      const r=JSON.parse(result.body);
      if(result.headers['x-ratelimit-remaining']==='0') throw new Notice('GitHub quota exhausted. Check rate_status before continuing.');
      return {id:r.id,nameWithOwner:r.full_name,isArchived:r.archived,isPrivate:r.private,visibility:r.visibility?.toUpperCase(),
        viewerPermission:r.permissions?.push===true?'WRITE':'READ'};
    },
    async runs(slug,sha,cwd,signal) {
      if(!/^[0-9a-f]{40}$/.test(sha))throw new Notice('Invalid check target.');
      const response=await command('runs',['api','--hostname','github.com','--include','--method','GET',
        'repos/'+slug+'/actions/runs?branch=dev&head_sha='+sha+'&per_page=100'],cwd,signal);
      const r=JSON.parse(response.body);
      if(!Array.isArray(r.workflow_runs)||r.total_count!==r.workflow_runs.length)
        throw new Notice('Incomplete Actions results. Cannot establish test status. Nothing pushed.');
      return r.workflow_runs;
    },
    fetch:(args,cwd,signal)=>command('fetch',args,cwd,signal),
    push:(args,cwd,signal,expires)=>command('push',args,cwd,signal,expires)
  };
}
