import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildBankCoverage, compareCompletedAttempts } from '../candidate-app/public/bank-coverage.js';
import { drawQuestions } from '../candidate-app/public/exam-draw.js';
import { drawQuestions as serverDraw } from '../functions/exam-draw.js';
import { readFileSync } from 'node:fs';

const question = (id, category = 'a') => ({ questionId: String(id), category, topic: String(Number(id) % 4), weight: 1, options: ['a','b','c','d','e'].map(optionId => ({ optionId })), correctAnswers: ['b','d'] });
const attempt = (questions, extra = {}) => ({ attemptId: 'a', candidateUid: 'u', trackId: 't', status: 'completed', questions, answers: {}, ...extra });
function rng() { let seed = 928; return () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32); }

test('mixed dated and legacy completions use effective time, independently of input order', () => {
  const q = question(0);
  const old = attempt([q], {attemptId:'old', submittedAt:100, startedAt:90});
  const newer = attempt([q], {attemptId:'new', startedAt:200, answers:{0:['b','d']}});
  assert.ok(compareCompletedAttempts(newer, old) > 0);
  for (const history of [[old,newer],[newer,old]]) assert.equal(buildBankCoverage([q], history,'u','t').get('0'),3);
  assert.ok(compareCompletedAttempts({...newer,submittedAt:NaN},old)>0);
});

test('revision draws exhaust wrong then partial before mastered questions', () => {
  const bank = Array.from({length:6},(_,i)=>question(i));
  const priority = new Map([['0',1],['1',2],['2',2],['3',3],['4',3],['5',3]]);
  assert.deepEqual(drawQuestions(bank,{a:3},rng(),priority).map(q=>q.questionId).sort(),['0','1','2']);
});

test('topic balancing operates inside unseen and revision priority tiers', () => {
  const bank=Array.from({length:24},(_,i)=>({...question(i),topic:String(i%3)}));
  for (const priority of [new Map(),new Map(bank.map(q=>[q.questionId,2]))]) {
    const drawn=drawQuestions(bank,{a:6},rng(),priority);
    for (const topic of ['0','1','2']) assert.equal(drawn.filter(q=>q.topic===topic).length,2);
  }
  assert.deepEqual(drawQuestions(bank,{a:6},rng()),drawQuestions(bank,{a:6},rng(),new Map()));
});

test('four compatible draws cover 240 IDs and preserve shuffled option identity', () => {
  const bank = Array.from({ length: 240 }, (_, i) => question(i, i < 120 ? 'a' : 'b'));
  const history = [], seen = new Set(), random = rng();
  for (let i = 0; i < 4; i++) {
    const drawn = drawQuestions(bank, { a: 30, b: 30 }, random, buildBankCoverage(bank, history, 'u', 't'));
    for (const q of drawn) { assert.ok(!seen.has(q.questionId)); seen.add(q.questionId); assert.deepEqual(q.options.map(o => o.optionId).sort(), ['a','b','c','d','e']); }
    assert.ok(drawn.some(q => q.options[0].optionId !== 'a'));
    history.push(attempt(drawn, { attemptId: String(i), startedAt: i }));
  }
  assert.equal(seen.size, 240);
});

test('unequal supply repeats exhausted category only; shortfall also respects priority', () => {
  const bank = [question(0), question(1), ...Array.from({ length: 8 }, (_, i) => question(i + 2, 'b'))];
  const history = [attempt(bank.slice(0, 4))];
  const priority = buildBankCoverage(bank, history, 'u', 't');
  const draw = drawQuestions(bank, { a: 2, b: 2 }, rng(), priority);
  assert.equal(draw.filter(q => q.category === 'a').length, 2);
  assert.ok(draw.filter(q => q.category === 'b').every(q => !priority.has(q.questionId)));
  assert.throws(() => drawQuestions(bank, { missing: 3 }, rng(), priority), { code: 'insufficient-question-bank' });
  const fill = drawQuestions(bank.map(({weight, ...q}) => q), { missing: 3 }, rng(), priority);
  assert.ok(fill.every(q => !priority.has(q.questionId)));
});

