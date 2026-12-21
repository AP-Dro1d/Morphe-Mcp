import {windowsDialog} from './app.mjs';
import {randomUUID} from 'node:crypto';
import {Notice} from './budget.mjs';
import {windowsMain} from './main-window.mjs';

function accepted(result,main) {
  if(result?.action!=='accept')return false;
  if(main)return {testingComplete:result.content?.testingComplete===true,phrase:result.content?.phrase};
  return result.content?.approve===true;
}
function supported(cap) {return cap&&typeof cap==='object'&&(Object.keys(cap).length===0||!!cap.form);}
export function createForms(write) {
  const questions=new Map();
  let challenge;
  function answer(msg){
    if(!msg||msg.jsonrpc!=='2.0'||msg.method!==undefined||!questions.has(msg.id))return false;
    const q=questions.get(msg.id);
    q.finish(accepted(msg.result,q.main));return true;
  }
  function askFor(params,version,caps) {
    return async (message,planId,signal,kind='dev')=>{
      const main=kind==='main';
      const modern=params._meta?.['io.modelcontextprotocol/protocolVersion']==='2026-07-28';
      if(!supported(caps?.elicitation)||(!modern&&!['2025-06-18','2025-11-25'].includes(version)))
        return main?windowsMain(message,signal):kind==='action'?windowsDialog(message,signal):undefined;
      if(modern) {
        if(params.requestState!==undefined||params.inputResponses!==undefined){
          const old=challenge;
          challenge=undefined;
          if(!old||old.planId!==planId||old.message!==message||old.kind!==kind||old.state!==params.requestState||Date.now()>=old.expires)
            throw new Notice('Confirmation expired or changed. Nothing pushed.');
          return accepted(params.inputResponses?.upload,main);
        }
        challenge={state:randomUUID(),planId,kind,message,expires:Date.now()+180000};
        return {inputRequired:{resultType:'input_required',inputRequests:{upload:question(message,true,main,kind)},requestState:challenge.state}};
      }
      return new Promise(resolve=>{
        const id='approve-'+randomUUID();
        const cancel=()=>finish(false);
        const timer=setTimeout(cancel,180000);
        const finish=value=>{
          clearTimeout(timer);signal.removeEventListener('abort',cancel);questions.delete(id);resolve(value);
        };
        questions.set(id,{main,finish});
        signal.addEventListener('abort',cancel,{once:true});
        write({id,...question(message,version==='2025-11-25',main,kind)});
      });
    };
  }
  return {answer,askFor};
}
function question(message,mode,main,kind) {
  const properties=main?{
    testingComplete:{type:'boolean',title:'I finished testing this dev revision and approve it for main',default:false},
    phrase:{type:'string',title:'Type the exact confirmation sentence from the review',minLength:1,maxLength:100}
  }:{approve:{type:'boolean',title:kind==='action'?'I approve this exact GitHub action':'I approve this upload to dev only',default:false}};
  return {method:'elicitation/create',params:{...(mode?{mode:'form'}:{}),message,requestedSchema:{type:'object',
    properties,required:Object.keys(properties)}}};
}
