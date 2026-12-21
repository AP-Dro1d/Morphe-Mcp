import { homedir } from 'node:os';
import { join } from 'node:path';
import { readFileSync, writeFileSync, mkdirSync, rmSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { Notice } from './budget.mjs';

export const reviews=join(homedir(),'.github-paced-mcp','reviews');
const digest=data=>createHash('sha256').update(data).digest('hex');
const pathFor=(dir,id)=>{
  if(!/^[0-9a-f]{24}$/.test(id))throw new Notice('Invalid plan ID.');
  return join(dir,id+'.json');
};
export function createReview(plan,details,dir=reviews) {
  const file=pathFor(dir,plan.id);
  mkdirSync(dir,{recursive:true,mode:0o700});
  const expires=Date.now()+30*60*1000;
  const deletions=plan.commits.flatMap(x=>x.files).filter(x=>x.action==='D').length;
  const total=plan.commits.reduce((n,x)=>n+x.files.length,0);
  const summary=[
    'Upload '+total+' changed files in '+plan.commits.length+' commits to '+plan.visibility+' GitHub repo '+plan.slug+'?',
    'DIRECT push to dev. Author '+plan.author+'.',
    'What changed? '+details.review.changes,
    'Tests so far? '+details.review.testing,
    'Remaining risks? '+details.review.risks,
    (plan.visibility==='PUBLIC'?'ANYONE can see this branch immediately, including your author email.':'Repository collaborators will have access.'),
    'Removals on dev: '+deletions+'. Workflow files changed: '+details.workflows+'. Actions may run.',
    'The dev workflow can publish a prerelease. No main update. Review all files and warnings before accepting.',
    'Plan '+plan.id+' / commit '+plan.commit.slice(0,12)
  ].join('\n');
  const data=JSON.stringify({summary,expires,plan,...details},null,2);
  writeFileSync(file,data,{flag:'wx',mode:0o600});
  return {expires,summary,
    approved(){
      if(Date.now()>=expires)throw new Notice('Plan expired. Prepare a new one.');
      if(readFileSync(file,'utf8')!==data)throw new Notice('Review data changed. Cancel and re-plan.');
      try{return readFileSync(file+'.ok','utf8')===digest(data);}
      catch(e){if(e.code!=='ENOENT')throw e;return false;}
    },
    clear(){rmSync(file,{force:true});rmSync(file+'.ok',{force:true});}
  };
}
export function activeReviews(dir=reviews) {
  mkdirSync(dir,{recursive:true,mode:0o700});
  return readdirSync(dir).filter(n=>/^[a-f0-9]{24}\.json$/.test(n)).flatMap(name=>{
    const file=join(dir,name);
    try {
      const data=readFileSync(file,'utf8');
      const item=JSON.parse(data);
      if(Date.now()>=item.expires) {rmSync(file,{force:true});rmSync(file+'.ok',{force:true});return [];}
      return [{item,approve(text) {
        const p=item.plan;
        if(text!=='APPROVE '+p.visibility+' '+p.slug||Date.now()>=item.expires||readFileSync(file,'utf8')!==data)
          throw new Notice('No approval recorded.');
        writeFileSync(file+'.ok',digest(data),{flag:'wx',mode:0o600});
      }}];
    } catch{return [];}
  });
}
