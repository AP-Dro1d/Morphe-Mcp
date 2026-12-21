import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {writeFileSync,readFileSync,rmSync,mkdirSync,mkdtempSync,truncateSync} from 'node:fs';
import {join,dirname} from 'node:path';
import {tmpdir} from 'node:os';
import {createProject} from '../src/project.mjs';
import {activeReviews} from '../src/approval.mjs';
import {createForms} from '../src/forms.mjs';
import {Budget, limits} from '../src/budget.mjs';
import {makeTransport,parseHTTP} from '../src/network.mjs';
import {openSnapshot,destination} from '../src/snapshot.mjs';
import {groupChanges,releasePreview} from '../src/release.mjs';

const slug='demo/patches';
Object.assign(process.env,{GIT_AUTHOR_NAME:'Local Test',GIT_AUTHOR_EMAIL:'test@example.org',GIT_COMMITTER_NAME:'Local Test',GIT_COMMITTER_EMAIL:'test@example.org',GIT_ALLOW_PROTOCOL:'file'});
function git(dir,...args){return execFileSync('git',args,{cwd:dir,encoding:'utf8',stdio:'pipe'}).trim();}
function put(root,path,content='sample'){
  const p=join(root,path);mkdirSync(dirname(p),{recursive:true});writeFileSync(p,content);return p;
}
function fixture(t){
  const dir=mkdtempSync(join(tmpdir(),'MCP project tests '));
  // Windows holds a lock on SQLite files until their connections close.
  const cleanup = new DisposableStack();
  t.after(() => cleanup.dispose());
  cleanup.defer(() => rmSync(dir, {recursive:true, force:true, maxRetries:3}));
  const src=join(dir,'source'),remote=join(dir,'remote');
  for(const d of [src,remote]){
    put(d,'settings.gradle.kts');put(d,'patches/src/main/One.kt','class One');
    git(d,'init','--template=','-q','-b','dev');
  }
  return {src,remote,dir,cleanup};
}
function setup(t,mode='PRIVATE',count=400){
  const {src,remote,dir,cleanup}=fixture(t);
  put(remote,'README.md','kept');
  put(remote,'patches/src/main/One.kt','old');
  put(remote,'patches/src/Example.kt','outdated');
  put(remote,'patches-bundle.json','generated');
  git(remote,'add','.');git(remote,'commit','-qm','initial');git(remote,'branch','main');git(remote,'checkout','-q','--detach');
  const base=git(remote,'rev-parse','HEAD');
  for(let i=1;i<count;i++)put(src,'patches/src/main/Feature '+i+' Ω.kt','class Feature'+i);
  put(src,'extensions/src/main/Feature.java','class Feature {}');
  put(src,'extensions/src/main/res/raw/data.bin','asset');
  put(src,'patches/libs/sdk.aar','library');
  put(src,'gradlew','#!/bin/sh\r\n');
  put(src,'gradle.properties','version = 1.5.0');
  put(src,'gradle/wrapper/gradle-wrapper.jar','jar');
  put(src,'.gitignore','*.jar\n/gradle.properties\n*.apk\n');
  put(src,'package.json',JSON.stringify({devDependencies:{'semantic-release':'^25.0.9'}}));
  put(src,'.github/workflows/release.yml','fetch-depth: 0\nuses: cycjimmy/semantic-release-action@v8\nMORPHE_SIGNING_KEY');
  put(src,'.releaserc',JSON.stringify({branches:['main',{name:'dev',prerelease:true}],plugins:['@semantic-release/commit-analyzer',
    '@semantic-release/release-notes-generator','@MorpheApp/changelog','gradle-semantic-release-plugin',['@semantic-release/github',{assets:['patches-*.mpp']}],
    ['@semantic-release/exec',{prepareCmd:'./gradlew generatePatchesList'}]]}));
  for(const p of ['patches/build.gradle.kts','build.gradle.kts','gradlew.bat','gradle/wrapper/gradle-wrapper.properties','LICENSE','NOTICE','package-lock.json','morphe-signing.pub'])put(src,p);
  git(src,'add','-f','gradle/wrapper/gradle-wrapper.jar','gradle.properties','patches/src/main/One.kt');
  git(src,'commit','-qm','local history');
  put(src,'morphe-signing.key','fixture');put(src,'ignored.apk');put(src,'patches-bundle.json','local');
  const state=git(src,'status','--porcelain'),calls=[];
  const budget=new Budget(limits({}),dir);
  cleanup.defer(() => budget.close());
  let time=1800000000000;
  const fake=async (cmd,args,opts)=>{
    time+=11000;
    if(cmd==='gh'){
      calls.push('metadata');
      assert.equal(args.at(-1),'repos/'+slug);
      const isPrivate=mode==='PRIVATE'||(mode==='CHANGED'&&calls.length===1);
      const meta={id:101,full_name:slug,visibility:isPrivate?'private':'public',private:isPrivate,archived:false,permissions:{push:true}};
      return {stdout:'HTTP/2.0 200 OK\r\nX-Ratelimit-Remaining: 30\r\n\r\n'+JSON.stringify(meta)};
    }
    assert.equal(cmd,'git');
    const op=args.includes('fetch')?'fetch':'push';
    assert.ok(args.includes(op));calls.push(op);
    assert.equal(args.filter(x=>x==='destination').length,1);
    git(opts.cwd,...args.map(a=>a==='destination'?remote:a));return {stdout:''};
  };
  const wire=makeTransport(budget,fake,()=>time);
  const project=createProject({env:{PACED_PROJECT:src,PACED_TARGET:slug},transport:wire,reviewDir:dir});
  cleanup.defer(() => project.close());
  const call=(name,args,ask)=>project.call('morphe_'+name,args,new AbortController().signal,ask);
  return {call,src,dir,remote,base,state,calls,budget,used:()=>budget.inspect(time).usedLastHour};
}
const review={changes:'Update project files',testing:'Offline fixture tests only',risks:'Review one removed example file'};
const groups=[
  {message:'feat(ui): add new settings',paths:['patches/src/main/']},
  {message:'fix(theme): correct icon size',paths:['extensions/']},
  {message:'chore: configure patch build',paths:['*']}
];
for(const mode of ['PRIVATE','PUBLIC','CHANGED'])test('400-file MCP plan and one branch push, destination '+mode,async t=>{
  const {call,src,dir,remote,base,state,calls,used}=setup(t,mode);
  const scan=await call('scan');
  assert.deepEqual(scan.blocked,[]);assert.deepEqual(scan.release.problems,[]);assert.ok(scan.release.signingHook);
  assert.equal(calls.length,0);
  const diff=await call('compare');assert.equal(diff.deletions,1);assert.deepEqual(diff.missing,[]);
  await call('compare');assert.deepEqual(calls,['metadata','fetch']);
  assert.equal((await call('files',{view:'changes',page:2})).items.length,100);
  assert.equal((await call('files',{view:'skipped'})).items.some(x=>x.path==='morphe-signing.key'),true);
  const info=await call('plan',{review,groups,stableVersion:'1.5.0'});
  assert.equal(info.commits.length,3);assert.equal(info.commits[0].files,400);
  assert.equal(info.preview.estimatedStable,'1.6.0');assert.equal(info.preview.notes.length,2);
  const request={planId:info.planId};
  await assert.rejects(call('push',{...request,approve:true}),/Invalid/);
  await assert.rejects(call('push',request),/Local approval/);
  const [approval]=activeReviews(dir);
  assert.throws(()=>approval.approve('WRONG'));
  approval.approve('APPROVE '+info.visibility+' '+slug);
  put(src,'patches/src/main/One.kt','changed after preview');
  if(mode==='CHANGED'){
    await assert.rejects(call('push',request),/visibility changed/);
    assert.deepEqual(calls,['metadata','fetch','metadata']);return;
  }
  const result=await call('push',request);
  assert.deepEqual(calls,['metadata','fetch','metadata','push']);assert.equal(used(),4);
  assert.equal(result.prereleasePossible,true);assert.equal(result.branch,'dev');
  assert.equal(git(remote,'rev-parse',result.branch),result.commit);
  assert.equal(git(remote,'rev-list','--count',base+'..'+result.branch),'3');
  assert.deepEqual(git(remote,'log','--reverse','--format=%s',base+'..'+result.branch).split('\n'),groups.map(x=>x.message));
  for(const ref of ['main',result.branch+'~3'])assert.equal(git(remote,'rev-parse',ref),base);
  const read=path=>git(remote,'show',result.branch+':'+path);
  assert.equal(read('patches/src/main/One.kt'),'class One');assert.equal(read('README.md'),'kept');
  assert.equal(read('patches-bundle.json'),'generated');assert.equal(read('gradle.properties'),'version = 1.5.0');
  assert.equal(read('gradle/wrapper/gradle-wrapper.jar'),'jar');assert.equal(read('extensions/src/main/res/raw/data.bin'),'asset');
  assert.equal(read('patches/libs/sdk.aar'),'library');assert.ok(read('.github/workflows/release.yml').includes('semantic-release-action'));
  assert.match(git(remote,'ls-tree',result.branch,'gradlew'),/^100755/);
  for(const p of ['morphe-signing.key','ignored.apk','patches/src/Example.kt'])assert.equal(git(remote,'ls-tree',result.branch,p),'');
  put(src,'patches/src/main/One.kt','class One');
  assert.equal(state,git(src,'status','--porcelain'));
  await assert.rejects(call('push',request));assert.equal(activeReviews(dir).length,0);
});
test('declines, replanning and cancellation invalidate pending approvals',async t=>{
  const {call,calls,dir}=setup(t,'PRIVATE',2);
  await call('scan');await call('compare');
  const a=await call('plan',{review});
  assert.ok(a.autoGrouped);assert.ok(a.commits.length>=3);
  activeReviews(dir)[0].approve('APPROVE PRIVATE '+slug);
  const b=await call('plan',{review,groups});
  await assert.rejects(call('push',{planId:a.planId}),/Unknown/);
  await assert.rejects(call('push',{planId:b.planId},async()=>false),/Declined/);
  await assert.rejects(call('push',{planId:b.planId}),/Unknown/);
  await call('cancel');assert.equal(activeReviews(dir).length,0);assert.equal(calls.length,2);
});
test('reject missing, overlapping and invalid semantic groups',()=>{
  const changes=[{path:'x/a.kt'},{path:'x/b.kt'}];
  for(const paths of [['x/a.kt'],['x/','x/a.kt'],['*','x/b.kt'],['../bad'],['missing']])
    assert.throws(()=>groupChanges(changes,[{message:'feat: test',paths}]));
  assert.throws(()=>groupChanges(changes,[{message:'bad',paths:['*']}]));
  assert.throws(()=>releasePreview(['feat: bad [skip ci]']));
  assert.equal(releasePreview(['fix: adjust'], '1.2.3').estimatedStable,'1.2.4');
  assert.equal(releasePreview(['chore: update docs'],'v1.2.3').estimatedStable,null);
});
test('no project by default, rejects arbitrary paths and unsupported destinations',async()=>{
  const p=createProject({env:{}});assert.equal(p.specs.length,1);
  await assert.rejects(p.call('morphe_scan'));p.close();
  for(const bad of ['MorpheApp/morphe-patches-template','https://github.com/owner/project','owner/../other','--test/test','owner/repo.git'])assert.throws(()=>destination(bad));
  assert.throws(()=>createProject({env:{PACED_PROJECT:tmpdir(),PACED_TARGET:slug,PACED_REPOS:'demo/other'}}));
});
test('blocks large files, potential private keys and sensitive Gradle entries locally',t=>{
  const {src}=fixture(t);
  const path=put(src,'large.dat');truncateSync(path,100*1024*1024);
  let s=openSnapshot(src);
  try{assert.match(s.blocked.join(' '),/Large file/);}finally{s.close();}
  rmSync(path);put(src,'gradle.properties','gpr.key = sample');
  s=openSnapshot(src);
  try{assert.match(s.blocked.join(' '),/sensitive properties/);}finally{s.close();}
  rmSync(join(src,'gradle.properties'));put(src,'accidental.txt','-----BEGIN PRIVATE KEY-----\nEXAMPLE ONLY\n');
  s=openSnapshot(src);try{assert.match(s.blocked.join(' '),/accidental/);}finally{s.close();}
});
test('GitHub CLI quota headers pause every operation, including native pushes',async t=>{
  const {dir,cleanup}=fixture(t);
  const budget=new Budget(limits({}),dir);
  cleanup.defer(() => budget.close());
  const stdout='HTTP/2.0 429 Too Many Requests\nRetry-After: 180\n\n{}';
  assert.equal(parseHTTP(stdout).status,429);let n=0;
  const wire=makeTransport(budget,async()=>{n++;throw {stdout};});
  await assert.rejects(wire.metadata(slug,dir),/180s/);
  await assert.rejects(wire.push([],dir),/cooldown/);
  assert.equal(n,1);
});
test('user form accepts explicit approval only and binds round trips to one plan',async()=>{
  const out=[],f=createForms(x=>out.push(x)),signal=new AbortController().signal;
  const legacy=f.askFor({},'2025-11-25',{elicitation:{form:{}}});
  const ready=legacy('review','id',signal);
  f.answer({jsonrpc:'2.0',id:out[0].id,result:{action:'accept',content:{approve:true}}});
  assert.equal(await ready,true);
  const refused=legacy('review','id',signal);
  f.answer({jsonrpc:'2.0',id:out[1].id,result:{action:'accept',content:{}}});
  assert.equal(await refused,false);
  const params={_meta:{'io.modelcontextprotocol/protocolVersion':'2026-07-28'}};
  const modern=p=>f.askFor(p,null,{elicitation:{form:{}}})('review','id',signal);
  const {inputRequired}=await modern(params);
  const response={...params,requestState:inputRequired.requestState,inputResponses:{upload:{action:'accept',content:{approve:true}}}};
  assert.equal(await modern(response),true);await assert.rejects(modern(response),/expired/);
});
