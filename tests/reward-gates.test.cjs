const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');

function setup(tasks) {
  const ctx = vm.createContext({ tasks, window: {}, tailwind: {} });
  vm.runInContext(fs.readFileSync('script.js', 'utf8'), ctx);
  vm.runInContext(`
    session = { role: 'kid', userId: 'a' };
    appData.tasks = tasks;
    appData.kids = [{ id: 'a', starBalance: 20 }];
    appData.rewards = [{ id: 'r', gateCategories: ['Morning'], cost: 10 }];
  `, ctx);
  return ctx;
}

const task = { kidId: 'a', role: 'mandatory', category: 'Morning', status: 'verified' };
const morning = { gateCategories: ['Morning'] };

test('each selected category needs an assigned and verified Must-Do', () => {
  const tasks = [task, { ...task, category: 'Before Bedtime', status: 'todo' },
    { ...task, category: 'After School', role: 'bonus' },
    { ...task, category: 'After School', kidId: 'b' }];
  const ctx = setup(tasks);
  const reward = { gateCategories: ['Morning', 'After School'] };
  const gate = () => ctx.rewardGate(reward, 'a');
  assert.equal(gate().unlocked, false);
  assert.equal(gate().groups[0].unlocked, true);
  assert.equal(gate().groups[1].missing, true);
  const afterSchool = { ...task, category: 'After School', status: 'pending' };
  tasks.push(afterSchool);
  assert.equal(gate().lockReason, 'Waiting for approval');
  afterSchool.status = 'verified';
  assert.equal(gate().unlocked, true);
  tasks.push({ ...task, status: 'todo' });
  assert.equal(gate().unlocked, false);
});

test('only the selected child’s matching Must-Dos count', () => {
  const ctx = setup([task, { ...task, role: 'bonus', status: 'todo' },
    { ...task, kidId: 'b', status: 'todo' }, { ...task, category: 'After School', status: 'todo' }]);
  assert.equal(ctx.rewardGate(morning, 'a').unlocked, true);
  assert.equal(ctx.rewardGate(morning, 'b').unlocked, false);
  assert.equal(ctx.rewardGate({}, 'a').unlocked, false);
});

test('specific categories require an assignment while legacy rewards allow no tasks', () => {
  const ctx = setup([]);
  assert.equal(ctx.rewardGate(morning, 'a').unlocked, false);
  assert.equal(ctx.rewardGate({}, 'a').unlocked, true);
});

test('pending approval blocks redemption until every matching task is verified', async () => {
  const pending = { ...task, status: 'pending' };
  const ctx = setup([task, pending]);
  let requests = 0;
  ctx.walletAction = async () => { requests++; return false; };
  ctx.showToast = () => {};
  assert.match(ctx.rewardGate(morning, 'a').groups[0].progress, /1 of 2.*1 awaiting approval/);
  await ctx.redeemStoreReward('r');
  assert.equal(requests, 0);
  pending.status = 'verified';
  await ctx.redeemStoreReward('r');
  assert.equal(requests, 1);
  vm.runInContext('appData.kids[0].starBalance = 5', ctx);
  await ctx.redeemStoreReward('r');
  assert.equal(requests, 1);
});
