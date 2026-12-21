import {Budget,Notice,limits} from './budget.mjs';
import {setTimeout as sleep} from 'node:timers/promises';
import {createWriteStream,mkdirSync,unlinkSync} from 'node:fs';
import {homedir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {randomUUID} from 'node:crypto';
import {pipeline} from 'node:stream/promises';

export function guard(ok,message='Invalid input. See the tool schema.'){if(!ok)throw new Notice(message);}
export const enc=x=>encodeURIComponent(String(x));
export const cleanPath=s=>{
  guard(typeof s==='string'&&s.length>0&&!/[\x00-\x1f\x7f\\]/.test(s)&&!s.split('/').some(p=>!p||p==='.'||p==='..'||p.toLowerCase()==='.git'),'Invalid GitHub path or ref.');
  return s.split('/').map(enc).join('/');
};
export const query=params=>new URLSearchParams(Object.entries(params).filter(([,v])=>v!=null)).toString();
export const select=(o,keys)=>Object.fromEntries(keys.split(' ').filter(k=>o?.[k]!==undefined).map(k=>[k,o[k]]));
const meg=1024*1024;
export function canDownload(u) {
  return u.protocol==='https:'&&!u.port&&!u.username&&!u.password&&
    (['github.com','codeload.github.com','objects.githubusercontent.com','raw.githubusercontent.com','github-releases.githubusercontent.com',
      'private-user-images.githubusercontent.com','user-images.githubusercontent.com','release-assets.githubusercontent.com',
      'github-production-user-asset-6210df.s3.amazonaws.com','github-production-repository-file-5c1aeb.s3.amazonaws.com'].includes(u.hostname)||
    /^[a-z0-9-]+\.blob\.core\.windows\.net$/.test(u.hostname)||/^[\w-]+\.actions\.githubusercontent\.com$/.test(u.hostname));
}
function privateFile(root,ext){
  mkdirSync(root,{recursive:true,mode:0o700});
  return join(root,randomUUID()+'.'+ext);
}
export async function storeFile(data,folder,extension,signal){
  guard(/^(zip|bin|txt|json|patch|diff|png|jpg|gif|webp|mp4|webm|mov|avif|pdf|gz)$/.test(extension));
  const path=privateFile(folder,extension);
  let bytes=0;
  try{
    await pipeline(data,async function*(source){
      for await(const part of source){
        bytes+=part.length;
        guard(bytes<=256*meg,'Download exceeds 256 MiB. No file retained.');
        yield part;
      }
    },createWriteStream(path,{flags:'wx',mode:0o600}),{signal});
    return {file_uri:pathToFileURL(path).href,path,bytes};
  }catch(e){try{unlinkSync(path);}catch{}throw e;}
}
export function apiClient({env,folder,fetcher=globalThis.fetch,clock=Date.now,gate,downloads=join(homedir(),'.github-paced-mcp','downloads')}){
  const budget=gate||new Budget(limits(env),folder);
  const token=env.PACED_GITHUB_TOKEN;
  async function paced(signal,task,lease=145000){
    signal.throwIfAborted();
    let ticket=budget.reserve(clock,lease,60000);
    if(ticket.delay){
      await sleep(ticket.delay+10,undefined,{signal});
      ticket=budget.reserve(clock,lease,60000);
    }
    guard(ticket.id,'Rate limit busy. Check rate_status.');
    const charge={status:0,headers:{}};
    try{return await task(charge);}
    finally{budget.finish(ticket.id,charge,clock);}
  }
  function context(signal){
    async function request(path,{method='GET',payload,auth=token,accept='application/vnd.github+json',format='json',params={},allow404=false,branchRename=false,media=false}={}){
      const suffix=query(params);
      let u=media?new URL(path):new URL('https://api.github.com'+path+(suffix?'?'+suffix:''));
      guard(media?canDownload(u):u.origin==='https://api.github.com'&&path.startsWith('/')&&!path.includes('#'));
      for(let hop=0;hop<=4;hop++){
        const out=await paced(signal,async charge=>{
          const headers={'User-Agent':'morphe-mcp/4.0',Accept:accept};
          if(!media&&hop===0){
            headers['X-GitHub-Api-Version']='2026-03-10';
            if(auth)headers.Authorization='Bearer '+auth;
          }
          if(payload!==undefined)headers['Content-Type']='application/json';
          const cancel=AbortSignal.any([signal,AbortSignal.timeout(120000)]);
          let res;
          try{
            res=await fetcher(u,{method,headers,body:payload===undefined?undefined:JSON.stringify(payload),redirect:'manual',signal:cancel});
          }catch{throw new Notice('Network error. Verify GitHub state before repeating any write.');}
          charge.status=res.status;charge.headers=Object.fromEntries(res.headers);
          if([301,302,303,307,308].includes(res.status)){
            await res.body?.cancel();
            if(branchRename&&method==='GET'&&res.status===301&&res.headers.has('location')){
              const location=new URL(res.headers.get('location'),u);
              guard(location.origin===u.origin&&!location.username&&!location.password,'Unexpected branch redirect.');
              const match=location.pathname.match(/^\/(?:repos\/[^/]+\/[^/]+|repositories\/\d+)\/branches\/(.+)$/);
              guard(match,'Unrecognized branch rename.');
              const renamed=decodeURIComponent(match[1]);
              cleanPath(renamed);
              charge.status=200;
              return {renamed};
            }
            guard(method==='GET'&&['zip','media','logs'].includes(format)&&res.headers.has('location'),'Unexpected redirect refused.');
            const next=new URL(res.headers.get('location'),u);
            guard(canDownload(next),'Download host was not recognised. Authorization was not forwarded.');
            charge.status=200;
            return {next};
          }
          if(!res.ok){
            await res.body?.cancel();
            if(allow404&&res.status===404){charge.status=200;return {value:null};}
            const advice=({401:'Check the selected account and token.',403:'Check permissions, rate limits and repository rules.',404:'Check the path and repository visibility.',409:'Refresh your branch, SHA or GitHub state.',422:'Check GitHub validation rules and branch state.',429:'Wait for the cooldown.'})[res.status];
            throw new Notice('GitHub HTTP '+res.status+'. '+(advice||'Verify status on GitHub.')+' No automatic retry.');
          }
          if(res.status===204||!res.body)return {value:{ok:true}};
          if(format==='zip'||format==='media'){
            const mime=(res.headers.get('content-type')||'').split(';')[0].toLowerCase();
            const type=format==='zip'?'zip':({'image/jpeg':'jpg','image/png':'png','image/gif':'gif','image/webp':'webp','image/avif':'avif',
              'video/mp4':'mp4','video/webm':'webm','video/quicktime':'mov','application/octet-stream':'bin'})[mime];
            guard(type&&mime!=='text/html','Expected an attachment or archive. Sign-in pages are not downloaded.');
            return {value:{...await storeFile(res.body,downloads,type,cancel),mime}};
          }
          const parts=[];let n=0;
          for await(const part of res.body){
            n+=part.length;guard(n<=48*meg,'Response exceeds 48 MiB. Request a smaller page.');
            parts.push(part);
          }
          const raw=Buffer.concat(parts);
          if(format==='binary')return {value:raw};
          const text=raw.toString('utf8');
          const value=format==='json'?JSON.parse(text||'{}'):text;
          return {value,more:/(?:^|,)\s*<[^>]+>;\s*rel="next"/.test(res.headers.get('link')||'')};
        });
        if(out.next){u=out.next;continue;}
        return out;
      }
      throw new Notice('Download redirect limit exceeded.');
    }
    async function get(path,params={},options={}){return (await request(path,{...options,params})).value;}
    async function send(method,path,payload,auth){return (await request(path,{method,payload,auth})).value;}
    async function pages(path,params={},field=null,auth){
      const items=[];
      for(let page=1;page<=100;page++){
        const {value,more}=await request(path,{params:{...params,per_page:100,page},auth});
        const batch=field?value[field]:value;guard(Array.isArray(batch),'Unexpected paginated response.');
        items.push(...batch);
        if(!more)return items;
      }
      throw new Notice('Over 100 pages. Narrow the query.');
    }
    async function graph(query,variables,auth){
      const reply=await send('POST','/graphql',{query,variables},auth);
      guard(!reply.errors?.length&&reply.data,'GitHub GraphQL rejected the operation. Check permissions, IDs and branch policy. No retry.');
      return reply.data;
    }
    return {signal,request,get,send,pages,graph,charge:fn=>paced(signal,fn,320000),
      save:(bytes,ext)=>storeFile([bytes],downloads,ext,signal)};
  }
  return {context,budget,close:()=>budget.close()};
}
