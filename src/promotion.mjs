// Main is computed exclusively from the two remote tips. Local working files never enter this merge.
import {randomBytes} from 'node:crypto';
import {Notice} from './budget.mjs';
import {scratchGit,checkedPush,destination,verify} from './snapshot.mjs';

export const PHRASE='We are Done Upload to main branch';
const zeros=s=>s.split('\0').filter(Boolean);
const allowed=new Set(['README.md','CHANGELOG.md','PATCHES.md','patches-bundle.json','patches-list.json','gradle.properties']);
const releaseSubject=/^chore: (?:Release v\d+\.\d+\.\d+-dev\.\d+|Publish v\d+\.\d+\.\d+-dev\.\d+ in patches-bundle\.json) \[skip ci\]$/;
const short=s=>s.replace(/[\x00-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/g,' ').slice(0,140);
const error=msg=>{throw new Notice(msg);};
function normalizedProperties(text) {
  return text.replace(/^version[ \t]*=[ \t]*\d+\.\d+\.\d+(?:-dev\.\d+)?[ \t]*\r?$/m,'version=<generated>');
}
// Look through only the two known release-metadata commits. A matching subject alone is insufficient.
function sourceParent(git,sha) {
  if(!releaseSubject.test(git(['show','-s','--format=%s',sha]).trim()))return null;
  const parents=git(['show','-s','--format=%P',sha]).trim().split(' ');
  if(parents.length!==1||!/^[0-9a-f]{40}$/.test(parents[0]))return null;
  const parent=parents[0];
  const paths=zeros(git(['diff','--no-ext-diff','--no-renames','--name-only','-z',parent,sha]));
  if(!paths.length||paths.some(p=>!allowed.has(p)))return null;
  for(const path of paths){
    if(!/^100644 blob /.test(git(['ls-tree',sha,'--',path])))return null;
  }
  if(paths.includes('gradle.properties')){
    const read=ref=>normalizedProperties(git(['cat-file','blob',ref+':gradle.properties']));
    if(read(sha)!==read(parent))return null;
  }
  return {parent,paths};
}

async function tests(git,wire,slug,dev,temp,signal) {
  const workflows=zeros(git(['ls-tree','-r','-z','--name-only',dev,'--','.github/workflows/'])).filter(x=>/\.ya?ml$/i.test(x));
  const meta=[],checks=[],blockers=[];
  let tested=dev;
  for(let n=0;n<=2;n++){
    const runs=await wire.runs(slug,tested,temp,signal);
    for(const r of runs) {
      if(r.head_sha!==tested||r.head_branch!=='dev'||!Number.isSafeInteger(r.id)||!Number.isSafeInteger(r.run_attempt))
        error('Cannot verify GitHub Actions results for this exact dev revision.');
      const item={id:r.id,attempt:r.run_attempt,commit:tested,name:short(String(r.name||'Workflow')),
        path:String(r.path||'').split('@')[0],status:r.status,conclusion:r.conclusion,
        url:'https://github.com/'+slug+'/actions/runs/'+r.id};
      checks.push(item);
      if(r.status!=='completed'||r.conclusion!=='success')
        blockers.push('Run '+r.id+' is '+short(String(r.conclusion||r.status||'unknown'))+'.');
    }
    if(runs.length||n===2)break;
    const generated=sourceParent(git,tested);
    if(!generated)break;
    meta.push({commit:tested,files:generated.paths});
    tested=generated.parent;
  }
  if(workflows.length&&!checks.length)blockers.push('No completed Actions run for this dev change. Run the appropriate workflow on dev and recheck.');
  for(const file of workflows.filter(x=>/^\.github\/workflows\/release\.ya?ml$/.test(x))){
    if(!checks.some(c=>c.path===file))blockers.push('No matching '+file+' run on dev.');
  }
  if(meta.length&&!checks.length)blockers.push('Could not verify the source before the metadata updates.');
  checks.sort((a,b)=>a.id-b.id);
  return {tested,metadataUpdates:meta,checks,manualOnly:!workflows.length&&!checks.length,blockers};
}

export function releaseSummary(info,evidence) {
  return [
    'STABLE RELEASE — '+info.visibility+' repository '+info.repository,
    'Merge dev '+info.dev+' into main '+info.main+'.',
    'Tested source '+info.tested+'. '+info.metadataUpdates.length+' generated metadata updates since the tested source.',
    info.manualOnly?'No Actions workflows or runs found. Manual testing only.':info.checks.length+' successful GitHub Actions run(s).',
    'Files changed: '+info.filesChanged+'. Files removed: '+info.removals+'. Workflow changes: '+info.workflowChanges+'.',
    'AI-reported test evidence (verify it): '+evidence,
    'This can publish a stable release. Only approve if you personally confirm all testing is complete and everything is ready.',
    'Type exactly, with no quotation marks: '+PHRASE
  ].join('\n');
}
export function testEvidence(value) {
  if(typeof value!=='string'||value.trim().length<8||value.length>650||/[\x00-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/.test(value)||value.toLowerCase().includes(PHRASE.toLowerCase()))
    error('Summarize actual testing in 8–650 characters. Do not send the owner approval phrase to a tool.');
  return value.trim();
}

export async function checkDev(slug,wire,signal) {
  const url=destination(slug);
  const {git,gitArgs,close,temp}=scratchGit();
  const now=Date.now;
  async function identity() {
    const repo=await wire.metadata(slug,temp,signal);
    verify(slug,repo);
    if(!repo.id)error('Cannot verify repository identity.');
    return repo;
  }
  function checkURL(){
    for(const opts of [[],['--push']])if(git(['remote','get-url',...opts,'--all','destination']).trim()!==url)
      error('The Git remote changed. No upload.');
  }
  async function refs(prefix,sig) {
    checkURL();
    await wire.fetch(gitArgs(['fetch','--quiet','--no-tags','--no-recurse-submodules','destination',
      'refs/heads/dev:refs/check/'+prefix+'/dev','refs/heads/main:refs/check/'+prefix+'/main']),temp,sig);
    const tip=branch=>git(['rev-parse','--verify','refs/check/'+prefix+'/'+branch+'^{commit}']).trim();
    return {dev:tip('dev'),main:tip('main')};
  }
  try{
    git(['init','-q','--template=','--initial-branch=local-preview','.']);
    const repo=await identity();
    git(['remote','add','destination',url]);
    const {dev,main}=await refs('initial',signal);
    if(main===dev)error('dev and main are identical. There is nothing to promote.');
    if(git(['rev-list','--count',dev+'..'+main]).trim()!=='0')
      error('main has commits missing from dev. Sync main into dev and test the combined revision first.');
    const diff=zeros(git(['diff','--no-ext-diff','--name-status','--no-renames','-z',main,dev]));
    if(!diff.length)error('The dev and main file trees already match. No upload needed.');
    let removals=0,workflowChanges=0;
    for(let i=0;i<diff.length;i+=2){
      if(diff[i]==='D')removals++;
      if(diff[i+1].startsWith('.github/workflows/'))workflowChanges++;
    }
    const results=await tests(git,wire,slug,dev,temp,signal);
    const reviewId=randomBytes(16).toString('hex');
    const expires=now()+15*60*1000;
    const info={repository:slug,visibility:repo.visibility,main,dev,...results,filesChanged:diff.length/2,
      removals,workflowChanges,compare:'https://github.com/'+slug+'/compare/'+main+'...'+dev,
      readyForOwner:results.blockers.length===0,expires:new Date(expires).toISOString(),
      ...(results.blockers.length?{}:{reviewId})};
    let used=false;
    function valid(id,sha){
      if(used||now()>=expires||results.blockers.length||id!==reviewId||sha!==dev)
        error('No current green review for this dev SHA. Run morphe_check_dev again.');
    }
    async function promote(id,sha,answer,sig) {
      valid(id,sha);
      used=true;
      if(answer?.testingComplete!==true||answer?.phrase!==PHRASE)error('Personal confirmation failed. No main upload.');
      sig?.throwIfAborted();
      const latest=await wire.metadata(slug,temp,sig);
      verify(slug,latest);
      if(latest.id!==repo.id||latest.visibility!==repo.visibility)error('Repository identity or visibility changed. No main upload.');
      const checks=await tests(git,wire,slug,dev,temp,sig);
      if(checks.blockers.length||JSON.stringify(checks)!==JSON.stringify(results))
        error('The Actions checks changed. Review the new results and confirm again.');
      const heads=await refs('final',sig);
      if(heads.dev!==dev||heads.main!==main)error('A branch changed since testing. Recheck dev and get a new confirmation.');
      sig?.throwIfAborted();
      const tree=git(['rev-parse',dev+'^{tree}']).trim();
      const commit=git(['commit-tree',tree,'-p',main,'-p',dev,'-m','chore: merge tested dev into main']).trim();
      if(git(['show','-s','--format=%T %P',commit]).trim()!==[tree,main,dev].join(' '))error('Merge verification failed.');
      checkURL();
      if(now()>=expires)error('Approval expired. No upload.');
      await wire.push(checkedPush(temp,gitArgs,'main',main,commit),temp,sig,expires);
      return {repository:slug,branch:'main',commit,dev,previousMain:main,url:'https://github.com/'+slug+'/commit/'+commit,
        next:'Check Actions and list_releases. The merge was pushed. Stable publication has not been verified.'};
    }
    return {info,valid,promote,close};
  }catch(e){close();throw e;}
}
