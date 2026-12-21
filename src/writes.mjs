import {register,id,string,sha,choice,list,obj,bool,ref,path,issue,pr,text,normalized,fixedDev,reaction,pickInput,nonempty} from './catalog.mjs';
import {enc,cleanPath,guard,select} from './api.mjs';
import {scratchGit,checkedPush,destination} from './snapshot.mjs';
import {makeTransport} from './network.mjs';
import {setSecret} from './app.mjs';

const labels=list(string(50)),assignees=list(string(100)),comment={comment_id:id},reviewers={reviewers:assignees,team_reviewers:assignees};
const body={body:string(65000)},message=string(10000),title=string(256);
const branch=choice('dev');
const outIssue=(c,n,auth)=>c.get(c.base+'/issues/'+n,{},{auth}).then(normalized);
const rawPr=(c,n)=>c.get(c.base+'/pulls/'+n);
const outPr=async(c,n)=>normalized(await rawPr(c,n));
const checkedPull=async(c,a)=>{
  const p=await rawPr(c,a.pr_number);
  guard(p.state==='open'&&p.base.ref==='dev'&&p.base.repo.full_name.toLowerCase()===c.repo.toLowerCase()&&p.head.sha===a.expected_head_sha,
    'Only open pull requests targeting dev at the reviewed head SHA can be merged here. Use the personal promotion process for main.');
  return p;
};
const reviewKey={...pr,review_id:id};
const devPayload=(a,keys)=>({...pickInput(a,...keys),branch:fixedDev(a.branch)});
const treeEntry=obj({path,mode:choice('100644','100755','040000','160000','120000'),type:choice('blob','tree','commit'),
  sha:{anyOf:[sha,{type:'null'}]},content:text},['path','mode','type']);
const checkFields={name:string(255),details_url:string(2000),external_id:string(255),
  status:choice('queued','in_progress','completed'),started_at:string(50),completed_at:string(50),
  conclusion:choice('success','failure','neutral','cancelled','skipped','timed_out','action_required'),
  output:obj({title,summary:string(65000),text},['title','summary'])};

export async function moveDev(c,a){
  fixedDev(a.branch);
  const old=a.expected_sha.toLowerCase(),target=a.sha.toLowerCase();
  const head=await c.get(c.base+'/git/ref/heads/dev');
  guard(head.object.sha===old,'dev changed. Refresh the branch head and inspect the changes.');
  if(old===target)return {ref:'refs/heads/dev',sha:old,unchanged:true};
  const wire=makeTransport(c.budget,undefined,Date.now,c.env.PACED_GITHUB_TOKEN);
  const {git,gitArgs,temp,close}=scratchGit();
  try{
    git(['init','--template=','-q','.']);
    const url=destination(c.repo);
    git(['remote','add','destination',url]);
    for(const opt of [[],['--push']])guard(git(['remote','get-url',...opt,'--all','destination']).trim()===url,'Unexpected Git URL.');
    await wire.fetch(gitArgs(['fetch','--no-tags','--no-recurse-submodules','destination',old,target]),temp,c.signal);
    guard(git(['rev-parse',target+'^{commit}']).trim()===target&&git(['merge-base',old,target]).trim()===old,'Only fast-forward moves are supported.');
    await wire.push(checkedPush(temp,gitArgs,'dev',old,target),temp,c.signal);
    return {ref:'refs/heads/dev',sha:target,previous:old};
  }finally{close();}
}

