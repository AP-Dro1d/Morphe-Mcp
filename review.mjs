// Local user confirmation for clients without interactive MCP forms. No GitHub access here.
import {createInterface} from 'node:readline/promises';
import {activeReviews} from './src/approval.mjs';
const safe=s=>String(s).replace(/[\x00-\x09\x0b-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/g,'?');
const cli=createInterface({input:process.stdin,output:process.stdout});
async function review(){
  if(!process.stdin.isTTY)throw Error('Open this in an interactive terminal.');
  const items=activeReviews();
  if(!items.length)return console.log('No live plans. Ask your MCP client to run morphe_plan first.');
  for(const [i,{item}] of items.entries())console.log(i+1,safe(item.plan.slug),item.plan.id,safe(item.plan.ref));
  const n=items.length===1?1:Number(await cli.question('Select the number of the plan to review, or Enter to exit: '));
  const choice=items[n-1];
  if(!choice)return;
  const {plan,warnings,summary}=choice.item;
  for(const c of plan.commits){
    console.log('\n'+safe(c.message));
    for(const f of c.files)console.log('  '+f.action+' '+safe(f.path));
  }
  for(const w of warnings)console.log('Review: '+safe(w));
  console.log('\n'+safe(summary));
  choice.approve(await cli.question('To approve, type APPROVE '+plan.visibility+' '+plan.slug+' exactly. Enter cancels.\n> '));
  console.log('Plan approved. Ask your MCP client to run morphe_push with plan ID '+plan.id+'.');
}
try{await review();}catch(e){console.error(e.message);process.exitCode=1;}finally{cli.close();}
