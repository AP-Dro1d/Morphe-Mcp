// Synthetic repositories only. Git network protocols are disabled for these tests.
import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {writeFileSync,mkdirSync,mkdtempSync,rmSync} from 'node:fs';
import {join,dirname} from 'node:path';
import {tmpdir} from 'node:os';
import {createProject} from '../src/project.mjs';
import {createForms} from '../src/forms.mjs';
import {PHRASE} from '../src/promotion.mjs';

const slug='demo/fixture';
Object.assign(process.env,{GIT_ALLOW_PROTOCOL:'file',GIT_AUTHOR_NAME:'Release Test',GIT_AUTHOR_EMAIL:'test@example.org',GIT_COMMITTER_NAME:'Release Test',GIT_COMMITTER_EMAIL:'test@example.org'});
const allow={testingComplete:true,phrase:'We are Done Upload to main branch'};
function git(cwd,...args){return execFileSync('git',args,{cwd,encoding:'utf8',stdio:'pipe'}).trim();}
function fixture(t,{workflow=true}={}){
  const root=mkdtempSync(join(tmpdir(),'paced-release-test ')),remote=join(root,'remote');
  mkdirSync(remote);
  const cmd=(...a)=>git(remote,...a);
  const write=(p,v)=>{const f=join(remote,p);mkdirSync(dirname(f),{recursive:true});writeFileSync(f,v);};
  const commit=(subject)=>{cmd('add','.');cmd('commit','-qm',subject);return cmd('rev-parse','HEAD');};
  cmd('init','--template=','-q','-b','main');
  write('settings.gradle.kts','fixture');
  write('patches/src/App.kt','old');
  write('gradle.properties','org.gradle.caching=true\nversion = 1.0.0\n');
  if(workflow)write('.github/workflows/release.yml','name: Release');
  const main=commit('initial');cmd('checkout','-qb','dev');
  write('patches/src/App.kt','tested source');const source=commit('feat: tested update');
  cmd('checkout','-q','--detach');
  const track={status:'success',attempt:1,push:0,metadata:0,advance:null,reads:0};
  const update=(ref,from=source)=>{
    const newTip=cmd('commit-tree',from+'^{tree}','-p',from,'-m','chore: another person updated this branch');
    cmd('update-ref','refs/heads/'+ref,newTip);return newTip;
  };
  const transport={
    metadata:async()=>{track.metadata++;return {id:track.repoId||11,visibility:'PRIVATE',isPrivate:true,viewerPermission:'WRITE',nameWithOwner:slug};},
    fetch:async(args,cwd)=>git(cwd,...args.map(x=>x==='destination'?remote:x)),
    push:async(args,cwd)=>{
      track.push++;
      assert.ok(!args.some(x=>x.includes('force')));
      if(track.advance)track.advanced=update('main',main);
      return git(cwd,...args.map(x=>x==='destination'?remote:x));
    },
    runs:async(_,sha)=>{
      track.reads++;
      if(!workflow||sha!==source||track.status==='missing')return [];
      return [{id:99,run_attempt:track.attempt,path:track.path||'.github/workflows/release.yml',head_branch:'dev',head_sha:sha,
        status:track.status==='pending'?'in_progress':'completed',conclusion:track.status==='pending'?null:track.status,name:'Release'}];
    }
  };
  const project=createProject({env:{PACED_PROJECT:remote,PACED_TARGET:slug},transport,reviewDir:root});
  t.after(()=>{project.close();rmSync(root,{recursive:true,force:true});});
  const call=(name,args,ask)=>project.call('morphe_'+name,args,new AbortController().signal,ask);
  const check=()=>call('check_dev');
  const args=r=>({reviewId:r.reviewId,devSha:r.dev,testSummary:'Fixture tests completed. User must confirm manual tests.'});
  const promote=(r,answer=allow)=>call('promote_main',args(r),async(msg,id,signal,kind)=>{
    assert.equal(kind,'main');assert.ok(msg.includes(PHRASE));assert.ok(msg.includes(r.dev));return answer;
  });
  return {cmd,write,commit,source,main,track,update,call,check,args,promote};
}

