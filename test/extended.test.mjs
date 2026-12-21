// Network-free integration tests. Only local fixtures and mock credentials.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,readFileSync,writeFileSync,statSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,delimiter} from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import {createForms} from '../src/forms.mjs';
import {extended,fullSpecs} from '../src/extended.mjs';
import inventory from '../src/actions.json' with {type:'json'};
import {apiClient} from '../src/api.mjs';
import {configure} from '../src/account.mjs';
import {generateKeyPairSync} from 'node:crypto';

const owner='demo',slug='demo/patches',repo={repository_full_name:slug},hash='d'.repeat(40);
const env={PACED_GITHUB_TOKEN:'github_pat_'+'fixture_'.repeat(4)};
const app={id:7,jwt:()=>'mock-jwt',token:async()=>'mock-install',installation:async c=>c.get(c.base+'/installation',{},{auth:'mock-jwt'}),forRepo:async()=>'mock-install'};
const item={id:9,node_id:'node',number:1,full_name:slug,node:'a',login:'demo',account:{login:'demo'},owner:{login:'demo'},app:{id:7},
  private:true,name:'Test',filename:'test.txt',patch:'@@',ref:'dev',permissions:{push:true},head_branch:'dev',state:'open',
  head:{sha:hash,ref:'feature'},base:{repo:{full_name:slug},ref:'dev',sha:hash},sha:hash,commit:{message:'Hi',sha:hash,tree:{sha:hash}},
  tree:{sha:hash},steps:[{name:'example'}],object:{sha:hash},type:'file',encoding:'base64',content:'SGk=',labels:[]};
