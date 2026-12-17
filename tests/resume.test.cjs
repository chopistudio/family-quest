const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');

async function dashboard() {
  const events = {};
  const timers = new Map();
  const state = { reads: 0, renders: 0, status: 'pending' };
  const kid = { id: 'kid', role: 'kid', parent_id: 'parent', display_name: 'Nova' };
  const sb = {
    auth: {
      getSession: async () => ({ data: { session: { user: kid } } }),
      signOut: async () => {},
    },
    channel: () => ({
      on() { return this; },
      subscribe(callback) { events.connection = callback; },
    }),
    removeChannel() {},
    from(table) {
      return {
        select() { return this; },
        eq() { return this; },
        maybeSingle() {
          state.reads++;
          if (state.failure) return { error: { message: 'Offline' } };
          return { data: kid };
        },
        single: () => ({ data: { id: 'parent' } }),
        order: () => ({ data: {
          profiles: [kid],
          tasks: [{ id: 'quest', kid_id: kid.id, status: state.status }],
        }[table] || [] }),
      };
    },
  };
  const addEventListener = (key, fn) => { events[key] = fn; };
  const ctx = vm.createContext({
    tailwind: {}, navigator: { onLine: true },
    window: { familyQuestSupabase: sb, addEventListener },
    document: {
      addEventListener, hidden: false, querySelectorAll: () => [],
      querySelector: () => ({ dataset: { pendingTask: 'quest' } }),
      getElementById: () => ({ removeAttribute() {}, replaceChildren() {} }),
    },
    setInterval(fn, ms) { events.poll = fn; state.interval = ms; },
    setTimeout(fn) { timers.set(fn, fn); return fn; },
    clearTimeout(fn) { timers.delete(fn); },
  });
  vm.runInContext(fs.readFileSync('script.js', 'utf8'), ctx);
  ctx.renderApp = () => { state.renders++; };
  ctx.closeModal = () => { state.closed = true; };
  ctx.showToast = ctx.closeLightbox = () => {};
  await ctx.window.onload();
  async function flush() {
    for (const fn of [...timers.keys()]) { timers.delete(fn); fn(); }
    await new Promise(resolve => setImmediate(resolve));
  }
  return { ctx, events, state, flush };
}

test('home screen resume catches a missed approval and combines duplicate events', async () => {
  const { ctx, events, state, flush } = await dashboard();
  ctx.document.hidden = true;
  state.status = 'verified';
  events.poll();
  events.visibilitychange();
  await flush();
  assert.equal(state.reads, 1);
  ctx.document.hidden = false;
  events.visibilitychange();
  events.focus();
  events.pageshow();
  await flush();
  assert.equal(state.reads, 2);
  assert.equal(state.renders, 2);
  assert.equal(state.closed, true);
  assert.equal(vm.runInContext('appData.tasks[0].status', ctx), 'verified');
});

test('a failed reconnect can recover on the next visible poll and stops after logout', async () => {
  const { ctx, events, state, flush } = await dashboard();
  state.failure = true;
  events.connection('SUBSCRIBED');
  await flush();
  assert.equal(state.reads, 2);
  state.failure = false;
  state.status = 'rejected';
  assert.equal(state.interval, 45000);
  events.poll();
  await flush();
  assert.equal(vm.runInContext('appData.tasks[0].status', ctx), 'rejected');
  events.online();
  await flush();
  assert.equal(state.renders, 2);
  events.focus();
  await ctx.logout();
  events.poll();
  await flush();
  assert.equal(state.reads, 4);
});