test('only exact human approval permits a two-parent merge of the pinned dev tree',async t=>{
  const x=fixture(t),r=await x.check();
  assert.equal(r.readyForOwner,true);
  x.write('patches/src/App.kt','uncommitted after review');
  const p=await x.promote(r);
  assert.equal(p.branch,'main');assert.equal(x.track.push,1);
  assert.equal(x.cmd('rev-parse','main^1'),x.main);
  assert.equal(x.cmd('rev-parse','main^2'),x.source);
  assert.equal(x.cmd('rev-parse','main^{tree}'),x.cmd('rev-parse','dev^{tree}'));
  assert.equal(x.cmd('show','main:patches/src/App.kt'),'tested source');
  await assert.rejects(x.promote(r),/check_dev/);
  assert.equal(x.track.push,1);
});
test('dev checkboxes, approximate phrases and unconfirmed testing cannot promote',async t=>{
  const x=fixture(t);
  for(const answer of [true,{approve:true},false,{...allow,testingComplete:false},{...allow,phrase:PHRASE.toLowerCase()},
      {...allow,phrase:PHRASE+' '},{...allow,phrase:'"'+PHRASE+'"'},{...allow,phrase:PHRASE+'!'}]){
    const r=await x.check();
    await assert.rejects(x.promote(r,answer),/confirmation/);
    await assert.rejects(x.promote(r),/check_dev/);
  }
  assert.equal(x.track.push,0);assert.equal(x.cmd('rev-parse','main'),x.main);
});
test('no approvals via tool parameters, text evidence, or wrong SHA',async t=>{
  const x=fixture(t),r=await x.check();
  await assert.rejects(x.call('promote_main',{...x.args(r),phrase:PHRASE}),/Invalid tool/);
  await assert.rejects(x.call('promote_main',{...x.args(r),testSummary:PHRASE}),/Summarize/);
  const r2=await x.check();
  await assert.rejects(x.call('promote_main',{...x.args(r2),devSha:x.main}),/SHA/);
  assert.equal(x.track.push,0);
});
test('pending, failed, skipped, missing or mismatched Actions results block promotion',async t=>{
  const x=fixture(t);
  for(const status of ['pending','failure','cancelled','skipped','missing','timed_out']){
    x.track.status=status;const r=await x.check();
    assert.equal(r.readyForOwner,false);assert.equal(r.reviewId,undefined);
    await assert.rejects(x.promote(r),/check_dev/);
  }
  x.track.status='success';x.track.path='.github/workflows/other.yml';
  assert.equal((await x.check()).readyForOwner,false);assert.equal(x.track.push,0);
});
test('generated-only release updates retain evidence and preserve exact latest dev',async t=>{
  const x=fixture(t);
  x.write('gradle.properties','org.gradle.caching=true\nversion = 1.1.0-dev.1\n');
  x.write('CHANGELOG.md','changes');x.commit('chore: Release v1.1.0-dev.1 [skip ci]');
  x.write('patches-bundle.json','metadata');
  const dev=x.commit('chore: Publish v1.1.0-dev.1 in patches-bundle.json [skip ci]');
  x.cmd('update-ref','refs/heads/dev',dev);
  const r=await x.check();
  assert.equal(r.tested,x.source);assert.equal(r.metadataUpdates.length,2);
  assert.equal(r.dev,dev);await x.promote(r);
  assert.equal(x.cmd('rev-parse','main^2'),dev);
});
test('a generated release title does not excuse a code or build change',async t=>{
  const x=fixture(t);
  for(const [file,text] of [['gradle.properties','org.gradle.caching=false\nversion = 1.1.0-dev.1\n'],['patches/src/App.kt','untested']]){
    x.cmd('checkout','-q','--detach',x.source);x.write(file,text);
    const dev=x.commit('chore: Release v1.1.0-dev.1 [skip ci]');x.cmd('update-ref','refs/heads/dev',dev);
    const r=await x.check();assert.equal(r.readyForOwner,false);assert.equal(r.tested,dev);
  }
});
for(const target of ['main','dev','run','identity'])test('changed '+target+' invalidates approval',async t=>{
  const x=fixture(t),r=await x.check();
  if(target==='run')x.track.attempt++;
  else if(target==='identity')x.track.repoId=77;
  else x.update(target,target==='main'?x.main:x.source);
  await assert.rejects(x.promote(r),/changed/);assert.equal(x.track.push,0);
});
test('the advertised main ref must still match even during the final push',async t=>{
  const x=fixture(t),r=await x.check();x.track.advance=true;
  await assert.rejects(x.promote(r));assert.equal(x.track.push,1);
  assert.equal(x.cmd('rev-parse','main'),x.track.advanced);
});
test('main-only commits must be on dev before promotion',async t=>{
  const x=fixture(t);x.update('main',x.main);await assert.rejects(x.check(),/missing from dev/);
});
test('manual-only testing is clearly flagged for repos with no workflows',async t=>{
  const x=fixture(t,{workflow:false});const r=await x.check();assert.ok(r.manualOnly);
  await assert.rejects(x.promote(r,{...allow,testingComplete:false}));assert.equal(x.track.push,0);
});
test('main form has no prefilled text and binds requests to the reviewed message',async()=>{
  const out=[],forms=createForms(x=>out.push(x)),signal=new AbortController().signal;
  const ask=forms.askFor({},'2025-11-25',{elicitation:{form:{}}});
  const p=ask('summary','release-id',signal,'main');
  const schema=out[0].params.requestedSchema;
  assert.deepEqual(schema.required,['testingComplete','phrase']);assert.equal(schema.properties.phrase.default,undefined);
  forms.answer({jsonrpc:'2.0',id:out[0].id,result:{action:'accept',content:allow}});
  assert.deepEqual(await p,allow);
  const params={_meta:{'io.modelcontextprotocol/protocolVersion':'2026-07-28'}};
  const modern=(a,msg)=>forms.askFor(a,null,{elicitation:{form:{}}})(msg,'id',signal,'main');
  const {inputRequired}=await modern(params,'summary');
  const next={...params,requestState:inputRequired.requestState,inputResponses:{upload:{action:'accept',content:allow}}};
  await assert.rejects(modern(next,'changed'),/changed/);
});
test('dev planning requires factual answers first and cannot target main',async t=>{
  const x=fixture(t);
  await x.call('scan');await x.call('compare');
  await assert.rejects(x.call('plan',{}),/Invalid tool/);
  await assert.rejects(x.call('plan',{review:{changes:'new',testing:'ok',risks:'NA'}}),/Summarize/);
  await assert.rejects(x.call('push',{planId:'bad',branch:'main'}),/Invalid tool/);
});
