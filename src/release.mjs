// Static release planning only. The project's own GitHub Actions run semantic-release.
import { Notice } from './budget.mjs';

const pattern=/^(feat|fix|perf|bump|docs|chore|build|ci|refactor|test|style)(?:\(([^()\r\n]{1,50})\))?: (\S.*)$/;
export function parseMessage(message) {
  const m=typeof message==='string' && pattern.exec(message);
  if(!m || message.length>160 || /[\x00-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]|\[(?:skip (?:ci|actions|release)|ci skip|release skip|no ci|actions skip)\]/i.test(message))
    throw new Notice('Use one Conventional Commit header up to 160 characters, e.g. feat(ui): add appearance settings. No skip directives.');
  const [,type,scope,subject]=m;
  const bump=type==='feat'?'minor':['fix','perf','bump'].includes(type)||(type==='build'&&scope==='Needs bump')?'patch':'none';
  return {type,scope,subject,bump};
}
export function releasePreview(messages,stableVersion) {
  if(!Array.isArray(messages)||messages.length<1||messages.length>500) throw new Notice('Provide 1 to 500 commit headers.');
  const items=messages.map(parseMessage);
  const bump=items.some(x=>x.bump==='minor')?'minor':items.some(x=>x.bump==='patch')?'patch':'none';
  let next;
  if(stableVersion!==undefined) {
    if(typeof stableVersion!=='string'||!/^v?(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})$/.test(stableVersion))
      throw new Notice('Use an existing stable version, e.g. 1.5.0. Omit it if unknown.');
    const [a,b,c]=stableVersion.replace(/^v/,'').split('.').map(Number);
    next=bump==='minor'?[a,b+1,0].join('.'):bump==='patch'?[a,b,c+1].join('.'):null;
  }
  return {bump,estimatedStable:next,notes:items.filter(x=>['feat','fix','perf','bump'].includes(x.type)),
    caveat:'Estimate for the supplied headers and standard Morphe rules only. Git tags, branch history, existing prereleases and custom rules determine the actual version in Actions.'};
}

export function inspectRelease(read) {
  const workflow=read('.github/workflows/release.yml')||'';
  const config=read('.releaserc')||'';
  const pkg=read('package.json')||'';
  const problems=[];
  let release,dependencies;
  try{release=JSON.parse(config.replace(/\\\r?\n/g,''));}catch{problems.push('Missing or unrecognised .releaserc format. Review it manually.');}
  try{const p=JSON.parse(pkg); dependencies={...p.dependencies,...p.devDependencies};}catch{problems.push('Missing or unreadable package.json.');}
  const branches=Array.isArray(release?.branches)?release.branches:[];
  const plugins=Array.isArray(release?.plugins)?release.plugins.map(p=>Array.isArray(p)?p[0]:p):[];
  const flags={
    semanticReleaseDependency:!!dependencies?.['semantic-release'],
    semanticReleaseAction:/semantic-release-action@|npx\s+semantic-release/.test(workflow),
    fullHistory:/fetch-depth:\s*['"]?0\b/.test(workflow),
    stableMain:branches.some(b=>b==='main'||(b?.name==='main'&&!b.prerelease)),
    prereleaseDev:branches.some(b=>b?.name==='dev'&&!!b.prerelease),
    commitAnalysis:plugins.includes('@semantic-release/commit-analyzer'),
    releaseNotes:plugins.includes('@semantic-release/release-notes-generator'),
    morpheChangelog:plugins.includes('@MorpheApp/changelog'),
    gradle:plugins.includes('gradle-semantic-release-plugin'),
    githubBundle:plugins.includes('@semantic-release/github')&&/\.mpp/.test(config),
    patchesList:/generatePatchesList/.test(config)
  };
  for(const [key,enabled] of Object.entries(flags)) if(!enabled)problems.push('Check '+key);
  const customApp=/create-github-app-token@/.test(workflow);
  return {checks:flags,problems,customGitHubApp:customApp,
    usesReleaseAppId:/RELEASE_APP_ID/.test(workflow),usesReleaseAppPrivateKey:/RELEASE_APP_PRIVATE_KEY/.test(workflow),
    signingHook:/MORPHE_SIGNING_KEY/.test(workflow),publicKeyIncluded:read('morphe-signing.pub')!==null,
    note:'Static file checks only. No workflow, dependencies or Gradle code executed. Secrets and repository settings are not checked.'};
}

// Paths are literal. A trailing slash selects a directory, and * selects the unassigned remainder.
export function groupChanges(changes,groups) {
  if(!changes.length) throw new Notice('No differences to commit.');
  if(groups===undefined) {
    const buckets=new Map();
    for(const change of changes) {
      const p=change.path;
      const message=change.action==='D'?'chore: remove outdated project files':
        /^patches\//.test(p)?'feat(patches): update patch definitions and resources':
        /^extensions\//.test(p)?'feat(extensions): update extension code and resources':
        /^\.github\//.test(p)?'ci: update GitHub automation':
        /\.md$|^(LICENSE|NOTICE)$/.test(p)?'docs: update project documentation':
        'chore: update project files and build configuration';
      if(!buckets.has(message)) buckets.set(message,[]);
      buckets.get(message).push(change);
    }
    return [...buckets].map(([message,files])=>({message,files}));
  }
  if(!Array.isArray(groups)||!groups.length||groups.length>500) throw new Notice('Supply between 1 and 500 nonempty groups or omit groups for automatic grouping.');
  const claimed=new Set();
  const plan=groups.map((g,index)=>{
    if(!g||typeof g!=='object'||Object.keys(g).some(k=>!['message','paths'].includes(k))||!Array.isArray(g.paths)||!g.paths.length) throw new Notice('Each group needs a message and paths.');
    parseMessage(g.message);
    const files=[];
    for(const selector of g.paths) {
      if(typeof selector!=='string'||!selector||selector.length>4096||/^(?:\/|[a-z]:)|(?:^|\/)\.{1,2}(?:\/|$)|[\x00-\x1f\\]/i.test(selector)) throw new Notice('Use project-relative paths with forward slashes.');
      const rest=selector==='*';
      if(rest&&(g.paths.length!==1||index!==groups.length-1)) throw new Notice('Use * on its own in the final group.');
      const selected=changes.filter(x=>rest?!claimed.has(x.path):selector.endsWith('/')?x.path.startsWith(selector):x.path===selector);
      if(!selected.length) throw new Notice('A selector in group '+(index+1)+' matched no changed files.');
      for(const item of selected) {
        if(claimed.has(item.path)) throw new Notice('Overlapping selectors in group '+(index+1)+'. Each changed path must appear exactly once.');
        claimed.add(item.path);files.push(item);
      }
    }
    return {message:g.message,files};
  });
  if(claimed.size!==changes.length) throw new Notice((changes.length-claimed.size)+' changes unassigned. Assign all files or use a final * group.');
  return plan;
}
