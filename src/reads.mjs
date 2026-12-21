import {readFileSync} from 'node:fs';
import {guard,select,cleanPath,enc} from './api.mjs';
import {register,id,text,sha,ref,pr,issue,page,paging,string,choice,list,bool,obj,normalized,splitRepo,repo,parseRepo,fromUrl,path,pickInput} from './catalog.mjs';
const compactRepo=r=>select(r,'id node_id full_name private visibility default_branch description html_url archived permissions updated_at pushed_at');
const simpleIssue=r=>({...normalized(r),repository_url:r.repository_url,is_pull_request:!!r.pull_request});
const commitBrief=o=>({sha:o.sha,author:o.author?.login,date:o.commit?.author?.date,message:o.commit?.message,html_url:o.html_url});
const checkSummary=r=>({...select(r,'id name status conclusion html_url details_url started_at completed_at head_sha'),app_id:r.app?.id});
const review=o=>({...select(o,'id node_id state body submitted_at html_url commit_id'),author:o.user?.login});
const qstr=string(500);
const fmt=choice('diff','patch');
const media=(f='diff')=>({accept:'application/vnd.github.'+f,format:'text'});
const checkSetup=async(c,repoName)=>c.info||c.get('/repos/'+repoName);
const scopeSelector={repository_full_name:repo,org:string(39),repository_name:string(100)};
const validateQuery=(q)=>{
  guard(q.trim().length>0&&!/[\x00-\x1f]/.test(q),'Supply search terms.');
  return q.trim();
};
function scoped(a,c,defaultOwner=false){
  guard([a.repository_full_name,a.org||a.repository_name].filter(Boolean).length<=1,'Select one repository or organization scope.');
  if(a.repository_full_name)return ' repo:'+parseRepo(a.repository_full_name);
  if(a.repository_name)return ' repo:'+parseRepo((a.repository_name.includes('/')?'':(a.org||c.owner)+'/')+a.repository_name);
  if(a.org){guard(/^[a-zA-Z0-9-]+$/.test(a.org));return ' org:'+a.org;}
  return defaultOwner?' user:'+c.owner:'';
}
const recent=(n=100)=>({...id,maximum:n});
async function searchMany(c,route,q,limit,params={},accept){
  const items=[];
  for(let page=1;items.length<limit;page++){
    const per_page=Math.min(limit,100);
    const res=await c.get('/search/'+route,{q,per_page,page,...params},{accept});
    items.push(...res.items);
    if(res.items.length<per_page||items.length>=res.total_count||items.length>=1000)break;
  }
  return items.slice(0,limit);
}
const repoPublic=/^(?:$|labels(?:\/[^/]+)?|contents(?:\/.*)?|pulls(?:\/.*)?|issues(?:\/.*)?|commits(?:\/.*)?|branches(?:\/.*)?|compare\/.+|actions\/(?:runs|jobs|workflows|artifacts)(?:\/.*)?|releases(?:\/.*)?|git\/(?:blobs|trees|refs|ref|tags|commits|matching-refs)(?:\/.*)?|statuses\/.+|rulesets(?:\/.*)?|rules\/branches\/.+|check-runs\/\d+(?:\/annotations)?|tags)$/;
async function safeFetch(a,c){
  const u=new URL(a.url);
  guard(u.protocol==='https:'&&!u.port&&!u.username&&!u.password&&!u.hash,'Use an HTTPS GitHub URL.');
  const parts=u.pathname.slice(1).replace(/\/$/,'').split('/').map(x=>decodeURIComponent(x));
  guard(!parts.some(p=>!p||/[\\\x00-\x1f]/.test(p)||p.split('/').some(piece=>['.','..',''].includes(piece))||/%[0-9a-f]{2}/i.test(p)),'Invalid URL path.');
  const params={};
  for(const [k,v] of u.searchParams){
    guard(/^(?:q|page|per_page|ref|sha|base|head|sort|direction|order|path|state|status|filter|branch|head_sha|since|until|author|event|name|labels|recursive|include_parents|actor|created|check_name)$/.test(k),'Unsupported query parameter.');
    params[k]=v;
  }
  if(u.hostname==='api.github.com'&&parts[0]==='search'){
    guard(parts.length===2&&['issues','code'].includes(parts[1])&&!!params.q);
    return c.get('/search/'+parts[1],params);
  }
  if(u.hostname==='api.github.com')guard(parts.shift()==='repos');
  else guard(['github.com','raw.githubusercontent.com'].includes(u.hostname),'Use a GitHub repository or GitHub REST URL.');
  const name=parseRepo(parts.shift()+'/'+parts.shift());
  const base='/repos/'+name;
  if(u.hostname==='raw.githubusercontent.com'||(u.hostname==='github.com'&&['blob','raw','tree'].includes(parts[0]))){
    if(u.hostname==='github.com')parts.shift();
    const rev=parts.shift();guard(rev);
    const info=await c.get(base+'/contents'+(parts.length?'/'+cleanPath(parts.join('/')):''),{ref:rev});
    if(Array.isArray(info))return info;
    return {path:info.path,sha:info.sha,text:asText(info)};
  }
  guard(u.hostname==='api.github.com'||parts.length===0,'Use an API URL for repository subresources.');
  const route=parts.join('/');
  guard(repoPublic.test(route)&&!/(?:^|\/)(?:secrets|tokens|credentials|variables|logs|zip|download)(?:\/|$)/i.test(route.replace(/^contents\//,'contents-safe:')),'Resource outside the supported GET list.');
  return c.get(base+(route?'/'+parts.map(enc).join('/') :''),params);
}
function asText(file){
  guard(file.encoding==='base64'&&typeof file.content==='string','No inline file content. Use fetch_git_blob with its SHA.');
  const bytes=Buffer.from(file.content,'base64');
  guard(!bytes.includes(0),'This file contains binary content.');
  try{return new TextDecoder('utf-8',{fatal:true}).decode(bytes);}catch{guard(false,'Select base64 for a binary file.');}
}
const prs=(c,a)=>c.base+'/pulls/'+a.pr_number;
async function timeline(c,a){
  const root=prs(c,a);
  const rows=[];
  for(const [kind,route] of [['issue_comment',c.base+'/issues/'+a.pr_number+'/comments'],['review_comment',root+'/comments'],['review',root+'/reviews']]){
    for(const item of await c.pages(route))rows.push({kind,author:item.user?.login,...select(item,'id node_id created_at submitted_at updated_at state body html_url path line in_reply_to_id pull_request_review_id')});
  }
  return rows.sort((x,y)=>(x.submitted_at||x.created_at||'').localeCompare(y.submitted_at||y.created_at||''));
}
async function repoBatch(a,c){
  const vars={},decl=[],fields=[];
  a.repositories.forEach((key,i)=>{
    guard(key.repository_full_name||key.repository_id,'Supply a name or ID for each repository.');
    if(!key.repository_full_name)return;
    const parts=splitRepo(parseRepo(key.repository_full_name));
    vars['o'+i]=parts.owner;vars['n'+i]=parts.name;
    decl.push('$o'+i+':String!','$n'+i+':String!');
    fields.push('r'+i+':repository(owner:$o'+i+',name:$n'+i+'){databaseId nameWithOwner visibility isPrivate url}');
  });
  const payload=fields.length?await c.send('POST','/graphql',{query:'query('+decl.join(',')+'){'+fields.join(' ')+'}',variables:vars}):{data:{}};
  guard(!payload.errors?.some(e=>e.type!=='NOT_FOUND'),'GitHub denied the repository batch.');
  const result=[];
  for(const [i,item] of a.repositories.entries()){
    const v=payload.data?.['r'+i];
    if(item.repository_id&&v?.databaseId!==item.repository_id){
      const current=await c.get('/repositories/'+item.repository_id,{},{allow404:true});
      result.push(current?compactRepo(current):null);
    }else result.push(v?{id:v.databaseId,full_name:v.nameWithOwner,private:v.isPrivate,visibility:v.visibility.toLowerCase(),html_url:v.url}:null);
  }
  return result;
}
async function prStatuses(a,c){
  const auth=await c.app.forRepo(c,{checks:'read',statuses:'read',pull_requests:'read',contents:'read'});
  const fields=a.pr_numbers.map((n,i)=>'pr'+i+':pullRequest(number:'+n+'){number state isDraft headRefOid baseRefOid commits(last:1){nodes{commit{statusCheckRollup{state contexts(first:50){totalCount nodes{... on CheckRun{name status conclusion} ... on StatusContext{context state}} pageInfo{hasNextPage}}}}}}}');
  const {repository}=await c.graph('query($owner:String!,$name:String!){repository(owner:$owner,name:$name){'+fields.join(' ')+'}}',splitRepo(c.repo),auth);
  return a.pr_numbers.map((n,i)=>{
    const p=repository['pr'+i];if(!p)return null;
    const rollup=p.commits.nodes[0]?.commit?.statusCheckRollup;
    return {...select(p,'number state isDraft headRefOid baseRefOid'),readiness:'UNKNOWN',checks:rollup??null,incomplete:!rollup||rollup.contexts.pageInfo.hasNextPage};
  });
}
export function readTools(defs){
  const add=register(defs);
  const global=(name,desc,props,required,run)=>add(name,desc,props,required,run,'global');
  global('get_profile','Read your own GitHub profile. nickname contains the login.',{},[],async(a,c)=>{
    const r=await c.get('/user');return {nickname:r.login,...select(r,'id login name avatar_url html_url bio company')};
  });
  global('get_user_login','Read your authenticated GitHub login.',{},[],async(a,c)=>({login:(await c.get('/user')).login}));
  add('get_repo','Read repository metadata.',{},[],(a,c)=>checkSetup(c,c.repo),'selector');
  add('check_repo_initialized','Check whether this repository has a branch.',{},[],async(a,c)=>{
    const info=await checkSetup(c,c.repo);
    const branches=await c.get(c.base+'/branches',{per_page:1});
    return {repository:info.full_name,initialized:branches.length>0,default_branch:info.default_branch};
  },'selector');
  global('get_repos','Resolve an ordered batch of repository names with optional numeric IDs.',{repositories:list(obj({repository_full_name:repo,repository_id:id}),50)},['repositories'],repoBatch);
  add('get_repo_collaborator_permission','Read one user’s effective repository permission.',{username:string(39)},['username'],(a,c)=>{
    guard(/^[\w-]+$/.test(a.username));
    return c.get(c.base+'/collaborators/'+enc(a.username)+'/permission');
  });
  add('get_repo_installation_id','Read your GitHub App installation ID for a repository.',{},[],async(a,c)=>({installation_id:(await c.app.installation(c,c.repo)).id}));
  add('check_repository_push_access','Check user push permission and the installed GitHub App’s Contents grant. Branch rules can still block a push.',{},[],async(a,c)=>{
    const p=await c.get(c.base);
    const app=c.app.id?await c.app.installation(c,c.repo):null;
    return {repository:p.full_name,user_can_push:p.permissions?.push??null,app_contents:app?.permissions?.contents??null,app_can_push:app?app.permissions?.contents==='write':null};
  });
  for(const k of ['list_installations','list_installed_accounts']){
    global(k,'List your GitHub App installations or their account identities.',{...page,account:string(39)},[],async(a,c)=>{
      const rows=await c.get('/app/installations',paging(a),{auth:c.app.jwt()});
      return rows.filter(x=>!a.account||x.account.login.toLowerCase()===a.account.toLowerCase()).map(x=>k==='list_installed_accounts'?x.account:select(x,'id app_id account repository_selection suspended_at permissions'));
    });
  }
  global('list_repositories_by_installation','List repositories available to your selected GitHub App installation.',{installation_id:id,...page},['installation_id'],async(a,c)=>{
    const auth=await c.app.token(c,a.installation_id,null,{metadata:'read'});
    const result=await c.get('/installation/repositories',paging(a),{auth});
    return {total_count:result.total_count,repositories:result.repositories.map(compactRepo)};
  });
  for(const [k,route] of [['list_user_orgs','/user/orgs'],['list_user_org_memberships','/user/memberships/orgs']])
    global(k,'List visible organization or membership data for this account.',page,[],(a,c)=>c.get(route,paging(a)));
  for(const k of ['list_repositories','list_repositories_by_affiliation']){
    global(k,'List visible repositories by page. Affiliation defaults to owner for list_repositories.',{...page,affiliation:choice('owner','collaborator','organization_member','owner,collaborator,organization_member'),visibility:choice('public','private','all')},[],async(a,c)=>{
      const args={...paging(a,20),affiliation:a.affiliation||(k==='list_repositories'?'owner':undefined),visibility:a.visibility||'all',sort:'full_name',direction:'asc'};
      const {value,more}=await c.request('/user/repos',{params:args});
      if(args.affiliation==='owner')guard(value.every(v=>v.full_name.split('/')[0].toLowerCase()===c.owner),'Unexpected GitHub account. Check setup.');
      return {page:args.page,nextPage:more?args.page+1:null,repositories:value.map(compactRepo)};
    });
  }
  global('fetch','GET an approved GitHub repository resource, raw file, code search or issue search. No private API families.',{url:string(4096)},['url'],safeFetch);
  add('list_commits','Read newest commits for a path or ref.',{...page,ref,path,author:string(100),since:string(64),until:string(64)},[],async(a,c)=>
    (await c.get(c.base+'/commits',{...paging(a),sha:a.ref,...pickInput(a,'path','author','since','until')})).map(commitBrief));
  add('fetch_file','Read UTF-8 or base64 repository file content. Optional inclusive lines are 1-based.',{path,ref,encoding:choice('utf-8','base64'),start_line:id,end_line:id},['path'],async(a,c)=>{
    const file=await c.get(c.base+'/contents/'+cleanPath(a.path),{ref:a.ref});
    guard(file.type==='file','Select a file, or use list_directory.');
    const base64=a.encoding==='base64';
    guard(!base64||(!a.start_line&&!a.end_line),'Line selection requires UTF-8.');
    guard(!a.end_line||a.end_line>=(a.start_line||1));
    guard(file.encoding==='base64','Use fetch_git_blob for larger files.');
    const content=base64?file.content.replace(/\s/g,''):asText(file).split('\n').slice((a.start_line||1)-1,a.end_line).join('\n');
    return {display_title:file.name,display_url:file.html_url,sha:file.sha,encoding:a.encoding||'utf-8',content};
  });
  add('list_directory','Read the root or a repository directory.',{path,ref},[],async(a,c)=>{
    const entries=await c.get(c.base+'/contents'+(a.path?'/'+cleanPath(a.path):''),{ref:a.ref});
    guard(Array.isArray(entries),'Select a directory.');
    return entries.map(x=>select(x,'name path sha type size html_url'));
  });
  for(const k of ['fetch_blob','fetch_git_blob']){
    add(k,'Read an immutable Git blob. Binary output is base64.',{sha,encoding:choice('utf-8','base64')},['sha'],async(a,c)=>{
      const r=await c.get(c.base+'/git/blobs/'+a.sha);
      const ascii=a.encoding==='utf-8';
      return {sha:r.sha,size:r.size,encoding:ascii?'utf-8':'base64',content:ascii?asText(r):r.content.replace(/\s/g,'')};
    });
  }
  for(const k of ['list_git_tree','list_git_tree_recursive']){
    add(k,'List a Git tree and report whether GitHub truncated the response.',{tree_sha:sha},['tree_sha'],async(a,c)=>{
      const r=await c.get(c.base+'/git/trees/'+a.tree_sha,k.endsWith('_recursive')?{recursive:1}:{});
      if(!r.truncated||!k.endsWith('_recursive'))return r;
      const tree=[],queue=[['',a.tree_sha]];
      while(queue.length){
        const [prefix,oid]=queue.shift();
        const part=await c.get(c.base+'/git/trees/'+oid);
        guard(!part.truncated,'GitHub truncated an individual tree.');
        for(const item of part.tree){
          const full=prefix+item.path;
          tree.push({...item,path:full});
          if(item.type==='tree')queue.push([full+'/',item.sha]);
        }
        guard(tree.length<300000,'Very large tree. Query subtrees separately.');
      }
      return {sha:r.sha,tree,truncated:false};
    });
  }
  add('get_commit_tree_sha','Read the immutable root tree SHA of a commit.',{sha},['sha'],async(a,c)=>({tree_sha:(await c.get(c.base+'/git/commits/'+a.sha)).tree.sha}));
  add('resolve_ref','Resolve a branch, tag or commit and validate a GitHub branch rename within the same repository.',{ref},['ref'],async(a,c)=>{
    cleanPath(a.ref);
    if(!/^[a-f0-9]{40}$/i.test(a.ref)){
      const name=a.ref.replace(/^refs\/heads\//,'');
      guard(name);
      const branch=await c.request(c.base+'/branches/'+enc(name),{allow404:true,branchRename:true});
      const record=branch.renamed?await c.get(c.base+'/branches/'+enc(branch.renamed)):branch.value;
      if(record){
        guard(!branch.renamed||record.name===branch.renamed,'Unconfirmed branch rename.');
        return {ref:record.name,sha:record.commit.sha,renamed_from:branch.renamed?name:undefined,html_url:record._links?.html};
      }
    }
    const r=await c.get(c.base+'/commits/'+enc(a.ref),{per_page:1});
    return {ref:a.ref,sha:r.sha,tree_sha:r.commit.tree.sha,html_url:r.html_url};
  });
  add('fetch_commit','Return commit metadata, URL and raw diff.',{sha},['sha'],async(a,c)=>{
    const route=c.base+'/commits/'+a.sha;
    return {commit:await c.get(route),diff:await c.get(route,{},media())};
  });
  add('get_commit_diff','Read a commit diff or patch.',{sha,format:fmt},['sha'],(a,c)=>c.get(c.base+'/commits/'+a.sha,{},media(a.format)));
  add('compare_commits','Compare two refs and include per-file statistics.',{base:ref,head:ref},['base','head'],async(a,c)=>{
    guard(!a.base.includes('...')&&!a.head.includes('...'));
    const data=await c.get(c.base+'/compare/'+enc(a.base)+'...'+enc(a.head));
    return {...select(data,'status ahead_by behind_by total_commits html_url'),files:data.files?.map(f=>select(f,'filename previous_filename status additions deletions changes sha')),
      possible_truncation:(data.files?.length??0)>=300};
  });
  add('get_commit_combined_status','Read a combined commit status and individual checks.',{ref},['ref'],async(a,c)=>{
    cleanPath(a.ref);
    return c.get(c.base+'/commits/'+enc(a.ref)+'/status');
  });
  add('fetch_commit_workflow_runs','Fetch up to 100 Actions runs at a commit. Event defaults to pull_request.',{sha,event:string(64)},['sha'],
    (a,c)=>c.get(c.base+'/actions/runs',{head_sha:a.sha,event:a.event||'pull_request',per_page:100}));
  for(const type of ['artifacts','jobs'])add('fetch_workflow_run_'+type,'Get one page of workflow '+type+'.',{run_id:id,...page},['run_id'],
    (a,c)=>c.get(c.base+'/actions/runs/'+a.run_id+'/'+type,{...paging(a,100),...(type==='jobs'?{filter:'latest'}:{})}));
  add('fetch_workflow_job_steps','Read a workflow job’s steps.',{job_id:id},['job_id'],async(a,c)=>(await c.get(c.base+'/actions/jobs/'+a.job_id)).steps);
  add('fetch_workflow_job_logs','Read decoded workflow job logs.',{job_id:id},['job_id'],(a,c)=>c.get(c.base+'/actions/jobs/'+a.job_id+'/logs',{},{format:'logs'}));
  add('download_workflow_artifact','Download an Actions ZIP to private local storage.',{artifact_id:id},['artifact_id'],(a,c)=>c.get(c.base+'/actions/artifacts/'+a.artifact_id+'/zip',{},{format:'zip'}));
  add('download_git_tree_archive','Download a ZIP at a full immutable Git SHA. A commit SHA can pin a verified root tree.',{tree_sha:sha,commit_sha:sha},['tree_sha'],async(a,c)=>{
    if(a.commit_sha)guard((await c.get(c.base+'/git/commits/'+a.commit_sha)).tree.sha===a.tree_sha,'The supplied commit does not have this root tree.');
    return c.get(c.base+'/zipball/'+(a.commit_sha||a.tree_sha),{},{format:'zip'});
  });
  global('download_user_content','Download a GitHub issue or PR attachment without forwarding credentials to media hosts.',{url:string(4096),source_url:string(4096)},['url','source_url'],async(a,c)=>{
    const u=new URL(a.url),s=new URL(a.source_url);
    fromUrl(a.source_url);
    guard(s.hostname==='github.com'&&/^\/[^/]+\/[^/]+\/(issues|pull)\/\d+/.test(s.pathname),'Select an issue or PR as the source.');
    guard((u.hostname==='github.com'&&/^\/user-attachments\/(assets|files)\//.test(u.pathname))||['private-user-images.githubusercontent.com','user-images.githubusercontent.com'].includes(u.hostname),'Supply a GitHub attachment URL.');
    const file=await c.get(a.url,{},{media:true,format:'media'});
    if(u.hostname==='private-user-images.githubusercontent.com'&&file.bytes<310000)
      return {...file,base64:readFileSync(file.path).toString('base64')};
    return file;
  });
  add('get_check_run','Read one check only if it belongs to the requested GitHub App.',{check_run_id:id,app_id:id},['check_run_id','app_id'],async(a,c)=>{
    const auth=c.app.id===a.app_id?await c.app.forRepo(c,{checks:'read'}):undefined;
    const run=await c.get(c.base+'/check-runs/'+a.check_run_id,{},{auth});
    guard(run.app?.id===a.app_id,'GitHub App does not match.');
    return run;
  });
  add('get_latest_check_run','Read the newest check matching an optional app and name.',{ref,name:string(256),app_id:id},['ref'],async(a,c)=>{
    cleanPath(a.ref);
    const auth=c.app.id?await c.app.forRepo(c,{checks:'read'}):undefined;
    const rows=await c.pages(c.base+'/commits/'+enc(a.ref)+'/check-runs',{filter:'latest',check_name:a.name,app_id:a.app_id},'check_runs',auth);
    const latest=rows.filter(r=>!a.app_id||a.app_id===r.app?.id).sort((x,y)=>y.id-x.id)[0];
    return latest?checkSummary(latest):null;
  });
  add('fetch_issue','Read an issue and its metadata.',issue,['issue_number'],async(a,c)=>simpleIssue(await c.get(c.base+'/issues/'+a.issue_number)),'selector');
  add('fetch_issue_comments','Read all pages of top-level conversation comments.',issue,['issue_number'],(a,c)=>c.pages(c.base+'/issues/'+a.issue_number+'/comments'));
  for(const [name,field,part] of [['pr','pr_number','issues/'],['issue_comment','comment_id','issues/comments/'],['pr_review_comment','comment_id','pulls/comments/']])
    add('get_'+name+'_reactions','List reactions on a '+name.replaceAll('_',' ')+'.',{[field]:id},[field],(a,c)=>c.pages(c.base+'/'+part+a[field]+'/reactions'));
  add('get_pr_info','Read PR metadata and revisions.',pr,['pr_number'],async(a,c)=>normalized(await c.get(prs(c,a))));
  add('get_pr_mergeability','Read current merge readiness and both SHAs. Unknown means pending.',pr,['pr_number'],async(a,c)=>{
    const p=await c.get(prs(c,a));
    return {head_sha:p.head.sha,base_sha:p.base.sha,state:p.state,mergeable:p.mergeable===null?'UNKNOWN':p.mergeable?'MERGEABLE':'CONFLICTING',mergeable_state:p.mergeable_state};
  });
  add('get_pr_statuses','Batch PR checks in caller order using your GitHub App. Incomplete results are never proof of success.',{pr_numbers:list(id,20)},['pr_numbers'],prStatuses);
  add('fetch_pr','Read a PR with its diff and optional merged discussion.',{...pr,include_comments:bool},['pr_number'],async(a,c)=>{
    const route=prs(c,a);
    return {pr:normalized(await c.get(route)),diff:await c.get(route,{},media()),comments:a.include_comments?await timeline(c,a):undefined};
  });
  add('fetch_pr_comments','Combine thread replies, reviews and conversation comments across pages.',pr,['pr_number'],(a,c)=>timeline(c,a));
  add('get_pr_diff','Read a PR diff or patch.',{...pr,format:fmt},['pr_number'],(a,c)=>c.get(prs(c,a),{},media(a.format)));
  add('list_pull_request_reviews','Read all review submissions.',pr,['pr_number'],async(a,c)=>(await c.pages(prs(c,a)+'/reviews')).map(review));
  add('list_pull_request_review_threads','Read review threads with resolved state and GraphQL IDs. Follow the cursor for later pages.',{...pr,after:string(1000)},['pr_number'],async(a,c)=>{
    const data=await c.graph('query($owner:String!,$name:String!,$n:Int!,$after:String){repository(owner:$owner,name:$name){pullRequest(number:$n){reviewThreads(first:50,after:$after){nodes{id isResolved isOutdated path line comments(first:20){nodes{id databaseId author{login} body url} pageInfo{hasNextPage endCursor}}} pageInfo{hasNextPage endCursor}}}}}',
      {...splitRepo(c.repo),n:a.pr_number,after:a.after});
    return data.repository.pullRequest.reviewThreads;
  });
  for(const k of ['list_pr_changed_filenames','fetch_pr_patch','fetch_pr_file_patch']){
    const single=k==='fetch_pr_file_patch';
    add(k,'Read all available changed-file pages.'+(single?' Supply a filename exactly as listed.':''),
      {...pr,...(single?{path}:{})},single?['pr_number','path']:['pr_number'],async(a,c)=>{
        const files=await c.pages(prs(c,a)+'/files');
        const format=f=>({...select(f,'filename previous_filename sha additions deletions status'),patch:f.patch??null});
        if(single){
          const f=files.find(f=>f.filename===a.path);
          guard(f,'That filename is absent from the PR. Use list_pr_changed_filenames.');
          return format(f);
        }
        return {possible_truncation:files.length>=3000,files:files.map(f=>k==='list_pr_changed_filenames'?f.filename:format(f))};
      });
  }
  add('get_users_recent_prs_in_repo','Find your latest PRs in a repo. Diff retrieval costs one extra operation per PR.',
    {limit:recent(1000),include_diff:bool},[],async(a,c)=>{
      const results=await searchMany(c,'issues','is:pr author:@me repo:'+c.repo,a.limit||10,{sort:'created',order:'desc'});
      const out=[];
      for(const r of results)out.push({...simpleIssue(r),diff:a.include_diff?await c.get(c.base+'/pulls/'+r.number,{},media()):undefined});
      return out;
    });
  global('list_recent_issues','Read recently updated visible issues across repositories.',{top_k:recent(1000),filter:choice('assigned','created','mentioned','subscribed','repos','all')},[],async(a,c)=>{
    const out=[],limit=a.top_k||20;
    for(let pg=1;out.length<limit;pg++){
      const {value,more}=await c.request('/issues',{params:{filter:a.filter||'all',state:'all',sort:'updated',per_page:100,page:pg}});
      out.push(...value.filter(x=>!x.pull_request).map(simpleIssue));
      if(!more)break;
      guard(pg<100,'Too many pages. Restrict the issue filter.');
    }
    return out.slice(0,limit);
  });
  add('search_branches','Search repository branch names by substring.',{query:qstr},['query'],async(a,c)=>
    (await c.pages(c.base+'/branches')).filter(r=>r.name.toLowerCase().includes(a.query.toLowerCase())).map(r=>({name:r.name,sha:r.commit.sha})));
  global('search','Search default-branch code for plain keywords and return matching snippets.',{...scopeSelector,query:qstr,topn:recent(100)},['query'],async(a,c)=>{
    guard(!/(?:^|\s)(?:is|repo|org|user):/i.test(a.query),'Use plain search terms and separate scope fields.');
    const rows=await searchMany(c,'code',validateQuery(a.query)+scoped(a,c),a.topn||10,{},'application/vnd.github.text-match+json');
    return rows.map(r=>({...select(r,'name path sha html_url'),repository:r.repository.full_name,excerpts:r.text_matches?.map(t=>t.fragment)}));
  });
  for(const what of ['issues','prs','commits','repositories','installed_repositories_streaming','installed_repositories_v2']){
    const installed=what.startsWith('installed_');
    const type=installed?'repositories':what==='prs'?'issues':what;
    const params={...scopeSelector,query:text,top_k:recent(1000),...page};
    if(installed)params.installation_id=id;
    global('search_'+what,'Search '+what.replaceAll('_',' ')+'.'+(installed?' Search linked installations. Supply installation_id to select one.':''),params,['query'],async(a,c)=>{
      guard(a.query.length<=500);
      const q=a.query.trim();
      if(installed){
        const ids=a.installation_id?[a.installation_id]:(await c.pages('/app/installations',{},null,c.app.jwt())).map(i=>i.id);
        const results=[];
        for(const n of ids){
          const auth=await c.app.token(c,n,null,{metadata:'read'});
          const repositories=await c.pages('/installation/repositories',{},'repositories',auth);
          for(const r of repositories){
            if(a.org&&r.owner.login.toLowerCase()!==a.org.toLowerCase())continue;
            if(a.repository_full_name&&r.full_name.toLowerCase()!==a.repository_full_name.toLowerCase())continue;
            if(a.repository_name&&r.name.toLowerCase()!==a.repository_name.toLowerCase())continue;
            const hay=(r.full_name+' '+(r.description||'')).toLowerCase();
            if(q.toLowerCase().split(/\s+/).every(word=>hay.includes(word)))results.push({...compactRepo(r),installation_id:n});
            if(results.length>=(a.top_k||20))return results;
          }
        }
        return results;
      }
      if(what==='commits'&&!q){
        guard(a.repository_full_name,'Supply keywords or one repository.');
        return (await c.get('/repos/'+parseRepo(a.repository_full_name)+'/commits',paging(a))).map(commitBrief);
      }
      const filter=what==='prs'?' is:pr':what==='issues'?' is:issue':'';
      const search=validateQuery(q+filter+scoped(a,c));
      const rows=a.top_k?await searchMany(c,type,search,a.top_k):(await c.get('/search/'+type,{q:search,...paging(a)})).items;
      return rows.map(type==='issues'?simpleIssue:type==='commits'?commitBrief:compactRepo);
    });
  }
}
