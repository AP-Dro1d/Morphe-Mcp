import { isAbsolute } from 'node:path';
import { Budget, limits, Notice } from './budget.mjs';
import { openSnapshot, destination } from './snapshot.mjs';
import { makeTransport } from './network.mjs';
import { checkDev, releaseSummary, testEvidence } from './promotion.mjs';
import { createReview } from './approval.mjs';
import { releasePreview } from './release.mjs';

const str={type:'string'};
const reviewSchema={type:'object',additionalProperties:false,required:['changes','testing','risks'],properties:{
  changes:{...str,description:'What will change on dev? Summarize the actual change in a sentence.'},
  testing:{...str,description:'What was tested? Name concrete results, or state which tests have not run.'},
  risks:{...str,description:'What risks, deletions or workflow changes should the owner review?'}
}};
const stableVersion={...str,description:'Optional last stable version such as 1.5.0. Gives a rough projection only.'};
const tool=(name,description,properties={},required=[],local=true,readOnlyHint=true)=>({name,description,
  inputSchema:{type:'object',additionalProperties:false,properties,required},
  annotations:{readOnlyHint,destructiveHint:false,idempotentHint:readOnlyHint,openWorldHint:!local}});
export const previewSpec=tool('morphe_release_preview','Estimate release notes and a version bump for standard Morphe commit headers. Offline. Does not run any code.',
  {messages:{type:'array',items:str,minItems:1,maxItems:500},stableVersion},['messages']);
export const projectSpecs=[
  tool('morphe_scan','Take a fresh local snapshot. Inspect workflow, release config, excluded paths and largest files. Invalidates any earlier approval. Never reads outside the configured project paths for source.',{},[],true,false),
  tool('morphe_compare','Compare the scanned source with the configured GitHub dev branch. One metadata lookup and one shallow Git fetch. No push.',{},[],false),
  tool('morphe_files','Page through the local snapshot, exclusions, warnings, remote comparison or planned commits. No network.',
    {view:{type:'string',enum:['selected','skipped','warnings','blocked','changes','inherited','plan']},page:{type:'integer',minimum:1}},['view']),
  tool('morphe_plan','Think first. Review the changed paths and answer the three review questions with concise facts. Prepare local Conventional Commits for dev after comparing. Provide meaningful groups, or omit for generic module headings. Assign each changed file once. Review notes and show the destination before asking to push. No GitHub writes.',
    {review:reviewSchema,groups:{type:'array',minItems:1,maxItems:500,items:{type:'object',additionalProperties:false,required:['message','paths'],properties:{
      message:{type:'string',description:'e.g. feat(ui): add dark theme'},paths:{type:'array',minItems:1,items:str,description:'Literal changed paths or folder/ prefixes. A last group with ["*"] takes all remaining paths.'}}}},stableVersion},['review'],true,false),
  tool('morphe_push','Upload a reviewed plan directly to dev after ordinary approval. This may publish a prerelease. It can never write to main. An unapproved request can show an MCP confirmation form.',
    {planId:{type:'string',pattern:'^[a-f0-9]{24}$'}},['planId'],false,false),
  tool('morphe_check_dev','Read current remote dev and main plus GitHub Actions results. Show exact revisions and blockers to the owner. This only checks readiness. No user approval or push.',{},[],false),
  tool('morphe_promote_main','Only after the owner explicitly requests the stable release following testing. Request a separate human confirmation form. Merge the exact tested remote dev commit to main, keeping all commits. May publish a stable release. Never pass approval text to a tool.',{
    reviewId:{type:'string',pattern:'^[a-f0-9]{32}$'},devSha:{type:'string',pattern:'^[a-f0-9]{40}$'},
    testSummary:{type:'string',minLength:8,maxLength:650,description:'What test results and manual checks support this revision? Report factual evidence. Never supply owner approval.'}
  },['reviewId','devSha','testSummary'],false,false),
  tool('morphe_cancel','Discard local snapshot, plan and approval. Does not change GitHub.',{},[],true,false)
];

