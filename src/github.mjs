// Every GitHub tool resolves to a single GET on api.github.com.
import https from 'node:https';
import { setTimeout as sleep } from 'node:timers/promises';
import { Budget, Notice, limits } from './budget.mjs';

const repository = {type:'string',description:'GitHub owner/name', pattern:'^[A-Za-z0-9-]+/[A-Za-z0-9_.-]+$',maxLength:200};
const page = {type:'integer',minimum:1,maximum:1000,description:'Page number, 20 results per page.'};
const number = {type:'integer',minimum:1,maximum:2147483647};
const ref = {type:'string',minLength:1,maxLength:255,description:'Optional branch, tag or commit SHA.'};
const state = {type:'string',enum:['open','closed','all']};
const path = {type:'string',maxLength:1024,description:'Relative file or directory path. Omit to list the root.'};
const tools = new Map();
function register(name, description, properties, required, route, render=x=>x) {
  const spec = {name,description,inputSchema:{type:'object',properties,required,additionalProperties:false},
    annotations:{readOnlyHint:true,destructiveHint:false,idempotentHint:true,openWorldHint:!!route}};
  tools.set(name,{spec,route,render});
}
const pick = (row, keys) => Object.fromEntries(keys.split(' ').map(k=>[k,row[k]]));
const summary = x=>({...pick(x,'number title state html_url updated_at draft'),author:x.user?.login});
const detail = x=>({...summary(x),body:x.body?.slice(0,24000),labels:x.labels?.map(l=>l.name),
  head:x.head?.ref,base:x.base?.ref,merged:x.merged});
function contents(x) {
  if (Array.isArray(x)) return {entries:x.slice(0,1000).map(e=>pick(e,'path type sha size')),count:x.length};
  const result = pick(x,'type path size sha html_url');
  if (x.type!=='file') return result;
  if (x.encoding!=='base64' || x.size>256*1024)
    throw new Notice('This tool reads text files up to 256 KiB.');
  try {
    const text = new TextDecoder('utf-8',{fatal:true}).decode(Buffer.from(x.content,'base64'));
    if (!text.includes('\0')) return {...result,text};
  } catch {}
  throw new Notice('This file is not UTF-8 text.');
}
register('rate_status','Show local budget and cooldown. No GitHub connection.',{},[],null);
register('get_repository','Read repository details and default branch.',{repository},['repository'],()=>[''],
  x=>pick(x,'full_name description html_url default_branch private archived language pushed_at open_issues_count stargazers_count'));
register('get_file_contents','Read one UTF-8 file or list a directory.',{repository,path,ref},['repository'],a=>{
  const parts = a.path ? a.path.split('/') : [];
  if (parts.some(s=> !s || s==='.' || s==='..' || s.includes('\\'))) throw new Notice('Invalid relative path.');
  return ['/contents'+(parts.length ? '/'+parts.map(encodeURIComponent).join('/') : ''),{ref:a.ref}];
},contents);
for (const [name,endpoint] of [['issue','issues'],['pull_request','pulls']]) {
  register('list_'+name+'s','List '+name.replace('_',' ')+'s (default open).'+(name==='issue'?' GitHub also returns PRs here.':''),
    {repository,state,page},['repository'],a=>['/'+endpoint,{state:a.state||'open',page:a.page||1,per_page:20}],
    rows=>rows.map(x=>({...summary(x),isPullRequest:endpoint==='pulls'||!!x.pull_request})));
  register('get_'+name,'Read one '+name.replace('_',' ')+' by number.',{repository,number},['repository','number'],
    a=>['/'+endpoint+'/'+a.number],detail);
}
register('list_commits','List commits for a branch or ref.',{repository,ref,page},['repository'],
  a=>['/commits',{sha:a.ref,page:a.page||1,per_page:20}],
  rows=>rows.map(x=>({sha:x.sha,message:x.commit.message.slice(0,1200),date:x.commit.author?.date,author:x.author?.login})));
register('list_branches','List repository branches.',{repository,page},['repository'],
  a=>['/branches',{page:a.page||1,per_page:20}],rows=>rows.map(x=>({branch:x.name,sha:x.commit.sha})));
register('list_pull_files','List changed filenames in a pull request.',{repository,number,page},['repository','number'],
  a=>['/pulls/'+a.number+'/files',{page:a.page||1,per_page:20}],rows=>rows.map(x=>pick(x,'filename status additions deletions sha')));
register('list_workflow_runs','List GitHub Actions runs.',{repository,page},['repository'],
  a=>['/actions/runs',{page:a.page||1,per_page:20}],x=>x.workflow_runs.map(r=>pick(r,'id name display_title head_branch status conclusion html_url created_at')));
register('list_releases','List 20 GitHub releases, including prereleases, tags and published .mpp assets.',{repository,page},['repository'],
  a=>['/releases',{page:a.page||1,per_page:20}],rows=>rows.map(r=>({...pick(r,'tag_name name prerelease draft published_at html_url'),
    bundles:(r.assets||[]).filter(x=>/\.mpp(?:\.asc)?$/i.test(x.name)).map(x=>pick(x,'name size browser_download_url'))})));
export const specs = Array.from(tools.values(), x=>x.spec);

register('list_repositories','List the configured personal account’s public and private repositories, 20 per page. Follow nextPage only when needed.',{page},[],a=>['/user/repos',{affiliation:'owner',visibility:'all',sort:'full_name',direction:'asc',page:a.page||1,per_page:20}]);
export const accountSpec=tools.get('list_repositories').spec;