test('latest historical performance, deduplication, legacy exposure, ownership and completion guards', () => {
  const bank = Array.from({ length: 8 }, (_, i) => question(i));
  const history = [attempt(bank.slice(0, 4), { submittedAt: 1 }),
    attempt(bank.slice(0, 3), { attemptId: 'new', submittedAt: 2, answers: { 0: ['b','d','d'], 1: ['b'], 2: ['invalid'] } }),
    attempt([{ questionId: '3' }], { submittedAt: 3 }),
    attempt([bank[4]], { candidateUid: 'other' }), attempt([bank[5]], { trackId: 'other' }),
    attempt([bank[6]], { status: 'in_progress' }), attempt([bank[7]], { pending: true })];
  const coverage = buildBankCoverage(bank, history, 'u', 't');
  assert.deepEqual([...coverage], [['0',3],['1',2],['2',1],['3',1]]);
  const order = drawQuestions(bank.slice(0, 4), { a: 2 }, rng(), coverage).map(q => q.questionId).sort();
  assert.deepEqual(order, ['2','3']);
  assert.equal(buildBankCoverage(bank.slice(1), history, 'u', 't').has('0'), false);
  assert.equal(buildBankCoverage([{ ...bank[0], correctAnswers: ['a'] }], history, 'u', 't').get('0'), 3);
});

test('legacy start time and stable attempt ID break ties independent of input order', () => {
  const q = question(0);
  const old = attempt([q], { attemptId: 'a', startedAt: 1 });
  const newer = attempt([q], { attemptId: 'b', startedAt: 1, answers: { 0: ['b','d'] } });
  for (const history of [[old,newer],[newer,old]]) assert.equal(buildBankCoverage([q], history, 'u','t').get('0'), 3);
  assert.deepEqual(drawQuestions([q], { a: 1 }, rng()), drawQuestions([q], { a: 1 }, rng(), new Map()));
});

const weighted = (id, category, weight) => ({ ...question(id, category), weight });
const tierCounts = (draw, priority) => draw.reduce((counts, q) => {
  counts[priority.get(q.questionId) ?? 0]++;
  return counts;
}, [0, 0, 0, 0]);
function lexCompare(a, b) {
  for (let i = 0; i < 4; i++) if (a[i] !== b[i]) return a[i] - b[i];
  return 0;
}
// Independent oracle: enumerate question subsets, not transportation flows.
function bestFeasibleTiers(bank, quotas, priority) {
  const size = Object.values(quotas).reduce((a,b) => a+b, 0);
  const weights = [...new Set(bank.map(q => q.weight))].sort((a,b) => a-b);
  let best = null;
  for (let mask = 0; mask < 2 ** bank.length; mask++) {
    const draw = bank.filter((q,i) => mask & (1 << i));
    if (draw.length !== size || Object.entries(quotas).some(([c,n]) => draw.filter(q => q.category === c).length !== n)) continue;
    if (weights.some((w,i) => draw.filter(q => q.weight === w).length !== Math.floor(size/weights.length) + (i < size%weights.length ? 1 : 0))) continue;
    const counts = tierCounts(draw, priority);
    if (!best || lexCompare(counts,best) > 0) best = counts;
  }
  return best;
}

const proportional = { mode: 'bank-proportional' };
function seeded(seed) { return () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32); }

test('server opt-in algorithm is identical to the client source', () => {
  assert.equal(readFileSync(new URL('../functions/exam-draw-policy.js', import.meta.url), 'utf8'),
    readFileSync(new URL('../candidate-app/public/exam-draw.js', import.meta.url), 'utf8'));
});

