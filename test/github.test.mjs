// Run with node --test test.mjs. No GitHub requests or real credentials.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { Budget, limits, cooldown } from '../src/budget.mjs';
import { createClient, specs } from '../src/github.mjs';

const repo={repository:'example/repo'};
const ok={status:200,headers:{},body:'{"full_name":"example/repo"}'};
const now=1800000000000;
const clock=()=>now;
function temporary(t) {
  const dir=mkdtempSync(join(tmpdir(),'paced-test-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  return dir;
}
test('validates limits and refuses an unscoped token',()=>{
  assert.equal(limits({}).hourly,40);
  assert.equal(limits({PACED_GITHUB_TOKEN:'fake'}).hourly,120);
  assert.equal(limits({PACED_RPM:'2'}).gap,30000);
  for (const bad of ['0','7','1.5','abc']) assert.throws(()=>limits({PACED_RPM:bad}));
  assert.throws(()=>createClient({env:{PACED_GITHUB_TOKEN:'fake'}}),/PACED_REPOS/);
});
test('a burst of 50 calls sends exactly one request, even with two clients',async t=>{
  const folder=temporary(t);
  let count=0;
  const opts={folder,env:{},clock,send:async()=>{count++;return ok;}};
  const a=createClient(opts), b=createClient(opts);
  try {
    const results=await Promise.allSettled(Array.from({length:50},(_,i)=>(i%2?a:b).call('get_repository',repo)));
    assert.equal(results.filter(x=>x.status==='fulfilled').length,1);
    assert.equal(count,1);
    assert.equal((await b.call('rate_status')).usedLastMinute,1);
  } finally {a.close();b.close();}
});
test('rolling caps persist after closing and reopening the database',t=>{
  const folder=temporary(t);
  let b=new Budget(limits({}),folder);
  for(let i=0;i<40;i++) {
    const when=()=>now+i*10000;
    const ticket=b.reserve(when);
    assert.ok(ticket.id);
    b.finish(ticket.id,ok,when);
    assert.ok(b.inspect(when()).usedLastMinute<=6);
    if(i===0) {
      b.close(); b=new Budget(limits({}),folder);
      assert.equal(b.reserve(()=>now+1).delay,9999);
    }
  }
  b.close(); b=new Budget(limits({}),folder);
  try {
    assert.throws(()=>b.reserve(()=>now+3599999),/limit/);
    assert.ok(b.reserve(()=>now+3600000).id);
  } finally {b.close();}
});
test('crash leaves a charged reservation and expires after 90 seconds',t=>{
  const folder=temporary(t);
  let b=new Budget(limits({}),folder);
  b.reserve(clock); b.close(); b=new Budget(limits({}),folder);
  try {
    assert.throws(()=>b.reserve(()=>now+30000),/in progress/);
    assert.ok(b.reserve(()=>now+91000).id);
    assert.equal(b.inspect(now+91000).usedLastHour,2);
  } finally {b.close();}
});
test('Retry-After, primary exhaustion, and successive secondary limits',()=>{
  const wait=(status,headers,n=0)=>cooldown({status,headers},now,n).wait-now;
  assert.equal(wait(429,{'retry-after':'125'}),125000);
  assert.equal(wait(429,{'retry-after':new Date(now+90000).toUTCString()}),90000);
  assert.equal(wait(403,{}),60000);
  assert.equal(wait(403,{},1),120000);
  assert.equal(wait(403,{},2),240000);
  assert.equal(wait(401,{}),900000);
  assert.equal(wait(200,{'x-ratelimit-remaining':'0','x-ratelimit-reset':String(now/1000+900)}),902000);
  assert.equal(wait(403,{'retry-after':'220','x-ratelimit-remaining':'0','x-ratelimit-reset':String(now/1000+180)}),220000);
  assert.equal(wait(429,{'x-ratelimit-remaining':'0'}),3600000);
});
test('cooldown survives restart and does not retry automatically',async t=>{
  const folder=temporary(t); let count=0;
  const opts={folder,env:{},clock,send:async()=>{count++;return {status:429,headers:{'retry-after':'300'},body:''};}};
  let c=createClient(opts);
  await assert.rejects(c.call('get_repository',repo),/300 seconds/);
  c.close();c=createClient(opts);
  try {
    await assert.rejects(c.call('get_repository',repo),/300 seconds/);
    assert.equal(count,1);
    assert.equal((await c.call('rate_status')).cooldownSeconds,300);
  } finally {c.close();}
});
test('rejects invalid repos, traversal, writes, unknown args and disallowed repos without traffic',async t=>{
  let count=0;
  const c=createClient({folder:temporary(t),env:{PACED_REPOS:'example/repo'},clock,send:async()=>{count++;return ok;}});
  try {
    for(const args of [{repository:'example/..'},{repository:'foo/repo'}, {...repo,path:'a/../b'}, {...repo,path:'/x'}, {...repo,token:'fake'}]) {
      await assert.rejects(c.call('get_file_contents',args));
    }
    await assert.rejects(c.call('create_issue',repo));
    assert.equal(count,0);
    assert.ok(specs.every(s=>s.annotations.readOnlyHint));
  } finally {c.close();}
});
test('encodes paths and refs, returns text, makes no extra request',async t=>{
  const requests=[];
  const c=createClient({folder:temporary(t),env:{},clock,send:async path=>{
    requests.push(path);return {...ok,body:'{"type":"file","size":2,"content":"aGk=","encoding":"base64"}'};
  }});
  try {
    assert.equal((await c.call('get_file_contents',{...repo,path:'a b/x#y',ref:'feature/one'})).text,'hi');
    assert.deepEqual(requests,['/repos/example/repo/contents/a%20b/x%23y?ref=feature%2Fone']);
  } finally {c.close();}
});
test('network failure and HTTP redirect cannot start another request',async t=>{
  for(const code of [0,301,404,500]) {
    let count=0;
    const c=createClient({folder:temporary(t),env:{},clock,send:async()=>{
      count++;if(!code) throw Error('network');return {status:code,headers:{location:'https://example.org'}};
    }});
    try {
      await assert.rejects(c.call('get_repository',repo),/Paused/);
      await assert.rejects(c.call('get_repository',repo),/cooldown/);
      assert.equal(count,1);
    } finally {c.close();}
  }
});
test('MCP stdio discovery, initialization, local status, and no write tools',t=>{
  const home=temporary(t);
  const messages=[
    {method:'server/discover',params:{_meta:{'io.modelcontextprotocol/protocolVersion':'2026-07-28','io.modelcontextprotocol/clientCapabilities':{}}}},
    {method:'initialize',params:{protocolVersion:'2025-11-25'}},
    {method:'tools/list'},{method:'tools/call',params:{name:'rate_status',arguments:{}}},
    {method:'tools/call',params:{name:'push_files',arguments:{}}}
  ];
  const input=messages.map((m,id)=>JSON.stringify({jsonrpc:'2.0',id,...m})).join('\n')+'\n';
  const result=spawnSync(process.execPath,[fileURLToPath(new URL('../server.mjs',import.meta.url))],{
    input,encoding:'utf8',env:{HOME:home,USERPROFILE:home,SystemRoot:process.env.SystemRoot}});
  assert.equal(result.status,0,result.stderr);
  const replies=result.stdout.trim().split('\n').map(s=>JSON.parse(s)).sort((a,b)=>a.id-b.id);
  assert.ok(replies[0].result.supportedVersions.includes('2026-07-28'));
  assert.equal(replies[1].result.protocolVersion,'2025-11-25');
  assert.equal(replies[2].result.tools.length,specs.length+1);
  assert.ok(replies[2].result.tools.every(s=>s.annotations.readOnlyHint));
  assert.equal(JSON.parse(replies[3].result.content[0].text).usedLastHour,0);
  assert.equal(replies[4].error.code,-32602);
});
test('all eleven remote tools make one REST request each and render fixture data',async t=>{
  let time=now, count=0, expected, fixture;
  const c=createClient({folder:temporary(t),env:{},clock:()=>time,send:async url=>{
    count++;assert.equal(url,'/repos/example/repo'+expected);
    return {...ok,body:JSON.stringify(fixture)};
  }});
  const row={number:1,title:'test',user:{login:'tester'},labels:[]};
  const cases=[
    ['get_repository',{},'',{full_name:'example/repo'}],
    ['get_file_contents',{},'/contents',[{path:'README.md',type:'file'}]],
    ['list_issues',{},'/issues?state=open&page=1&per_page=20',[row]],
    ['get_issue',{number:1},'/issues/1',row],
    ['list_pull_requests',{state:'closed'},'/pulls?state=closed&page=1&per_page=20',[row]],
    ['get_pull_request',{number:1},'/pulls/1',row],
    ['list_commits',{},'/commits?page=1&per_page=20',[{sha:'test',commit:{message:'test'}}]],
    ['list_branches',{},'/branches?page=1&per_page=20',[{name:'main',commit:{sha:'test'}}]],
    ['list_pull_files',{number:1},'/pulls/1/files?page=1&per_page=20',[{filename:'test'}]],
    ['list_releases',{},'/releases?page=1&per_page=20',[{tag_name:'v1.0.0',assets:[{name:'patches-1.0.0.mpp',size:3000}]}]],
    ['list_workflow_runs',{},'/actions/runs?page=1&per_page=20',{workflow_runs:[{id:1}]}]
  ];
  try {
    for(const [tool,args,path,data] of cases) {
      expected=path;fixture=data;time+=10000;
      const result=await c.call(tool,{...repo,...args});
      assert.ok(JSON.stringify(result).length>2);
    }
    assert.equal(count,cases.length);
    assert.equal((await c.call('rate_status')).usedLastHour,count);
  } finally {c.close();}
});