function validate(schema,args) {
  const invalid = ()=>{throw new Notice('Invalid arguments. Check tools/list. No request sent.');};
  if (!args || typeof args!=='object' || Array.isArray(args)) invalid();
  for (const key of schema.required) if (!Object.hasOwn(args,key)) invalid();
  for (const [key,value] of Object.entries(args)) {
    if (!Object.hasOwn(schema.properties,key)) invalid();
    const rule=schema.properties[key];
    if (rule.type==='integer') {
      if (!Number.isSafeInteger(value) || value<rule.minimum || value>rule.maximum) invalid();
    } else if (typeof value!=='string'||/[\x00-\x1f\x7f]/.test(value)||value.length>(rule.maxLength??256)||
      value.length<(rule.minLength??0)||(rule.pattern&&!new RegExp(rule.pattern).test(value))||
      (rule.enum&&!rule.enum.includes(value))) invalid();
  }
  if (args.repository && ['.','..'].includes(args.repository.split('/')[1])) invalid();
}

function request(path,token,signal) {
  // No redirect following, connection reuse, pagination, or automatic retries.
  return new Promise((resolve,reject)=>{
    const headers={'User-Agent':'morphe-mcp/4.0','Accept':'application/vnd.github+json','X-GitHub-Api-Version':'2026-03-10'};
    if (token) headers.Authorization='Bearer '+token;
    const req=https.request({hostname:'api.github.com',port:443,method:'GET',path,headers,agent:false,signal},res=>{
      const result={status:res.statusCode,headers:res.headers,body:''};
      res.on('error',()=>resolve(result));
      if (res.statusCode!==200) { res.destroy(); resolve(result); return; }
      const chunks=[];
      let size=0;
      res.on('data',chunk=>{
        size+=chunk.length;
        if(size>4_000_000) { resolve(result); res.destroy(); }
        else chunks.push(chunk);
      });
      res.on('end',()=>{result.body=Buffer.concat(chunks).toString('utf8');resolve(result);});
    });
    req.on('error',reject);
    req.end();
  });
}

export function createClient({env=process.env,owner,folder,send=request,clock=Date.now}={}) {
  const token=env.PACED_GITHUB_TOKEN?.trim();
  const allowed=env.PACED_REPOS?.toLowerCase().split(',').map(s=>s.trim()).filter(Boolean);
  if(owner&&(!token||allowed))throw new Notice('Select a single personal account with an access token.');
  if (token && !owner && !allowed?.length) throw new Notice('Set PACED_REPOS to the allowed owner/name list when using a token.');
  if (allowed && !allowed.length) throw new Notice('PACED_REPOS is empty.');
  const budget=new Budget(limits(env),folder);
  let active=false;
  async function call(name,args={},signal=new AbortController().signal) {
    const tool=tools.get(name);
    if (!tool) throw new Notice('Unknown tool. This server is read-only.');
    validate(tool.spec.inputSchema,args);
    if (!tool.route) return {...budget.inspect(clock()),authenticated:!!token,repositoryFilter:!!allowed||!!owner,
      ...(owner?{owner,uploadTarget:env.PACED_TARGET||null,authentication:'personal-token'}:{})};
    const listing=name==='list_repositories';
    if(listing&&!owner) throw new Notice('Repository discovery requires personal account mode.');
    if(owner&&!listing&&args.repository.split('/')[0].toLowerCase()!==owner)
      throw new Notice('Repository outside the configured personal account. No request sent.');
    if (allowed && !allowed.includes(args.repository.toLowerCase())) throw new Notice('Repository outside PACED_REPOS. No request sent.');
    const [suffix,params={}]=tool.route(args);
    const query=new URLSearchParams(Object.entries(params).filter(([,v])=>v!==undefined)).toString();
    const url=(listing?'':'/repos/'+args.repository)+suffix+(query?'?'+query:'');
    if (active) throw new Notice('Already handling a request. No request sent. Do not retry automatically.');
    active=true;
    try {
      signal.throwIfAborted();
      let ticket=budget.reserve(clock);
      if (ticket.delay) {
        await sleep(ticket.delay+15,undefined,{signal});
        ticket=budget.reserve(clock);
      }
      if (!ticket.id) throw new Notice('Local limit. No request sent.');
      let response={status:0,headers:{}}, wait;
      try {
        signal.throwIfAborted();
        response=await send(url,token,AbortSignal.any([signal,AbortSignal.timeout(15000)]));
      } catch {} finally { wait=budget.finish(ticket.id,response,clock); }
      if (response.status!==200) {
        const why=response.status===401?'Check your local token.':response.status===404?'Check the path and permissions.':response.status===403?'Access denied or rate limited.':'';
        throw new Notice((response.status?'GitHub HTTP '+response.status:'Connection failed or cancelled')+'. '+why+' Paused for '+wait+' seconds. Do not retry automatically.');
      }
      if (!response.body) throw new Notice('Response too large or incomplete. Stop here.');
      const value=tool.render(JSON.parse(response.body));
      if(listing){
        if(!Array.isArray(value)||value.some(r=>typeof r?.full_name!=='string'||r.full_name.split('/')[0].toLowerCase()!==owner))
          throw new Notice('Repository owner mismatch. Verify the username and token in setup.');
        const page=args.page||1;
        const next=/<[^>]+>;\s*rel="next"/.test(response.headers.link||'');
        return {page,nextPage:next?page+1:null,
          repositories:value.map(r=>pick(r,'full_name private archived default_branch html_url')),
          ...(wait?{cooldownSeconds:wait}:{})};
      }
      return wait ? {cooldownSeconds:wait,result:value}:value;
    } finally {active=false;}
  }
  return {call,close:()=>budget.close()};
}