function validate(spec,a){
  const schema=spec?.inputSchema;
  if(!schema||!a||typeof a!=='object'||Array.isArray(a)||Object.keys(a).some(k=>!Object.hasOwn(schema.properties,k))||
    schema.required.some(k=>!Object.hasOwn(a,k)))throw new Notice('Invalid tool arguments. See tools/list.');
}
export function createProject({env=process.env,owner,folder,reviewDir,transport}={}) {
  const root=env.PACED_PROJECT,slug=env.PACED_TARGET;
  const enabled=!!root&&!!slug;
  if((root||slug)&&!enabled)throw new Notice('Configure PACED_PROJECT and PACED_TARGET together.');
  if(enabled) {
    if(!isAbsolute(root))throw new Notice('Use an absolute project path.');
    destination(slug);
    if(owner&&(!env.PACED_GITHUB_TOKEN||slug.split('/')[0].toLowerCase()!==owner))
      throw new Notice('Set a token for the account that owns the upload destination.');
    if(env.PACED_REPOS&&!env.PACED_REPOS.split(',').some(x=>x.trim().toLowerCase()===slug.toLowerCase()))
      throw new Notice('PACED_TARGET must also be allowed in PACED_REPOS.');
  }
  const budget=enabled&&!transport?new Budget(limits(env),folder):null;
  const wire=transport||(enabled?makeTransport(budget,undefined,undefined,owner?env.PACED_GITHUB_TOKEN:undefined):null);
  const specs=enabled?[previewSpec,...projectSpecs]:[previewSpec];
  let scan,diff,plan,review,busy=false,timer,stable,stableTimer;
  function clearStable(){
    clearTimeout(stableTimer);stable?.close();stable=undefined;
  }
  function revoke(){clearTimeout(timer);review?.clear();review=plan=undefined;}
  function reset(){clearStable();revoke();scan?.close();scan=diff=undefined;}
  function expire(){clearTimeout(timer);timer=setTimeout(()=>{if(!busy)reset();else expire();},30*60*1000);timer.unref();}
  function status() {
    return {repository:slug,selected:scan.files.length,bytes:scan.total,excluded:scan.skipped.length,
      largest:[...scan.files].sort((a,b)=>b.bytes-a.bytes).slice(0,10).map(({path,bytes})=>({path,bytes})),
      blocked:scan.blocked.slice(0,20),blockedCount:scan.blocked.length,warnings:scan.warnings.slice(0,20),
      warningCount:scan.warnings.length,release:scan.inspect(),next:scan.blocked.length?'Resolve blockers and rescan.':'Review warnings, then use morphe_compare.'};
  }
  async function call(name,a={},signal,ask) {
    validate(specs.find(x=>x.name===name),a);
    if(name==='morphe_release_preview')return releasePreview(a.messages,a.stableVersion);
    if(busy)throw new Notice('A project action is in progress. Wait for it to finish.');
    busy=true;
    try {
      signal?.throwIfAborted();
      if(name==='morphe_cancel'){reset();return {discarded:true};}
      if(name==='morphe_check_dev'){
        if(plan)throw new Notice('Finish or cancel your pending dev plan first.');
        reset();
        stable=await checkDev(slug,wire,signal);
        const info=stable.info;
        if(!info.readyForOwner) clearStable();
        else {stableTimer=setTimeout(()=>{if(!busy)clearStable();},15*60*1000);stableTimer.unref();}
        return {...info,next:info.readyForOwner?
          'Show the owner the exact dev revision, test results, any generated changes and comparison. Wait for the owner to finish testing and explicitly request the stable release. Do not infer approval.':
          'Do not promote. Complete the listed checks on dev and rerun morphe_check_dev.'};
      }
      if(name==='morphe_promote_main'){
        if(!stable)throw new Notice('Run morphe_check_dev and resolve all blockers first.');
        let continuing=false;
        try{
          stable.valid(a.reviewId,a.devSha);
          const evidence=testEvidence(a.testSummary);
          const prompt=releaseSummary(stable.info,evidence);
          const answer=await ask?.(prompt,a.reviewId,signal,'main');
          if(answer?.inputRequired){continuing=true;return answer;}
          signal?.throwIfAborted();
          return await stable.promote(a.reviewId,a.devSha,answer,signal);
        } finally {if(!continuing)clearStable();}
      }
      if(name==='morphe_scan'){
        reset();scan=openSnapshot(root,wire);expire();return status();
      }
      if(!scan)throw new Notice('Start with morphe_scan in this session.');
      if(name==='morphe_files'){
        const views={selected:scan.files.map(({path,bytes})=>({path,bytes})),skipped:scan.skipped,warnings:scan.warnings,blocked:scan.blocked,
          changes:diff?.changes,inherited:diff?.inherited,plan:plan?.commits.flatMap(c=>c.files.map(f=>({...f,message:c.message})))};
        const page=a.page===undefined?1:a.page;
        if(typeof a.view!=='string'||!Object.hasOwn(views,a.view)||!views[a.view]||!Number.isSafeInteger(page)||page<1||page>1000000)
          throw new Notice('Page or view unavailable. Compare before requesting changes, plan before requesting plan.');
        const rows=views[a.view];
        return {page,total:rows.length,nextPage:rows.length>page*100?page+1:null,items:rows.slice((page-1)*100,page*100)};
      }
      if(name==='morphe_compare'){
        if(!diff) {
          try {diff=await scan.compare(slug,signal);}
          catch(e){reset();throw e;}
        }
        return {target:slug,visibility:diff.visibility,base:diff.base,changed:diff.changes.length,
          deletions:diff.changes.filter(f=>f.action==='D').length,inherited:diff.inherited.length,missing:diff.missing,
          release:diff.release,changes:diff.changes.slice(0,30),next:diff.changes.length?'Page through morphe_files changes. Plan semantic groups with morphe_plan.':'Already matches dev.'};
      }
      if(name==='morphe_plan') {
        if(!diff)throw new Notice('Run morphe_compare first.');
        revoke();
        validate({inputSchema:reviewSchema},a.review);
        const answers=Object.fromEntries(reviewSchema.required.map(key=>[key,testEvidence(a.review[key])]));
        plan=scan.plan(a.groups,a.stableVersion);
        const workflows=diff.changes.filter(f=>f.path.startsWith('.github/workflows/')).length;
        review=createReview(plan,{workflows,review:answers,warnings:[...scan.warnings,...diff.release.problems]},reviewDir);
        expire();
        return {planId:plan.id,expires:new Date(review.expires).toISOString(),target:slug,branch:plan.ref,visibility:plan.visibility,
          changes:diff.changes.length,deletions:diff.changes.filter(f=>f.action==='D').length,workflows,
          commits:plan.commits.map(c=>({message:c.message,files:c.files.length,sha:c.sha})),preview:plan.release,
          autoGrouped:a.groups===undefined,review:review.summary,
          next:'Review morphe_files plan. Re-plan to edit groups. Only after the user requests upload, call morphe_push. Clients without forms use Review-Upload.cmd first.'};
      }
      if(name==='morphe_push') {
        if(!review||!plan||typeof a.planId!=='string'||plan.id!==a.planId)throw new Notice('Unknown, expired or replaced plan. Nothing pushed.');
        const approved=review.approved()||await ask?.(review.summary,plan.id,signal);
        if(approved?.inputRequired)return approved;
        if(approved!==true) {
          if(approved===false){revoke();expire();throw new Notice('Declined. Approval and plan discarded.');}
          throw new Notice('Local approval needed. Open Review-Upload.cmd or run node review.mjs on your computer, verify this plan, then call morphe_push with the same plan ID. Do not send credentials.');
        }
        signal?.throwIfAborted();
        if(Date.now()>=review.expires)throw new Notice('Review expired. Prepare a new plan.');
        const id=plan.id;
        revoke();
        try {
          const result=await scan.push(id,signal);
          return {...result,prereleasePossible:true,next:'Let Actions finish, then test dev. It may publish a prerelease. Do not promote automatically. Use morphe_check_dev to inspect readiness.'};
        } finally {reset();}
      }
    } finally {busy=false;}
  }
  return {call,specs,close(){reset();budget?.close();}};
}