const row={...item,content:{sha:hash},merged:true};
const ok=x=>new Response(JSON.stringify(x),{status:200,headers:{'content-type':'application/json'}});
const allow=async()=>true;
function directory(t, beforeRemove = () => {}){
  const dir=mkdtempSync(join(tmpdir(),'mcp-v4-'));
  t.after(() => {
    beforeRemove();
    rmSync(dir, {recursive:true, force:true, maxRetries:3});
  });
  return dir;
}
function simulator(t,handler,settings={}){
  const calls=[];let reserved=0,done=0;
  const gate={reserve(){reserved++;return {id:String(reserved)};},finish(){done++;return 0;},close(){}};
  const cfg={owner,env,app,gate,downloads:directory(t),...settings,
    fetcher:async(u,opts)=>{
      const call={url:u,route:u.pathname,method:opts.method,body:opts.body&&JSON.parse(opts.body),auth:opts.headers.Authorization};
      calls.push(call);
      assert.equal(opts.redirect,'manual');
      return handler(call,opts);
    }};
  const x=extended(cfg);t.after(()=>{x.close();assert.equal(reserved,done);});
  return {...x,calls};
}
function fixture(name){
  return ({route,method,body,url})=>{
    if(route==='/graphql'){
      return ok({data:{repository:{pr0:{number:1,commits:{nodes:[]}},pullRequest:{reviewThreads:{nodes:[]}}},
        r0:{databaseId:9,nameWithOwner:slug,visibility:'PRIVATE',isPrivate:true},node:{pullRequest:{number:1,repository:{nameWithOwner:slug}}},
        resolveReviewThread:{thread:{isResolved:true}},unresolveReviewThread:{thread:{isResolved:false}},enablePullRequestAutoMerge:{pullRequest:{number:1}}}});
    }
    if(['/app/installations','/user/repos','/user/memberships/orgs','/user/orgs','/issues'].includes(route))return ok([item]);
    if(route==='/installation/repositories')return ok({total_count:1,repositories:[item]});
    if(url.hostname==='github.com')return new Response('media',{headers:{'content-type':'image/png'}});
    if(route.includes('/zipball/')||route.endsWith('/zip'))return new Response('ZIP bytes',{headers:{'content-type':'application/zip'}});
    if(route.startsWith('/search/'))return ok({items:[{...item,repository:item}],total_count:1});
    if(method!=='GET')return ok(row);
    if(route.endsWith('/check-runs'))return ok({check_runs:[item]});
    if(/\/(comments|reactions|reviews|branches|commits|files)$/.test(route)||name==='list_directory')return ok([item]);
    if(name==='list_git_tree_recursive'||name==='list_git_tree')return ok({tree:[item],sha:hash,truncated:false});
    return ok(item);
  };
}
function example(spec){
  const {properties,required}=spec.inputSchema;
  const a={};
  for(const k of required){
    const v=properties[k];
    if(v.type==='integer')a[k]=1;
    else if(v.enum)a[k]=v.enum[0];
    else if(v.type==='array')a[k]=['demo'];
    else if(v.pattern?.includes('{40}'))a[k]=hash;
    else a[k]='test';
  }
  if(properties.repository_full_name&&spec.name!=='search_repositories')Object.assign(a,repo);
  if(properties.path&&required.includes('path'))a.path='test.txt';
  if(properties.app_id)a.app_id=7;
  if(properties.pr_number)a.pr_number=1;
  if(properties.username)a.username='demo';
  const inputs={
    create_branch:{sha:hash},create_tree:{tree:[{path:'test.txt',mode:'100644',type:'blob',sha:hash}]},create_commit:{parents:[hash]},
    remove_pull_request_reviewers:{reviewers:['demo']},request_pull_request_reviewers:{reviewers:['demo']},
    update_check_run:{name:'result'},update_issue:{title:'Edited'},update_pull_request:{title:'Edited'},upsert_actions_secret:{secret_name:'TEST'},
    get_repos:{repositories:[repo]},get_pr_statuses:{pr_numbers:[1]},fetch:{url:'https://api.github.com/repos/demo/patches/labels'},
    download_user_content:{url:'https://github.com/user-attachments/assets/test',source_url:'https://github.com/demo/patches/issues/1'}
  };
  return Object.assign(a,inputs[spec.name]);
}
test('inventory contains each requested read and write exactly once',()=>{
  assert.equal(fullSpecs.length,110);
  for(const [k,flag] of [['reads',true],['writes',false]])assert.deepEqual(fullSpecs.filter(s=>s.annotations.readOnlyHint===flag).map(s=>s.name).sort(),[...inventory[k]].sort());
});
for(const spec of fullSpecs){
  const name=spec.name;
  test('mock route and permission boundary — '+name,async t=>{
    if(name==='upsert_actions_secret'&&process.platform==='win32')return t.skip('POSIX-only CLI stub');
    const args=example(spec),isWrite=!spec.annotations.readOnlyHint;
    let confirms=0;
    const extra={};
    if(name==='upsert_actions_secret'){
      const dir=directory(t);
      const before=process.env.PATH;
      writeFileSync(join(dir,'gh'),'#!/bin/sh\n[ "$1 $2 $3 $4 $5" = "secret set TEST --repo github.com/demo/patches" ] || exit 4\n[ "$(cat)" = "fake-for-unit-tests" ] || exit 5\n',{mode:0o700});
      process.env.PATH=dir+delimiter+before;
      t.after(()=>{process.env.PATH=before;});
      extra.env={...env,PACED_SECRET_INPUT:'fake-for-unit-tests',PACED_SECRET_TARGET:slug+':TEST'};
    }
    const x=simulator(t,fixture(name),extra);
    if(isWrite){
      await assert.rejects(x.call(name,args,undefined,async()=>false),/cancelled/);
      assert.equal(x.calls.length,0);
    }
    const reply=await x.call(name,args,undefined,async(summary,id,signal,kind)=>{
      assert.equal(kind,'action');assert.ok(summary.includes(slug));assert.ok(summary.includes(name));assert.ok(!summary.includes('fake-for-unit-tests'));confirms++;return true;
    });
    assert.equal(confirms,Number(isWrite));
    assert.notEqual(reply,null);
    assert.ok(!JSON.stringify(reply).includes('fake-for-unit-tests'));
    if(name==='upsert_actions_secret'){assert.equal(reply.updated,true);return;}
    assert.ok(x.calls.length>0);
    for(const call of x.calls){
      if(call.url.hostname==='api.github.com')assert.ok(call.auth.startsWith('Bearer '));
      else assert.equal(call.auth,undefined);
      if(!isWrite)assert.ok(call.method==='GET'||call.route==='/graphql');
    }
    if(name==='create_file'||name==='update_file'||name==='delete_file')assert.equal(x.calls.at(-1).body.branch,'dev');
    if(name==='merge_pull_request')assert.equal(x.calls.at(-1).body.sha,hash);
    if(name==='create_branch')assert.equal(x.calls.at(-1).body.ref,'refs/heads/dev');
    if(name==='create_check_run'||name==='update_check_run')assert.equal(x.calls[0].auth,'Bearer mock-install');
    if(name==='get_profile')assert.equal(reply.nickname,'demo');
    if(name==='fetch_file')assert.equal(reply.content,'Hi');
    if(name.startsWith('download_'))assert.ok(statSync(reply.path).size>0);
  });
}
test('no write to another owner, raw secret, force option, main or alternative ref',async t=>{
  const x=simulator(t,()=>assert.fail('unexpected traffic'));
  for(const [name,a] of [['create_issue',{title:'x',repository_full_name:'other/repo'}],['upsert_actions_secret',{secret_name:'ABC',value:'never'}],
    ['create_file',{path:'ok.txt',message:'test',content:'value',branch:'main'}],['create_file',{path:'.env',message:'ok',content:'test'}],
    ['update_ref',{sha:hash,expected_sha:hash,force:true}],['create_branch',{branch:'MAIN',sha:hash}],['create_branch',{branch:'refs/heads/main',sha:hash}],
    ['create_pull_request',{title:'X',head:'dev',base:'main'}],['update_pull_request',{pr_number:1,base:'main'}]]){
    await assert.rejects(x.call(name,{...repo,...a},undefined,allow));
  }
  assert.equal(x.calls.length,0);
});
test('merge attempts to main and mismatched head revisions send a read only',async t=>{
  for(const name of ['merge_pull_request','enable_auto_merge']){
    for(const p of [{...item,base:{...item.base,ref:'main'}},{...item,head:{sha:'0'.repeat(40)}}]){
      const x=simulator(t,()=>ok(p));
      await assert.rejects(x.call(name,{...repo,pr_number:1,expected_head_sha:hash},undefined,allow),/dev/);
      assert.deepEqual(x.calls.map(r=>r.method),['GET']);
    }
  }
});
test('ref update refuses stale expected head before invoking Git',async t=>{
  const x=simulator(t,()=>ok({object:{sha:'1'.repeat(40)}}));
  await assert.rejects(x.call('update_ref',{...repo,sha:hash,expected_sha:hash},undefined,allow),/dev changed/);
  assert.equal(x.calls.length,1);
});
test('cross-repository thread ID and main reruns are rejected',async t=>{
  const x=simulator(t,()=>ok({data:{node:{pullRequest:{number:1,repository:{nameWithOwner:'else/where'}}}},head_branch:'main'}));
  await assert.rejects(x.call('resolve_review_thread',{...repo,pr_number:1,thread_id:'f'},undefined,allow));
  await assert.rejects(x.call('rerun_workflow_job',{...repo,job_id:1},undefined,allow));
  assert.equal(x.calls.length,2);
});
test('URL fetch rejects unexpected hosts, private families and responses outside supported routes',async t=>{
  const x=simulator(t,()=>assert.fail('unexpected traffic'));
  for(const url of ['https://example.org','http://github.com/demo/patches','https://api.github.com/user',
    'https://api.github.com/repos/demo/patches/actions/secrets','https://api.github.com/repos/demo/patches/keys']){
    await assert.rejects(x.call('fetch',{url}));
  }
  assert.equal(x.calls.length,0);
});
test('download redirect charges each hop and never sends a token to storage',async t=>{
  const x=simulator(t,({url})=>url.hostname==='api.github.com'?new Response(null,{status:302,headers:{location:'https://objects.githubusercontent.com/example'}}):new Response('test bytes'));
  const r=await x.call('download_workflow_artifact',{...repo,artifact_id:1});
  assert.equal(x.calls.length,2);assert.equal(x.calls[1].auth,undefined);
  assert.equal(readFileSync(r.path,'utf8'),'test bytes');
  const y=simulator(t,()=>new Response(null,{status:302,headers:{location:'https://example.org/invalid'}}));
  await assert.rejects(y.call('download_workflow_artifact',{...repo,artifact_id:1}),/host/);
  assert.equal(y.calls.length,1);
});
test('all-page calls follow GitHub pagination without trusting the next URL or silently dropping entries',async t=>{
  const x=simulator(t,({url})=>url.searchParams.get('page')==='1'?new Response('[{"id":11}]',{headers:{link:'<https://example.org/next>; rel="next"'}}):ok([{id:12}]));
  assert.deepEqual(await x.call('fetch_issue_comments',{...repo,issue_number:1}),[{id:11},{id:12}]);
  assert.equal(x.calls[1].url.hostname,'api.github.com');
});
test('modern MCP input is tied to specific arguments, expires after use and cannot directly assert consent',async t=>{
  const meta={_meta:{'io.modelcontextprotocol/protocolVersion':'2026-07-28'}};
  const x=simulator(t,()=>ok(item)),forms=createForms(()=>assert.fail('wrong protocol'));
  const request=params=>forms.askFor({...meta,...params},null,{elicitation:{form:{}}});
  const args={...repo,title:'review me'};
  const invoke=(a,params)=>x.call('create_issue',a,undefined,request(params));
  const first=await invoke(args);
  const reply=data=>({requestState:data.inputRequired.requestState,inputResponses:{upload:{action:'accept',content:{approve:true}}}});
  await assert.rejects(invoke({...args,title:'different'},reply(first)));
  assert.equal(x.calls.length,0);
  const second=await invoke(args);
  assert.equal(second.inputRequired.inputRequests.upload.params.requestedSchema.properties.approve.default,false);
  await invoke(args,reply(second));
  await assert.rejects(invoke(args,reply(second)));
  assert.equal(x.calls.length,1);
});
test('the app-only endpoint uses an installation credential scoped to a single repository',async t=>{
  const key=generateKeyPairSync('rsa',{modulusLength:2048}).privateKey;
  const keyFile=join(directory(t),'mock.pem');writeFileSync(keyFile,key.export({type:'pkcs8',format:'pem'}));
  const config=configure(['--full','--app','7',keyFile,'--owner-token','demo'],env);
  const client=simulator(t,({route})=>route.endsWith('/installation')?ok({app_id:7,id:77}):
    route.endsWith('/access_tokens')?ok({token:'fixture-install'}):ok({id:10}),{env:config.env,app:null});
  await client.call('create_check_run',{...repo,name:'mock',head_sha:hash},undefined,allow);
  assert.equal(client.calls.length,3);
  assert.equal(client.calls[0].auth.split('.').length,3);
  assert.deepEqual(client.calls[1].body,{repositories:['patches'],permissions:{checks:'write'}});
  assert.equal(client.calls[2].auth,'Bearer fixture-install');
  const noApp=simulator(t,()=>assert.fail('expected setup message'),{app:null});
  await assert.rejects(noApp.call('create_check_run',{...repo,name:'mock',head_sha:hash},undefined,allow),/GitHub App/);
  assert.equal(noApp.calls.length,0);
});
test('full mode survives stdio discovery and lists 130 unique tools with a Morphe project',t=>{
  const home=directory(t);
  const msg=[{method:'initialize',params:{protocolVersion:'2025-11-25'}},{method:'tools/list'}];
  const proc=spawnSync(process.execPath,[fileURLToPath(new URL('../server.mjs',import.meta.url)),'--full','--owner-token',owner,'--project',home,'--repo',slug],{
    env:{...env,HOME:home,USERPROFILE:home,SystemRoot:process.env.SystemRoot},encoding:'utf8',
    input:msg.map((x,id)=>JSON.stringify({...x,id,jsonrpc:'2.0'})).join('\n')+'\n'});
  assert.equal(proc.status,0,proc.stderr);
  const tools=JSON.parse(proc.stdout.trim().split('\n')[1]).result.tools;
  assert.equal(new Set(tools.map(s=>s.name)).size,130);
  assert.equal(tools.length,130);
  assert.ok([...inventory.reads,...inventory.writes].every(n=>tools.some(s=>s.name===n)));
  assert.ok(!proc.stdout.includes(env.PACED_GITHUB_TOKEN));
});
test('resolve_ref uses the verified same-repository branch path for a rename',async t=>{
  const x=simulator(t,({route})=>route.endsWith('old')?new Response(null,{status:301,headers:{location:'https://api.github.com/repositories/100/branches/new'}}):ok({...item,name:'new'}));
  const r=await x.call('resolve_ref',{...repo,ref:'old'});
  assert.equal(r.renamed_from,'old');assert.equal(r.ref,'new');
  assert.equal(x.calls[1].route,'/repos/'+slug+'/branches/new');
});
test('first file on an empty repo defaulting to main is rejected',async t=>{
  const x=simulator(t,({route})=>route.includes('/git/ref/')?new Response(null,{status:404}):ok({default_branch:'main'}));
  await assert.rejects(x.call('create_file',{...repo,path:'test',content:'test',message:'test'},undefined,allow),/default/);
  assert.ok(x.calls.every(x=>x.method==='GET'));
});
test('rate limit feedback and database are shared between actions and native clients',async t=>{
  let x, y, count = 0;
  const home = directory(t, () => {
    x?.close();
    y?.close();
  });
  const settings={owner,env,folder:home,fetcher:async()=>{count++;return new Response(null,{status:429,headers:{'retry-after':'240'}});}};
  x = extended(settings);
  y = apiClient(settings);
  await assert.rejects(x.call('get_repo',repo),/429/);
  assert.ok(y.budget.inspect(Date.now()).cooldownSeconds>=239);
  await assert.rejects(x.call('create_issue',{...repo,title:'abc'},undefined,allow),/cooldown/);
  assert.equal(count,1);
});
test('provider installation or repository ID mismatch does not expose other check data',async t=>{
  const x=simulator(t,()=>ok(item));
  await assert.rejects(x.call('get_check_run',{...repo,check_run_id:2,app_id:123}),/match/);
  await assert.rejects(x.call('get_repo',{repository_id:8}));
});
test('update_ref performs a leased fast-forward on a real local dev branch, leaving main unchanged',{skip:process.platform==='win32'},async t=>{
  const root=directory(t);
  const oldPath=process.env.PATH,previous=process.env.GIT_ALLOW_PROTOCOL;
  const git=spawnSync('/bin/sh',['-c','command -v git'],{encoding:'utf8'}).stdout.trim();
  const run=(...args)=>{
    const r=spawnSync(git,args,{cwd:root,env:{...process.env,GIT_ALLOW_PROTOCOL:'file',GIT_AUTHOR_NAME:'Test',GIT_AUTHOR_EMAIL:'test@example.org',GIT_COMMITTER_NAME:'Test',GIT_COMMITTER_EMAIL:'test@example.org'},encoding:'utf8'});
    assert.equal(r.status,0,r.stderr);return r.stdout.trim();
  };
  run('init','--template=','-q','-b','main');
  run('commit','-qm','first','--allow-empty');const before=run('rev-parse','HEAD');
  run('branch','dev');run('checkout','--detach','-q');
  run('commit','-qm','second','--allow-empty');const next=run('rev-parse','HEAD');
  const shellquote=x=>"'"+x.replaceAll("'","'\\''")+"'";
  writeFileSync(join(root,'git'),'#!/bin/sh\ncase " $* " in *" fetch "*|*" push "*) '+shellquote(git)+' remote set-url destination '+shellquote(root)+' || exit 1;; esac\nexec '+shellquote(git)+' "$@"\n',{mode:0o700});
  process.env.PATH=root+delimiter+oldPath;process.env.GIT_ALLOW_PROTOCOL='file';
  t.after(()=>{process.env.PATH=oldPath;if(previous===undefined)delete process.env.GIT_ALLOW_PROTOCOL;else process.env.GIT_ALLOW_PROTOCOL=previous;});
  const x=simulator(t,()=>ok({object:{sha:before}}));
  const updated=await x.call('update_ref',{...repo,expected_sha:before,sha:next},undefined,allow);
  assert.equal(updated.sha,next);assert.equal(run('rev-parse','dev'),next);assert.equal(run('rev-parse','main'),before);
});
