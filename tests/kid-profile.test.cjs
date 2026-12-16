const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');

for (const visible of [false, true]) {
  test(visible ? 'select verified child' : 'keep selection and show missing profile', async () => {
    const fields = { name: 'Nova', username: 'nova', password: 'example', avatar: '🦊', stars: '0' };
    const error = { classList: { add() {}, remove() {} } };
    const button = {};
    let selected = 'previous';
    let closed = false;
    const context = vm.createContext({
      tailwind: {},
      window: { familyQuestSupabase: {
        functions: { invoke: async () => ({ data: { id: 'new' } }) },
        auth: { getUser: async () => ({ data: { user: { id: 'parent' } } }) },
      } },
      document: { getElementById(id) {
        return id === 'modal-kid-error' ? error : { value: fields[id.slice(10)] };
      } },
      localStorage: { setItem(key, value) { selected = value; } },
      visible,
    });
    vm.runInContext(fs.readFileSync('script.js', 'utf8'), context);
    vm.runInContext(`
      session = { userId: 'parent', selectedKidId: 'previous', role: 'parent' };
      syncFamilyState = async () => {
        if (visible) appData.kids.push({ id: 'new', username: 'nova', parentId: 'parent' });
      };
    `, context);
    context.closeModal = () => { closed = true; };
    context.renderParentDashboard = context.showToast = () => {};
    await context.handleCreateKid({ preventDefault() {}, target: { querySelector: () => button } });
    assert.equal(selected, visible ? 'new' : 'previous');
    assert.equal(closed, visible);
    assert.equal(button.disabled, false);
    if (!visible) assert.match(error.textContent, /Could not verify/);
  });
}
