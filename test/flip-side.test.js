import assert from 'node:assert/strict';
import test from 'node:test';
import { RelaySession } from '../server/relay.js';
import { SIDE_B_TEXT, SIDE_B_WORDS } from '../shared/side-b.js';

async function station(intentFn) {
  const out = [];
  const call = new RelaySession({ send: frame => out.push(frame), config:{}, intentFn });
  await call.receive({type:'setup', callSid:'CA'+'9'.repeat(32)});
  const key = digit => call.receive({type:'dtmf',digit});
  const say = voicePrompt => call.receive({type:'prompt',voicePrompt,last:true});
  const cut = utteranceUntilInterrupt => call.receive({type:'interrupt', utteranceUntilInterrupt, durationUntilInterruptMs:1});
  return {key,say,cut,call,out,last:()=>out.at(-1).token};
}

const through = n => SIDE_B_WORDS.slice(0,n).join(' ');
const win = /Midnight passes\./;

test('only the final clean window can win side B, even when every duration is identical',async()=>{
  const {key,cut,say,last,call}=await station();
  await key('3');
  assert.match(last(),/Yesterday/);
  assert.equal((await cut(SIDE_B_TEXT)).ok,false);
  for(let n=0;n<=28;n++){
    await key('1');
    assert.ok(last().startsWith(SIDE_B_TEXT));
    await cut(through(n));
    await say('The ferry waits');
    const expected=n>=15&&n<28;
    assert.equal(win.test(last()),expected,String(n));
    assert.equal(call.sideB.solved,expected);
    assert.equal(call.game.loop,1);
  }
  assert.equal(call.turnCount,29);
});

test('one flip preserves the main recording and never splices a delayed answer into either side',async()=>{
  let finish;
  const {key,cut,say,last,call,out}=await station(async (_text,ctx)=>{
    if(ctx===call.game) return {action:'edit',field:'light',value:'on'};
    return new Promise(resolve=>{finish=resolve;});
  });
  await cut(call.game.bulletin());
  await say('Turn the lighthouse on.');
  const saved=call.game.survivor;
  assert.match(saved,/lighthouse is on/);
  await key('3');
  await key('1');
  await cut(through(22));
  const pending=say('Make the ferry wait');
  assert.equal(typeof finish,'function');
  await key('3');
  const count=out.length;
  finish({action:'edit',field:'ferry',value:'waits'});
  await pending;
  assert.equal(out.length,count);
  assert.equal(call.sideB,null);
  assert.equal(call.game.survivor,saved);
  assert.ok(last().startsWith(saved));
});

test('a later cut supersedes an earlier cut before any reply, even for an invalid prefix',async()=>{
  for(const later of [through(2),through(15).slice(0,-2)]){
    let finish;
    const {key,say,cut,last}=await station(async()=>{
      if(finish) return {action:'edit',field:'ferry',value:'waits'};
      return new Promise(resolve=>{finish=resolve;});
    });
    await key('3'); await key('1'); await cut(through(15));
    const pending=say('Make the ferry wait');
    await cut(later);
    finish({action:'edit',field:'ferry',value:'waits'});
    await pending;
    await say('The ferry waits');
    assert.doesNotMatch(last(),win);
    assert.match(last(),/Too soon|need a cut/);
  }
});

test('hint dialogue never replaces a real cut, and a cancellation removes it',async()=>{
  const {key,cut,say,last,call}=await station();
  await key('3'); await key('1'); await cut(through(17));
  await key('2');
  assert.match(last(),/your cut/);
  assert.equal((await cut(through(1))).ok,false);
  assert.equal(call.sideB.boundary,17);
  await say('Cancel that');
  assert.equal(call.sideB.boundary,null);
  await say('The ferry waits');
  assert.match(last(),/need a cut/);
  await say('Replay');
  await cut(through(19));
  await say('The ferry waits');
  assert.match(last(),win);
});

test('a real trailer is too late, and unrelated or incomplete words never create a cut',async()=>{
  const {key,cut,say,last,call}=await station();
  await key('3');
  for(const trailer of [' Can you',' Can you hear me? Press one to replay.']){
    await key('1');
    assert.ok((await cut(SIDE_B_TEXT+trailer)).ok);
    await say('The ferry waits');
    assert.match(last(),/Too late/);
  }
  for(const bad of [SIDE_B_TEXT+' Can you win', SIDE_B_TEXT+' Ca', through(15).slice(0,-2), 'Yesterday’s broadcast']){
    await key('1');
    assert.equal((await cut(bad)).ok,false);
    assert.equal(call.sideB.heard,'');
  }
  await key('1');await cut(through(17));await say('The lighthouse is on');
  assert.match(last(),/ferry still leaves/);
});

test('an unsupported proposal asks for the field, then a confirmed word can finish the saved cut',async()=>{
  let n=0;
  const {key,say,cut,last,call}=await station(async()=>({action:'edit',field:'ferry',value:n++?'waits':'leaves'}));
  await key('3');await key('1');await cut(through(22));
  await say('Could we keep the ferry moored for the night?');
  assert.match(last(),/Should the ferry leave or wait/);
  assert.equal(call.sideB.survivor,'');
  assert.equal(call.sideB.boundary,22);
  await cut(through(28));
  await say('The ferry waits');
  assert.match(last(),win);
});

test('wait alone can be a pause, even after a question about the ferry',async()=>{
  let requests=0;
  const {key,say,cut,last,call}=await station(async()=>({action:'edit',field:'ferry',value:requests++?'waits':'leaves'}));
  await key('3');await key('1');await cut(through(22));
  await say('Could we keep the ferry moored for the night?');
  assert.match(last(),/Should the ferry leave or wait/);
  await say('Wait.');
  assert.match(last(),/holding your cut/);
  assert.equal(requests,1);
  assert.equal(call.sideB.boundary,22);
  assert.equal(call.sideB.take,null);
  await say('The ferry waits');
  assert.match(last(),win);
});

test('a timeout preserves the prefix and side B end data contains no caller words',async()=>{
  let n=0;
  const {key,say,cut,last,out,call}=await station(async()=>{
    if(!n++) throw Error('fake provider time limit');
    return {action:'edit',field:'ferry',value:'waits'};
  });
  await key('3');await key('1');await cut(through(16));
  await say('Make the ferry wait');
  assert.match(last(),/still have your cut/);
  await say('The ferry waits');
  assert.match(last(),win);
  assert.equal(call.sideB.world.ferry,'waits');
  await key('#');
  assert.deepEqual(JSON.parse(out.at(-1).handoffData),{reason:'caller-ended',side:'B',solved:true,loops:1});
});