export function writeTools(defs){
  const add=register(defs,true);
  const issuePath=(a,c)=>c.base+'/issues/'+a.issue_number;
  const prPath=(a,c)=>c.base+'/pulls/'+a.pr_number;
  const props={title,body:text,labels,assignees,milestone:id};
  add('create_issue','Create a repository issue.',props,['title'],async(a,c)=>normalized(await c.send('POST',c.base+'/issues',pickInput(a,...Object.keys(props)))));
  add('update_issue','Edit an issue, including state, labels, assignees and milestone.',{...issue,...props,labels:{...labels,minItems:0},
    assignees:{...assignees,minItems:0},milestone:{anyOf:[id,{type:'null'}]},state:choice('open','closed'),state_reason:choice('completed','not_planned','reopened')},
    ['issue_number'],async(a,c)=>normalized(await c.send('PATCH',issuePath(a,c),nonempty(pickInput(a,...Object.keys(props),'state','state_reason')))));
  add('add_comment_to_issue','Comment on an issue or PR conversation.',{...issue,...body},['issue_number','body'],
    (a,c)=>c.send('POST',issuePath(a,c)+'/comments',bodyOf(a)));
  function bodyOf(a){return {body:a.body};}
  for(const [name,part] of [['update_issue_comment','issues'],['update_review_comment','pulls']])
    add(name,'Edit an existing '+part+' comment.',{...comment,...body},['comment_id','body'],
      (a,c)=>c.send('PATCH',c.base+'/'+part+'/comments/'+a.comment_id,bodyOf(a)));
  for(const [name,method] of [['add_issue_assignees','POST'],['remove_issue_assignees','DELETE']])
    add(name,'Change the assignees of an issue or PR.',{...issue,assignees},['issue_number','assignees'],
      async(a,c)=>normalized(await c.send(method,issuePath(a,c)+'/assignees',{assignees:a.assignees})));
  for(const kind of ['add_issue_labels','label_pr']){
    const isPr=kind==='label_pr';
    add(kind,'Add existing labels to this conversation.',{...(isPr?pr:issue),labels},[isPr?'pr_number':'issue_number','labels'],async(a,c)=>{
      const n=a.pr_number??a.issue_number;
      await c.send('POST',c.base+'/issues/'+n+'/labels',{labels:a.labels});
      return outIssue(c,n);
    });
  }
  add('remove_issue_label','Remove one label.',{...issue,label:string(50)},['issue_number','label'],async(a,c)=>{
    guard(!['.','..'].includes(a.label));
    await c.send('DELETE',issuePath(a,c)+'/labels/'+enc(a.label));
    return outIssue(c,a.issue_number);
  });
  add('ensure_issue_label','Create a missing label and apply it as your installed GitHub App.',{...issue,label:string(50),color:{...string(6),pattern:'^[0-9a-fA-F]{6}$'},description:string(100)},
    ['issue_number','label'],async(a,c)=>{
      guard(!['.','..'].includes(a.label));
      const auth=await c.app.forRepo(c,{issues:'write'});
      const found=await c.get(c.base+'/labels/'+enc(a.label),{},{auth,allow404:true});
      if(!found)await c.send('POST',c.base+'/labels',{name:a.label,color:a.color||'ededed',description:a.description},auth);
      await c.send('POST',issuePath(a,c)+'/labels',{labels:[a.label]},auth);
      return outIssue(c,a.issue_number,auth);
    });
  for(const lock of [true,false])add((lock?'lock':'unlock')+'_issue_conversation','Change issue or PR conversation lock.',{...issue,...(lock?{lock_reason:choice('off-topic','too heated','resolved','spam')}:{})},
    ['issue_number'],(a,c)=>c.send(lock?'PUT':'DELETE',issuePath(a,c)+'/lock',lock?pickInput(a,'lock_reason'):undefined));
  for(const [where,field,part] of [['pr','pr_number','issues/'],['pr_review_comment','comment_id','pulls/comments/'],['issue_comment','comment_id','issues/comments/']]){
    for(const adding of [true,false]){
      const key=adding?'content':'reaction_id';
      add((adding?'add_reaction_to_':'remove_reaction_from_')+where,'Change a reaction on a '+where.replaceAll('_',' ')+'.',
        {[field]:id,[key]:adding?reaction:id},[field,key],(a,c)=>c.send(adding?'POST':'DELETE',c.base+'/'+part+a[field]+'/reactions'+(adding?'':'/'+a.reaction_id),
        adding?{content:a.content}:undefined));
    }
  }
  const prText={title,body:text,base:branch,maintainer_can_modify:bool};
  add('create_pull_request','Open a pull request into dev. Specify the source branch as head.',{...prText,head:ref,draft:bool},['title','head'],
    async(a,c)=>normalized(await c.send('POST',c.base+'/pulls',{...pickInput(a,'title','body','head','draft','maintainer_can_modify'),base:fixedDev(a.base)})));
  add('update_pull_request','Edit PR text, open/closed state or change base to dev.',{...pr,...prText,state:choice('open','closed')},['pr_number'],
    async(a,c)=>normalized(await c.send('PATCH',prPath(a,c),nonempty(pickInput(a,...Object.keys(prText),'state')))));
  const inline=obj({path,body:string(65000),line:id,side:choice('LEFT','RIGHT'),start_line:id,start_side:choice('LEFT','RIGHT')},['path','body','line']);
  add('add_review_to_pr','Submit a review, optionally with inline comments. A review message is required for comments or changes.',{...pr,event:choice('APPROVE','COMMENT','REQUEST_CHANGES'),
    review:string(65000),commit_id:sha,comments:list(inline,50)},['pr_number','event'],async(a,c)=>{
    guard(a.event==='APPROVE'||a.review?.trim(),'Supply the review text.');
    return c.send('POST',prPath(a,c)+'/reviews',{...pickInput(a,'event','commit_id','comments'),body:a.review});
  });
  add('dismiss_pull_request_review','Dismiss a submitted review with an explanation.',{...reviewKey,message},['pr_number','review_id','message'],
    async(a,c)=>select(await c.send('PUT',prPath(a,c)+'/reviews/'+a.review_id+'/dismissals',{message:a.message}),'id node_id user state body submitted_at html_url'));
  add('reply_to_review_comment','Reply to the top-level comment of an inline thread.',{...pr,...comment,...body},['pr_number','comment_id','body'],
    (a,c)=>c.send('POST',prPath(a,c)+'/comments/'+a.comment_id+'/replies',bodyOf(a)));
  for(const request of [true,false])add((request?'request':'remove')+'_pull_request_reviewers','Change reviewer requests for users or teams.',{...pr,...reviewers},['pr_number'],async(a,c)=>{
    await c.send(request?'POST':'DELETE',prPath(a,c)+'/requested_reviewers',nonempty(pickInput(a,'reviewers','team_reviewers')));
    return outPr(c,a.pr_number);
  });
  for(const [name,op] of [['convert_pull_request_to_draft','convertPullRequestToDraft'],['mark_pull_request_ready_for_review','markPullRequestReadyForReview']]){
    add(name,'Transition a pull request between draft and ready for review.',pr,['pr_number'],async(a,c)=>{
      const p=await rawPr(c,a.pr_number);
      await c.graph('mutation($id:ID!){'+op+'(input:{pullRequestId:$id}){pullRequest{id isDraft}}}',{id:p.node_id});
      return outPr(c,a.pr_number);
    });
  }
  for(const prefix of ['resolve','unresolve']){
    const op=prefix+'ReviewThread';
    add(prefix+'_review_thread','Change the resolution of a review thread by GraphQL node ID.',{...pr,thread_id:string(256)},['pr_number','thread_id'],async(a,c)=>{
      const data=await c.graph('query($id:ID!){node(id:$id){... on PullRequestReviewThread{pullRequest{number repository{nameWithOwner}}}}}',{id:a.thread_id});
      const target=data.node?.pullRequest;
      guard(target?.number===a.pr_number&&target.repository.nameWithOwner.toLowerCase()===c.repo.toLowerCase(),'Review thread belongs to another pull request.');
      return (await c.graph('mutation($id:ID!){'+op+'(input:{threadId:$id}){thread{id isResolved}}}',{id:a.thread_id}))[op].thread;
    });
  }
  const merger={...pr,expected_head_sha:sha,merge_method:choice('merge','squash','rebase')};
  add('merge_pull_request','Merge a reviewed PR into dev at the exact head SHA. Main requires the separate promotion flow.',{...merger,commit_title:title,commit_message:message},
    ['pr_number','expected_head_sha'],async(a,c)=>{
      await checkedPull(c,a);
      return c.send('PUT',prPath(a,c)+'/merge',{...pickInput(a,'commit_title','commit_message','merge_method'),sha:a.expected_head_sha});
    });
  add('enable_auto_merge','Let GitHub merge this PR into dev after requirements pass. Omit merge_method for queues. This can run later outside the MCP.',
    merger,['pr_number','expected_head_sha'],async(a,c)=>{
      const p=await checkedPull(c,a);
      const data=await c.graph('mutation($input:EnablePullRequestAutoMergeInput!){enablePullRequestAutoMerge(input:$input){pullRequest{id number autoMergeRequest{enabledAt}}}}',
        {input:{pullRequestId:p.node_id,expectedHeadOid:p.head.sha,mergeMethod:a.merge_method?.toUpperCase()}});
      return data.enablePullRequestAutoMerge.pullRequest;
    });
  for(const [name,field,endpoint,suffix] of [['rerun_failed_workflow_run_jobs','run_id','runs','rerun-failed-jobs'],['rerun_workflow_job','job_id','jobs','rerun']]){
    add(name,'Re-run the selected development job or failed jobs on dev. Workflows may publish prereleases.',{[field]:id},[field],async(a,c)=>{
      const route=c.base+'/actions/'+endpoint+'/'+a[field];
      const record=await c.get(route);
      guard(record.head_branch==='dev','Only dev workflows can be rerun through this server.');
      return c.send('POST',route+'/'+suffix);
    });
  }
  add('create_blob','Create an unreferenced Git blob.',{content:{...text,maxLength:750000},encoding:choice('utf-8','base64')},['content'],
    (a,c)=>c.send('POST',c.base+'/git/blobs',pickInput(a,'content','encoding')));
  add('create_tree','Create a Git tree. Provide exactly one of sha or content for each entry.',{base_tree:sha,tree:list(treeEntry,2000)},['tree'],(a,c)=>{
    for(const entry of a.tree){cleanPath(entry.path);guard(Object.hasOwn(entry,'sha')!==Object.hasOwn(entry,'content'));}
    return c.send('POST',c.base+'/git/trees',pickInput(a,'base_tree','tree'));
  });
  add('create_commit','Create a Git commit object without moving any branch.',{tree_sha:sha,parents:list(sha,16),message},['tree_sha','parents','message'],
    (a,c)=>c.send('POST',c.base+'/git/commits',{tree:a.tree_sha,parents:a.parents,message:a.message}));
  add('create_branch','Create the dev branch from one SHA or base ref.',{branch,sha,base_ref:ref},[],async(a,c)=>{
    guard(!!a.sha!==!!a.base_ref,'Select one SHA or base ref.');
    if(a.base_ref)cleanPath(a.base_ref);
    const hash=a.sha||(await c.get(c.base+'/commits/'+enc(a.base_ref),{per_page:1})).sha;
    return c.send('POST',c.base+'/git/refs',{ref:'refs/heads/'+fixedDev(a.branch),sha:hash});
  });
  add('update_ref','Fast-forward dev to a Git commit after checking expected_sha during the push. No force.',{branch,sha,expected_sha:sha},['sha','expected_sha'],(a,c)=>moveDev(c,a));
  for(const which of ['create','update','delete']){
    const uploading=which!=='delete',existing=which!=='create';
    const keys=['path','message',...(uploading?['content']:[]),...(existing?['sha']:[])];
    add(which+'_file',which+' one UTF-8 file on dev.'+(existing?' sha must be the current file blob SHA.':''),{path,message,branch,
      ...(uploading?{content:{...text,maxLength:700000}}:{}),...(existing?{sha}:{})},keys,async(a,c)=>{
      const payload=devPayload(a,['message','sha']);
      if(which==='create'){
        const dev=await c.get(c.base+'/git/ref/heads/dev',{},{allow404:true});
        if(!dev){
          const info=await c.get(c.base);
          guard(info.default_branch==='dev','Create dev from an existing commit first. An empty repository must have dev as its default before its first upload.');
        }
      }
      if(uploading)payload.content=Buffer.from(a.content).toString('base64');
      const x=await c.send(uploading?'PUT':'DELETE',c.base+'/contents/'+cleanPath(a.path),payload);
      return {commit_sha:x.commit.sha,...(which==='update'?{content_sha:x.content.sha}:{})};
    });
  }
  for(const creating of [true,false])add(creating?'create_check_run':'update_check_run','Publish a check using your own GitHub App. Never represent untested work as passing.',
    {...checkFields,...(creating?{head_sha:sha}:{check_run_id:id})},creating?['name','head_sha']:['check_run_id'],async(a,c)=>{
      if(a.status==='completed'||a.completed_at)guard(a.conclusion,'A completed check requires a conclusion.');
      const auth=await c.app.forRepo(c,{checks:'write'});
      return c.send(creating?'POST':'PATCH',c.base+'/check-runs'+(creating?'':'/'+a.check_run_id),
        nonempty(pickInput(a,...Object.keys(checkFields),'head_sha')),auth);
    });
  add('upsert_actions_secret','Store a repository Actions secret through GitHub CLI and a separate local secret prompt. Supply only its name. Never supply a value in MCP or chat.',
    {secret_name:string(255)},['secret_name'],setSecret);
}