test('proportional rounded margins match an independent exhaustive priority oracle', () => {
  const bank = [weighted(0,'a',1),weighted(1,'a',1),weighted(2,'a',2),
    weighted(3,'b',1),weighted(4,'b',1),weighted(5,'b',3)];
  const quotas = {a:2,b:1}, size = 3;
  for (let assignment=0; assignment<4**bank.length; assignment++) {
    const priority = new Map(bank.map((q,i)=>[q.questionId,Math.floor(assignment/4**i)%4]));
    let best=null;
    for(let mask=0;mask<2**bank.length;mask++) {
      const subset=bank.filter((q,i)=>mask&(1<<i));
      if(subset.length!==size || Object.entries(quotas).some(([c,n])=>subset.filter(q=>q.category===c).length!==n)) continue;
      if([1,2,3].some(w=>{const target=size*bank.filter(q=>q.weight===w).length/bank.length;
        const actual=subset.filter(q=>q.weight===w).length;return actual<Math.floor(target)||actual>Math.ceil(target);}))continue;
      const counts=tierCounts(subset,priority);
      if(!best||lexCompare(counts,best)>0)best=counts;
    }
    for(const draw of [drawQuestions,serverDraw]) assert.deepEqual(tierCounts(draw(bank,quotas,seeded(assignment),priority,proportional),priority),best);
  }
});

test('fractional rounded margins optimize across both choices, not only one', () => {
  const bank=[weighted(0,'a',1),weighted(1,'a',1),weighted(2,'a',1),weighted(3,'a',2)];
  for(const draw of [drawQuestions,serverDraw]) {
    for(const priority of [new Map([['3',3]]),new Map([['0',3],['1',3],['2',3]])]) {
      const result=draw(bank,{a:2},seeded(3),priority,proportional);
      assert.equal(result.filter(q=>q.weight===2).length,priority.has('3')?0:1);
    }
  }
});

test('proportional policy rejects malformed configuration and impossible margins without mutation', () => {
  const bank=[weighted(0,'a',1),weighted(1,'a',1),weighted(2,'a',1),weighted(3,'b',2)];
  const before=structuredClone(bank);
  for(const draw of [drawQuestions,serverDraw]) {
    for(const policy of [null,false,'bank-proportional',{},[],{mode:'unknown'},{mode:'bank-proportional',extra:1}])
      assert.throws(()=>draw(bank,{a:1,b:1},seeded(1),null,policy),{code:'invalid-draw-policy'});
    for(const weight of [undefined,null,'1',0,-1,NaN,Infinity])
      assert.throws(()=>draw([{...bank[0],weight}],{a:1},seeded(1),null,proportional),{code:'invalid-draw-policy'});
    assert.throws(()=>draw(bank,{a:0,b:2},seeded(1),null,proportional),{code:'insufficient-question-bank'});
    assert.throws(()=>draw(bank,{a:1.5,b:1},seeded(1),null,proportional),{code:'invalid-draw-policy'});
    assert.throws(()=>draw(bank,{a:1,b:1},seeded(1),new Map([['0',9]]),proportional),{code:'invalid-draw-policy'});
  }
  assert.deepEqual(bank,before);
});

test('actual clerk bank: 100 completed pairs cover 120 and 1000 first draws have no unreachable or forced IDs', () => {
  const fixture=JSON.parse(readFileSync(new URL('../scratchpad/katib-live-check-20260917.json',import.meta.url),'utf8'));
  const bank=fixture.questions.filter(q=>q.status==='approved').map(q=>({...q,questionId:q.id}));
  const before=structuredClone(bank), quotas=fixture.track.categoryQuotas;
  assert.equal(bank.length,120);
  for(const draw of [drawQuestions,serverDraw]) {
    const counts=new Map(bank.map(q=>[q.questionId,0]));
    const check=result=>{
      assert.equal(result.length,60);
      assert.ok([44,45].includes(result.filter(q=>q.weight===1.2).length));
      for(const [category,quota] of Object.entries(quotas))assert.equal(result.filter(q=>q.category===category).length,quota);
      for(const q of result){const original=bank.find(x=>x.questionId===q.questionId);assert.equal(q.weight,original.weight);
        assert.deepEqual(q.options.map(o=>o.optionId).sort(),original.options.map(o=>o.optionId).sort());}
    };
    for(let seed=0;seed<1000;seed++) {
      const first=draw(bank,quotas,seeded(seed),null,proportional);check(first);
      for(const q of first)counts.set(q.questionId,counts.get(q.questionId)+1);
      if(seed<100) {
        const priority=buildBankCoverage(bank,[attempt(first)],'u','t');
        const second=draw(bank,quotas,seeded(seed+1000),priority,proportional);check(second);
        assert.equal(new Set([...first,...second].map(q=>q.questionId)).size,120,`seed ${seed}`);
      }
    }
    assert.ok([...counts.values()].every(n=>n>0&&n<1000));
  }
  assert.deepEqual(bank,before);
});

