import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {configure} from '../src/account.mjs';
import {createClient} from '../src/github.mjs';
import {childEnv,makeTransport} from '../src/network.mjs';

const dummy='github_pat_'+'offline_'.repeat(5);
const demo={PACED_GITHUB_TOKEN:dummy};
const flags=['--owner-token','Demo'];
function folder(t, beforeRemove = () => {}){
  const dir=mkdtempSync(join(tmpdir(),'paced-owner-'));
  t.after(() => {
    beforeRemove();
    rmSync(dir, {recursive:true, force:true, maxRetries:3});
  });
  return dir;
}

test('account mode is explicit, has one owner, and keeps legacy settings separate',()=>{
  assert.equal(configure([],{...demo,PACED_REPOS:'demo/demo'}).owner,undefined);
  assert.throws(()=>configure(flags,{...demo,PACED_REPOS:'demo/demo'}),/PACED_REPOS/);
  assert.throws(()=>configure(['--owner-token','../x'],demo),/username/);
  assert.throws(()=>configure(flags,{}),/fine-grained/);
  assert.throws(()=>configure([...flags,'--project','/tmp/demo','--repo','unrelated/project'],demo),/destination/);
  assert.equal(configure([...flags,'--project','/tmp/demo','--repo','DEMO/project'],demo).owner,'demo');
});

test('Windows profile is resolved locally without a secret argument or alternate token fallback',()=>{
  const args=['--windows-token','Demo'];
  const config=configure(args,{GH_TOKEN:'stale'},key=>{assert.equal(key,'demo');return dummy;});
  assert.equal(config.env.PACED_GITHUB_TOKEN,dummy);
  assert.equal(args.join(' ').includes(dummy),false);
  assert.throws(()=>configure(args,demo,()=>''),/fine-grained/);
  assert.throws(()=>configure(args,demo,()=>{throw Error('unavailable');}),/unavailable/);
});

test('discovery uses a single paced owner-only GET per page and minimises returned fields',async t=>{
  const seen=[];
  let client;
  const home = folder(t, () => client?.close());
  client=createClient({...configure(flags,demo),folder:home,clock:()=>1800000000000+seen.length*11000,
    send:async (url,token)=>{
      assert.equal(token,dummy);
      seen.push(url);
      const next=seen.length===1;
      return {status:200,headers:next?{link:'<https://api.github.com/user/repos?page=2>; rel="next"'}:{},
        body:JSON.stringify([{full_name:next?'Demo/Private':'Demo/Public',private:next,description:'excluded'}])};
    }});
  const first=await client.call('list_repositories');
  assert.equal(first.nextPage,2);
  assert.equal(first.repositories[0].private,true);
  assert.equal(Object.hasOwn(first.repositories[0],'description'),false);
  const second=await client.call('list_repositories',{page:2});
  assert.equal(second.nextPage,null);
  assert.equal(second.repositories[0].private,false);
  assert.deepEqual(seen,[1,2].map(p=>'/user/repos?affiliation=owner&visibility=all&sort=full_name&direction=asc&page='+p+'&per_page=20'));
  const status=await client.call('rate_status');
  assert.equal(status.owner,'demo');assert.equal(status.usedLastHour,2);
  assert.ok(!JSON.stringify(status).includes(dummy));
});

test('discovery rejects other-owner results and general reads cannot change owner',async t=>{
  let sent=0;
  let client;
  const home = folder(t, () => client?.close());
  client=createClient({...configure(flags,demo),folder:home,send:async()=>{
    sent++;return {status:200,headers:{},body:JSON.stringify([{full_name:'Other/secret'}])};
  }});
  await assert.rejects(client.call('get_file_contents',{repository:'Other/repo'}),/outside/);
  await assert.rejects(client.call('list_repositories',{owner:'Other'}),/Invalid/);
  await assert.rejects(client.call('list_repositories',{page:0}),/Invalid/);
  assert.equal(sent,0);
  await assert.rejects(client.call('list_repositories'),/mismatch/);
  assert.equal(sent,1);
});

test('account mode reads new private repositories without entering names in a list',async t=>{
  let client;
  const home = folder(t, () => client?.close());
  client=createClient({...configure(flags,demo),folder:home,send:async(url,token)=>{
    assert.equal(url,'/repos/dEmo/newProject');
    assert.equal(token,dummy);
    return {status:200,headers:{},body:'{"private":true,"full_name":"Demo/newProject"}'};
  }});
  assert.equal((await client.call('get_repository',{repository:'dEmo/newProject'})).private,true);
});

test('only remote git and gh use the selected owner credential, never arguments or local child processes',async()=>{
  const local=childEnv();
  for(const key of ['PACED_GITHUB_TOKEN','GH_TOKEN','GITHUB_TOKEN'])assert.equal(local[key],undefined);
  const commands=[];
  const budget={reserve:()=>({id:'1'}),finish:()=>0};
  const wire=makeTransport(budget,async(exe,args,opts)=>{
    commands.push(exe);
    assert.equal(opts.env.GH_TOKEN,dummy);
    assert.equal(opts.env.PACED_GITHUB_TOKEN,undefined);
    assert.equal(opts.env.GITHUB_TOKEN,undefined);
    assert.equal(args.join(' ').includes(dummy),false);
    return {stdout:'HTTP/2 200 OK\r\n\r\n{"full_name":"Demo/test","permissions":{"push":true}}'};
  },Date.now,dummy);
  assert.equal((await wire.metadata('Demo/test',tmpdir())).viewerPermission,'WRITE');
  await wire.fetch(['fetch'],tmpdir());
  await wire.push(['push'],tmpdir());
  assert.deepEqual(commands,['gh','git','git']);
});

test('MCP account mode advertises discovery and retains exactly two fixed Git upload tools',t=>{
  const home=folder(t);
  const input=[{method:'initialize',params:{protocolVersion:'2025-11-25'}},{method:'tools/list'},
    {method:'tools/call',params:{name:'rate_status',arguments:{}}}].map((m,id)=>JSON.stringify({jsonrpc:'2.0',id,...m})).join('\n')+'\n';
  const result=spawnSync(process.execPath,[fileURLToPath(new URL('../server.mjs',import.meta.url)),...flags,'--project',home,'--repo','demo/test'],{
    input,encoding:'utf8',env:{HOME:home,USERPROFILE:home,SystemRoot:process.env.SystemRoot,...demo}});
  assert.equal(result.status,0,result.stderr);
  assert.equal((result.stdout+result.stderr).includes(dummy),false);
  const answers=result.stdout.trim().split('\n').map(s=>JSON.parse(s)).sort((a,b)=>a.id-b.id);
  const tools=answers[1].result.tools;
  assert.equal(tools.length,22);
  assert.ok(tools.find(x=>x.name==='list_repositories'));
  assert.deepEqual(tools.filter(x=>!x.annotations.readOnlyHint&&x.annotations.openWorldHint).map(x=>x.name),['morphe_push','morphe_promote_main']);
  assert.equal(JSON.parse(answers[2].result.content[0].text).uploadTarget,'demo/test');
});
