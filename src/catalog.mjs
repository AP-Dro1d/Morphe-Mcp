import {guard,cleanPath} from './api.mjs';
export const string=(maxLength=4096)=>({type:'string',minLength:1,maxLength});
export const text={type:'string',maxLength:65000};
export const id={type:'integer',minimum:1,maximum:Number.MAX_SAFE_INTEGER};
export const bool={type:'boolean'};
export const sha={type:'string',pattern:'^[0-9a-fA-F]{40}$',maxLength:40};
export const choice=(...values)=>({type:'string',enum:values});
export const list=(items=string(200),maxItems=100)=>({type:'array',items,minItems:1,maxItems});
export const obj=(properties,required=[])=>({type:'object',properties,required,additionalProperties:false});
export const repo={...string(140),pattern:'^[A-Za-z0-9][A-Za-z0-9-]{0,38}/[A-Za-z0-9_.-]{1,100}$'};
export const repoKey={repository_full_name:repo};
export const selectors={...repoKey,repository_id:id,repository_url:string(2000)};
export const page={page:{...id,maximum:10000},per_page:{...id,maximum:100}};
export const ref=string(255);
export const path=string(1024);
export const pr={pr_number:id};
export const issue={issue_number:id};
export const paging=(a,n=30)=>({page:a.page??1,per_page:a.per_page??n});

function validate(schema,value){
  if(schema.enum){guard(schema.enum.includes(value));return;}
  if(schema.anyOf){guard(schema.anyOf.some(s=>{try{validate(s,value);return true;}catch{return false;}}));return;}
  if(schema.type==='array'){
    guard(Array.isArray(value)&&value.length>=schema.minItems&&value.length<=schema.maxItems);
    for(const v of value)validate(schema.items,v);
  }else if(schema.type==='object'){
    guard(value&&typeof value==='object'&&!Array.isArray(value));
    for(const k of schema.required)guard(Object.hasOwn(value,k),'Missing input '+k+'.');
    for(const [k,v] of Object.entries(value)){
      guard(Object.hasOwn(schema.properties,k),'Unexpected input. See tools/list.');
      validate(schema.properties[k],v);
    }
  }else if(schema.type==='integer')guard(Number.isSafeInteger(value)&&value>=schema.minimum&&value<=schema.maximum);
  else if(schema.type==='string')guard(typeof value==='string'&&value.length>=(schema.minLength||0)&&value.length<=schema.maxLength&&!value.includes('\0')&&(!schema.pattern||new RegExp(schema.pattern).test(value)));
  else guard(typeof value===schema.type);
}
export function register(defs,write=false){
  return (name,description,props,required,run,scope='repo')=>{
    const fields=scope==='repo'?{...repoKey,...props}:scope==='selector'?{...selectors,...props}:props;
    const req=scope==='repo'?['repository_full_name',...required]:required;
    const inputSchema=obj(fields,req);
    const spec={name,description:description+(scope==='selector'?' Supply one repository name, ID or GitHub URL.':'')+
      (write?' Requires confirmation.':''),
      inputSchema,annotations:{readOnlyHint:!write,destructiveHint:write,idempotentHint:!write,openWorldHint:true}};
    guard(!defs.has(name),'Duplicate tool.');
    defs.set(name,{spec,run,write,scope,check:a=>validate(inputSchema,a)});
  };
}
export function parseRepo(value){
  validate(repo,value);cleanPath(value);return value;
}
export function fromUrl(value){
  const u=new URL(value);
  guard(u.protocol==='https:'&&!u.username&&!u.password&&!u.port&&['github.com','api.github.com'].includes(u.hostname),'Use a GitHub.com URL.');
  const parts=u.pathname.split('/').slice(1);
  if(u.hostname==='api.github.com')guard(parts.shift()==='repos');
  guard(parts.length>=2);
  return parseRepo(parts[0]+'/'+parts[1].replace(/\.git$/i,''));
}
export async function resolveRepo(a,c){
  guard(Object.keys(selectors).filter(k=>Object.hasOwn(a,k)).length===1,'Supply exactly one repository selector.');
  if(a.repository_id){
    const info=await c.get('/repositories/'+a.repository_id);
    guard(info.id===a.repository_id);c.info=info;
    return parseRepo(info.full_name);
  }
  return a.repository_url?fromUrl(a.repository_url):parseRepo(a.repository_full_name);
}
export const splitRepo=r=>{const [owner,name]=r.split('/');return {owner,name};};
export const normalized=o=>({...Object.fromEntries(['id','node_id','number','title','body','state','locked','draft','created_at','updated_at','closed_at','merged_at','html_url','mergeable','mergeable_state','merged','milestone','auto_merge'].filter(k=>k in o).map(k=>[k,o[k]])),
  author:o.user?.login,assignees:o.assignees?.map(x=>x.login),labels:o.labels?.map(x=>x.name??x),
  reviewers:o.requested_reviewers?.map(x=>x.login),teams:o.requested_teams?.map(x=>x.slug),
  head:o.head&&{ref:o.head.ref,sha:o.head.sha,repository:o.head.repo?.full_name},base:o.base&&{ref:o.base.ref,sha:o.base.sha,repository:o.base.repo?.full_name}});
export function fixedDev(branch='dev'){guard(branch==='dev','This tool accepts dev only. Use morphe_check_dev and personal approval for main.');return 'dev';}
export const reaction=choice('+1','-1','laugh','confused','heart','hooray','rocket','eyes');
export const pickInput=(v,...keys)=>Object.fromEntries(keys.filter(k=>Object.hasOwn(v,k)).map(k=>[k,v[k]]));
export const nonempty=v=>{guard(Object.keys(v).length,'Supply at least one change.');return v;};