test('weighted allocation exposes previously zero cells and ranks revision tiers across cells', () => {
  const bank = [weighted(0,'a',1), weighted(1,'a',2), weighted(2,'b',1), weighted(3,'b',2)];
  for (const tiers of [[3,0,0,3], [3,1,1,3], [3,2,2,3], [2,1,1,2]]) {
    const priority = new Map(bank.map((q,i) => [q.questionId, tiers[i]]));
    assert.deepEqual(drawQuestions(bank,{a:1,b:1},rng(),priority).map(q=>q.questionId).sort(),['1','2']);
  }
});

test('incompatible unseen demand chooses the best feasible mix, rerouting earlier flow', () => {
  const bank = [weighted(0,'a',1), weighted(1,'a',2), weighted(2,'b',1)];
  const priority = new Map([['1',3]]);
  assert.deepEqual(drawQuestions(bank,{a:1,b:1},rng(),priority).map(q=>q.questionId).sort(),['1','2']);
});

test('weighted priority counts match exhaustive feasible subsets for every tiny tier assignment', () => {
  const bank = [weighted(0,'a',1),weighted(1,'a',2),weighted(2,'b',1),weighted(3,'b',2),weighted(4,'a',1),weighted(5,'b',2)];
  const quotas = {a:2,b:2};
  for (let assignment = 0; assignment < 4 ** bank.length; assignment++) {
    const priority = new Map(bank.map((q,i) => [q.questionId, Math.floor(assignment / 4 ** i) % 4]));
    assert.deepEqual(tierCounts(drawQuestions(bank,quotas,rng(),priority),priority),bestFeasibleTiers(bank,quotas,priority), `assignment ${assignment}`);
  }
});

test('forced weighted allocation keeps margins while shuffling eligible questions and options', () => {
  const bank = Array.from({length:12},(_,i) => weighted(i,i<6?'a':'b',i<6?1:2));
  const seen = new Set(), random = rng();
  for (let run=0;run<30;run++) {
    const draw = drawQuestions(bank,{a:2,b:2},random);
    assert.equal(draw.length,4);
    assert.equal(draw.filter(q=>q.category==='a'&&q.weight===1).length,2);
    assert.equal(draw.filter(q=>q.category==='b'&&q.weight===2).length,2);
    for (const q of draw) {
      seen.add(q.questionId);
      assert.deepEqual(q.options.map(o=>o.optionId).sort(),['a','b','c','d','e']);
    }
  }
  assert.equal(seen.size,12);
});

test('weighted remainder goes to lower weights while mixed priorities remain optimal', () => {
  const bank = [weighted(0,'a',3),weighted(1,'a',1.8),weighted(2,'a',1.2),
    weighted(3,'b',3),weighted(4,'b',1.8),weighted(5,'b',1.2),weighted(6,'a',1.2)];
  const quotas = {a:3,b:2}; // Five slots over three weights: 2 / 2 / 1.
  const priority = new Map([['0',1],['1',2],['2',3],['4',1],['6',2]]);
  const random = rng();
  for (let run=0;run<20;run++) {
    const draw = drawQuestions(bank,quotas,random,priority);
    assert.equal(draw.length,5);
    assert.equal(draw.filter(q=>q.category==='a').length,3);
    assert.equal(draw.filter(q=>q.category==='b').length,2);
    assert.deepEqual([1.2,1.8,3].map(weight=>draw.filter(q=>q.weight===weight).length),[2,2,1]);
    assert.deepEqual(tierCounts(draw,priority),bestFeasibleTiers(bank,quotas,priority));
  }
});
