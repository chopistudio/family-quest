tailwind.config = {
  theme: {
    extend: {
      fontFamily: {
        sans: ['Inter', 'sans-serif'],
        display: ['Fredoka', 'cursive', 'sans-serif'],
      },
      colors: {
        slate: {
          50: '#fcf9ff',
          100: '#f7f1fb',
          200: '#ede4f3',
          300: '#d8cbe5',
          400: '#b9a9c9',
          500: '#91809f',
          600: '#70617e',
          700: '#584665',
          800: '#40344a',
          900: '#2d2337',
          950: '#1c1525',
        },
        indigo: {
          50: '#fbf7ff',
          100: '#f3eaff',
          200: '#e7d7fc',
          300: '#d1b9f0',
          400: '#b99be3',
          500: '#a17fd4',
          600: '#8864be',
          700: '#71519d',
          800: '#5d437f',
          900: '#493661',
          950: '#322447',
        },
        violet: {
          50: '#fbf7ff',
          100: '#f1e9fc',
          200: '#e2d3f5',
          300: '#ccb6eb',
          400: '#b498e0',
          500: '#9c7bd1',
          600: '#8461ba',
          700: '#6b4e99',
          800: '#57417d',
          900: '#43335f',
          950: '#2e2144',
        },
        amber: {
          50: '#fff8f5',
          100: '#fdebe5',
          200: '#fad8ce',
          300: '#f2bfb4',
          400: '#e99f97',
          500: '#a85f74',
          600: '#934f68',
          700: '#7d425c',
          800: '#67364e',
          900: '#522b40',
          950: '#3d2031',
        },
        orange: {
          50: '#fff7f3',
          100: '#ffebe2',
          200: '#ffd7c5',
          300: '#ffc0a3',
          400: '#ffa780',
          500: '#d77861',
          600: '#bd634f',
          700: '#a25041',
          800: '#844135',
          900: '#69352d',
          950: '#4e2822',
        },
        sky: {
          50: '#f4faff',
          100: '#e5f3ff',
          200: '#cde7ff',
          300: '#add8fa',
          400: '#8bc5ee',
          500: '#68b0dd',
          600: '#4c9ac7',
          700: '#397da5',
          800: '#306785',
          900: '#28556c',
          950: '#1b3949',
        },
        rose: {
          50: '#fff5f7',
          100: '#ffe5ec',
          200: '#ffd0de',
          300: '#ffabc5',
          400: '#f687ab',
          500: '#df648b',
          600: '#c94e78',
          700: '#aa3e65',
          800: '#8b3252',
          900: '#6d2944',
          950: '#4a1a30',
        },
        emerald: {
          50: '#f1f8f3',
          100: '#ddeee2',
          200: '#c3e0cc',
          300: '#9ccbaa',
          400: '#76b78a',
          500: '#549d6d',
          600: '#3f8259',
          700: '#326a49',
          800: '#28543b',
          900: '#1f4230',
          950: '#132a1d',
        },
      },
    },
  },
};

// =========================================================================
// 1. SUPABASE CONFIGURATION, CONSTANTS & STATE
// =========================================================================
const sb = window.familyQuestSupabase;

const SELECTED_KID_KEY = 'familyquest_selected_kid_id';
const KID_EMAIL_DOMAIN = 'kids.familyquest.app';
const PROFILE_FIELDS = 'id,role,parent_id,display_name,username,avatar,stars,timezone';

const KID_AVATARS = ['🦊', '🦁', '🚀', '🎨', '⚽', '🦄', '🎮'];
const REWARD_ICONS = ['🎮', '📺', '🍦', '🎬', '🍕', '🚲', '🧸', '💵'];
const CATEGORIES = ['Morning', 'After School', 'Before Bedtime', 'Anytime of the day'];
const CATEGORY_EMOJIS = {
  Morning: '🌅',
  'After School': '🏫',
  'Before Bedtime': '🌙',
  'Anytime of the day': '☀️',
};

function getCategoryDisplay(category) {
  const emoji = CATEGORY_EMOJIS[category];
  return emoji ? `${emoji} ${category}` : category;
}

function sortTasksByCategory(tasks) {
  const categoryIndex = new Map(CATEGORIES.map((category, index) => [category, index]));
  return [...tasks].sort((a, b) => {
    const aIndex = categoryIndex.has(a.category) ? categoryIndex.get(a.category) : CATEGORIES.length;
    const bIndex = categoryIndex.has(b.category) ? categoryIndex.get(b.category) : CATEGORIES.length;
    return aIndex - bIndex;
  });
}

const PHOTO_KEYWORDS = ['vacuum', 'clean', 'wash', 'bed', 'tidy', 'room', 'dishes', 'car', 'floor', 'trash'];
const APPROVE_KEYWORDS = ['homework', 'read', 'practice', 'study', 'math', 'piano', 'kind'];

function createEmptyData() {
  return {
    parents: [],
    kids: [],
    tasks: [],
    rewards: [],
    claimedRewards: [],
  };
}

let appData = createEmptyData();
let session = null; // { role: 'parent' | 'kid', userId: string, email?: string, selectedKidId?: string }
let smartSuggestionMethod = null;
let pendingUploadDataUrl = null;
let pendingUploadBlob = null;
let realtimeChannel = null;
let refreshTimer;
let refreshVersion = 0;
let foregroundSync = false;
let refreshQueued = false;

function saveSelectedKidPreference() {
  try {
    if (session && session.selectedKidId) {
      localStorage.setItem(SELECTED_KID_KEY, session.selectedKidId);
    } else {
      localStorage.removeItem(SELECTED_KID_KEY);
    }
  } catch (e) {
    console.warn('Unable to store selected kid preference:', e);
  }
}

function getSelectedKidPreference() {
  try {
    return localStorage.getItem(SELECTED_KID_KEY);
  } catch (e) {
    return null;
  }
}

/**
 * Hydrates in-memory appData from Supabase for the currently signed-in parent or kid
 */
async function syncFamilyState(authUser, background = false) {
  const version = ++refreshVersion;
  if (background) return loadFamilyState(authUser, version);
  foregroundSync = true;
  try {
    return await loadFamilyState(authUser, version);
  } finally {
    if (version === refreshVersion) {
      foregroundSync = false;
      if (refreshQueued) scheduleFamilyRefresh();
      refreshQueued = false;
    }
  }
}

async function loadFamilyState(authUser, version) {
  if (!authUser) {
    appData = createEmptyData();
    session = null;
    return;
  }

  const { data: myProfile, error: profileErr } = await sb
    .from('profiles')
    .select(PROFILE_FIELDS)
    .eq('id', authUser.id)
    .maybeSingle();

  if (version !== refreshVersion) return false;
  if (profileErr || !myProfile) {
    console.error('Failed to fetch user profile:', profileErr);
    // A temporary connection failure must not disable future refreshes.
    if (profileErr && session?.userId === authUser.id) return false;
    appData = createEmptyData();
    session = null;
    renderApp();
    return false;
  }

  if (myProfile.role === 'parent') {
    const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
    if (myProfile.timezone !== timezone) {
      const { error: timezoneError } = await sb
        .from('profiles')
        .update({ timezone })
        .eq('id', myProfile.id);

      if (timezoneError) {
        console.error('Failed to save parent timezone:', timezoneError);
        showToast(`Automatic chore reset timezone setup failed: ${timezoneError.message}`);
      } else {
        myProfile.timezone = timezone;
      }
    }
  }

  const familyParentId = myProfile.role === 'parent' ? myProfile.id : myProfile.parent_id;

  const [parentRes, kidsRes, tasksRes, rewardsRes, claimsRes] = await Promise.all([
    sb.from('profiles').select(PROFILE_FIELDS).eq('id', familyParentId).single(),
    sb.from('profiles').select(PROFILE_FIELDS).eq('parent_id', familyParentId).eq('role', 'kid').order('created_at', { ascending: true }),
    sb.from('tasks').select('*').eq('parent_id', familyParentId).order('created_at', { ascending: true }),
    sb.from('rewards').select('*').eq('parent_id', familyParentId).order('cost', { ascending: true }),
    sb.from('redemptions').select('*').eq('parent_id', familyParentId).order('created_at', { ascending: false }),
  ]);

  if (version !== refreshVersion) return false;
  if ([parentRes, kidsRes, tasksRes, rewardsRes, claimsRes].some(result => result.error)) {
    showToast('Unable to refresh family data. Check your connection.');
    return false;
  }
  const parentRow = parentRes.data;
  const kidRows = kidsRes.data || [];
  if (myProfile.role === 'kid' && !kidRows.some(k => k.id === myProfile.id)) {
    return false;
  }
  const taskRows = tasksRes.data || [];
  const rewardRows = rewardsRes.data || [];
  const claimRows = claimsRes.data || [];

  const paths = taskRows.filter(t => t.status === 'pending' && t.photo_url).map(t => t.photo_url);
  const proofs = new Map();
  if (paths.length) {
    const { data, error } = await sb.storage.from('chore-proofs').createSignedUrls(paths, 3600);
    for (const entry of data || []) {
      if (entry.signedUrl) proofs.set(entry.path, entry.signedUrl);
    }
    if (error || paths.some(path => !proofs.has(path))) showToast('Some photos could not be loaded. Refresh to retry.');
  }
  if (version !== refreshVersion) return false;
  const kidsMap = {};
  const mappedKids = kidRows.map((k) => {
    const mapped = {
      id: k.id,
      parentId: k.parent_id,
      name: k.display_name,
      username: k.username || '',
      avatar: k.avatar || '🦊',
      starBalance: k.stars || 0,
    };
    kidsMap[k.id] = mapped;
    return mapped;
  });

  appData = {
    parents: parentRow
      ? [
          {
            id: parentRow.id,
            name: parentRow.display_name,
            email: myProfile.role === 'parent' ? authUser.email : '',
          },
        ]
      : [],
    kids: mappedKids,
    tasks: taskRows.map((t) => ({
      id: t.id,
      kidId: t.kid_id,
      title: t.title,
      category: t.category || 'Anytime of the day',
      role: t.is_mandatory ? 'mandatory' : 'bonus',
      stars: t.stars || 0,
      requiresVerification: t.requires_verification,
      verificationMethod: t.verification_method || 'approve',
      status: t.status || 'todo',
      proofImage: proofs.get(t.photo_url) || null,
      proofNote: t.proof_note || '',
      submittedAt: t.submitted_at ? formatLocalTimestamp(t.submitted_at) : null,
      feedbackNote: t.feedback || '',
    })),
    rewards: rewardRows.map((r) => ({
      id: r.id,
      parentId: r.parent_id,
      title: r.title,
      icon: r.icon || '🎁',
      cost: r.cost,
      description: r.description || '',
      gateCategories: r.gate_categories ?? (r.gate_category ? [r.gate_category] : []),
    })),
    claimedRewards: claimRows.map((c) => {
      const k = kidsMap[c.kid_id] || { name: 'Kid', avatar: '🦊' };
      return {
        id: c.id,
        kidId: c.kid_id,
        kidName: k.name,
        kidAvatar: k.avatar,
        rewardTitle: c.reward_title,
        rewardIcon: c.reward_icon || '🎁',
        cost: c.cost,
        claimedAt: c.created_at ? formatLocalTimestamp(c.created_at) : 'Recently',
        createdAt: c.created_at,
        status: c.status || 'claimed',
      };
    }),
  };

  if (myProfile.role === 'parent') {
    const prevSelected = (session && session.selectedKidId) || getSelectedKidPreference();
    const validSelected = mappedKids.some((k) => k.id === prevSelected)
      ? prevSelected
      : mappedKids.length > 0
      ? mappedKids[0].id
      : null;

    session = {
      role: 'parent',
      userId: myProfile.id,
      email: authUser.email,
      selectedKidId: validSelected,
    };
    saveSelectedKidPreference();
  } else {
    session = {
      role: 'kid',
      userId: myProfile.id,
    };
  }
}

function subscribeToFamilyRealtime() {
  if (realtimeChannel) {
    sb.removeChannel(realtimeChannel);
    realtimeChannel = null;
  }
  if (!session) return;

  const channel = sb
    .channel('familyquest-live')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'tasks' }, scheduleFamilyRefresh)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'redemptions' }, scheduleFamilyRefresh)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'profiles' }, scheduleFamilyRefresh)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'rewards' }, scheduleFamilyRefresh);
  realtimeChannel = channel;
  channel.subscribe(status => {
    if (channel !== realtimeChannel) return;
    if (status === 'SUBSCRIBED') scheduleFamilyRefresh();
    if (status === 'CLOSED') realtimeChannel = null;
  });
}

// Mobile browsers can suspend a socket without delivering the missed events.
function scheduleFamilyRefresh() {
  if (!session || document.hidden || navigator.onLine === false || refreshTimer) return;
  refreshTimer = setTimeout(() => {
    refreshTimer = null;
    if (!session || document.hidden || navigator.onLine === false) return;
    if (foregroundSync) {
      refreshQueued = true;
      return;
    }
    if (!realtimeChannel) subscribeToFamilyRealtime();
    handleLiveChange(true).catch(error => console.warn('Family refresh failed:', error));
  }, 250);
}

async function handleLiveChange(background = false) {
  clearTimeout(refreshTimer);
  refreshTimer = null;
  const version = refreshVersion;
  const { data: { session: active } } = await sb.auth.getSession();
  const user = active?.user;
  if (version !== refreshVersion || !user || user.id !== session?.userId) return false;
  const previous = background && JSON.stringify(appData);
  if (await syncFamilyState(user, background) === false || !session) return false;
  if (background && previous === JSON.stringify(appData)) return true;
  const pending = document.querySelector('[data-pending-task]');
  if (pending && !appData.tasks.some(t => t.id === pending.dataset.pendingTask && t.status === 'pending')) {
    closeModal();
  }
  renderApp();
  return true;
}

// =========================================================================
// 2. AUTHENTICATION
// =========================================================================

function switchParentAuthTab(tab) {
  const signinForm = document.getElementById('form-parent-signin');
  const signupForm = document.getElementById('form-parent-signup');
  const signinTab = document.getElementById('tab-parent-signin');
  const signupTab = document.getElementById('tab-parent-signup');

  document.getElementById('parent-signin-error').classList.add('hidden');
  document.getElementById('parent-signup-error').classList.add('hidden');

  if (tab === 'signin') {
    signinForm.classList.remove('hidden');
    signupForm.classList.add('hidden');
    signinTab.className = 'py-2.5 px-4 rounded-xl text-sm font-semibold transition-all bg-white text-indigo-600 shadow-sm cursor-pointer';
    signupTab.className = 'py-2.5 px-4 rounded-xl text-sm font-semibold transition-all text-slate-600 hover:text-slate-900 cursor-pointer';
  } else {
    signinForm.classList.add('hidden');
    signupForm.classList.remove('hidden');
    signupTab.className = 'py-2.5 px-4 rounded-xl text-sm font-semibold transition-all bg-white text-indigo-600 shadow-sm cursor-pointer';
    signinTab.className = 'py-2.5 px-4 rounded-xl text-sm font-semibold transition-all text-slate-600 hover:text-slate-900 cursor-pointer';
  }
}

async function handleParentSignIn(event) {
  event.preventDefault();
  const email = document.getElementById('signin-email').value.trim().toLowerCase();
  const password = document.getElementById('signin-password').value;
  const errEl = document.getElementById('parent-signin-error');
  const submitBtn = event.target.querySelector('button[type="submit"]');

  errEl.classList.add('hidden');
  if (submitBtn) submitBtn.disabled = true;

  try {
    const { data, error } = await sb.auth.signInWithPassword({ email, password });
    if (error) {
      errEl.textContent = error.message || 'Invalid email or password.';
      errEl.classList.remove('hidden');
      return;
    }

    if (await syncFamilyState(data.user) === false || session?.role !== 'parent') {
      await sb.auth.signOut();
      errEl.textContent = 'This account is not registered as a Parent account.';
      errEl.classList.remove('hidden');
      return;
    }

    subscribeToFamilyRealtime();
    const parent = appData.parents[0];
    showToast(`Welcome back, ${parent ? parent.name : 'Parent'}!`);
    renderApp();
  } finally {
    if (submitBtn) submitBtn.disabled = false;
  }
}

async function handleParentSignUp(event) {
  event.preventDefault();
  const name = document.getElementById('signup-name').value.trim();
  const email = document.getElementById('signup-email').value.trim().toLowerCase();
  const password = document.getElementById('signup-password').value;
  const errEl = document.getElementById('parent-signup-error');
  const submitBtn = event.target.querySelector('button[type="submit"]');

  errEl.classList.add('hidden');
  if (submitBtn) submitBtn.disabled = true;

  try {
    const { data, error } = await sb.auth.signUp({ email, password });
    if (error) {
      errEl.textContent = error.message;
      errEl.classList.remove('hidden');
      return;
    }

    if (!data.session) {
      errEl.textContent = 'Check your email to confirm your account, or disable "Confirm email" in Supabase Auth settings.';
      errEl.classList.remove('hidden');
      return;
    }

    const { error: profileError } = await sb.from('profiles').insert({
      id: data.user.id,
      role: 'parent',
      display_name: name,
    });

    if (profileError) {
      errEl.textContent = profileError.message;
      errEl.classList.remove('hidden');
      return;
    }

    if (await syncFamilyState(data.user) === false || session?.role !== 'parent') {
      await sb.auth.signOut();
      errEl.textContent = 'Account registered, but the family could not load. Please sign in again.';
      errEl.classList.remove('hidden');
      return;
    }
    subscribeToFamilyRealtime();
    event.target.reset();
    showToast('Parent account created! Add a kid profile to get started.');
    renderApp();
  } finally {
    if (submitBtn) submitBtn.disabled = false;
  }
}

async function handleKidSignIn(event) {
  event.preventDefault();
  const username = document.getElementById('kid-login-username').value.trim().toLowerCase();
  const password = document.getElementById('kid-login-password').value;
  const errEl = document.getElementById('kid-signin-error');
  const submitBtn = event.target.querySelector('button[type="submit"]');

  errEl.classList.add('hidden');
  if (submitBtn) submitBtn.disabled = true;

  try {
    const kidEmail = `${username}@${KID_EMAIL_DOMAIN}`;
    const { data, error } = await sb.auth.signInWithPassword({ email: kidEmail, password });

    if (error) {
      errEl.textContent = 'Username or password did not match. Ask your parent to double-check!';
      errEl.classList.remove('hidden');
      return;
    }

    if (await syncFamilyState(data.user) === false || session?.role !== 'kid') {
      await sb.auth.signOut();
      errEl.textContent = 'Login accepted, but the child profile could not load. Ask your parent to check the family list.';
      errEl.classList.remove('hidden');
      return;
    }

    subscribeToFamilyRealtime();
    const kid = appData.kids.find((k) => k.id === session.userId);
    showToast(`Welcome to Kid Zone, ${kid ? kid.name : username}!`);
    renderApp();
  } finally {
    if (submitBtn) submitBtn.disabled = false;
  }
}

async function logout() {
  ++refreshVersion;
  foregroundSync = refreshQueued = false;
  clearTimeout(refreshTimer);
  refreshTimer = null;
  session = null;
  if (realtimeChannel) {
    sb.removeChannel(realtimeChannel);
    realtimeChannel = null;
  }
  await sb.auth.signOut();
  closeModal();
  closeLightbox();
  document.getElementById('lightbox-img').removeAttribute('src');
  document.getElementById('parent-pending-tasks-list').replaceChildren();
  pendingUploadBlob = pendingUploadDataUrl = null;
  document.querySelectorAll('input[type="password"]').forEach(input => { input.value = ''; });
  appData = createEmptyData();
  renderApp();
  showToast('Signed out.');
}

// =========================================================================
// 3. PARENT ACTIONS: KID ACCOUNTS, STAR ADJUSTMENTS & DAILY CHORE RESET
// =========================================================================

function selectKidTab(kidId) {
  session.selectedKidId = kidId;
  saveSelectedKidPreference();
  renderParentDashboard();
}

function openAddKidModal() {
  const avatarBtns = KID_AVATARS.map(
    (em, idx) =>
      `<button type="button" onclick="document.getElementById('modal-kid-avatar').value='${em}'; document.querySelectorAll('.m-av-btn').forEach(b=>b.classList.remove('ring-2','ring-indigo-600','bg-indigo-50')); this.classList.add('ring-2','ring-indigo-600','bg-indigo-50');"
        class="m-av-btn w-9 h-9 rounded-xl border border-slate-200 text-lg flex items-center justify-center cursor-pointer ${idx === 0 ? 'ring-2 ring-indigo-600 bg-indigo-50' : ''}">${em}</button>`
  ).join('');

  openModal(
    'Create Kid Account',
    `<form onsubmit="handleCreateKid(event)" class="space-y-4">
      <div>
        <label class="block text-xs font-bold text-slate-600 mb-1">Choose Avatar</label>
        <div class="flex gap-1.5">${avatarBtns}</div>
        <input type="hidden" id="modal-kid-avatar" value="${KID_AVATARS[0]}" />
      </div>
      <div>
        <label class="block text-xs font-bold text-slate-600 mb-1">Child's Name</label>
        <input id="modal-kid-name" type="text" required placeholder="e.g., Maya" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm" />
      </div>
      <div class="grid grid-cols-2 gap-3">
        <div>
          <label class="block text-xs font-bold text-slate-600 mb-1">Username</label>
          <input id="modal-kid-username" type="text" required placeholder="e.g., maya" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm" />
        </div>
        <div>
          <label class="block text-xs font-bold text-slate-600 mb-1">Password (min 6 chars)</label>
          <input id="modal-kid-password" type="password" autocomplete="new-password" required minlength="6" placeholder="e.g., maya123" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm" />
        </div>
      </div>
      <div>
        <label class="block text-xs font-bold text-slate-600 mb-1">Starting Star Balance ⭐</label>
        <input id="modal-kid-stars" type="number" min="0" max="5000" value="0" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm font-bold" />
      </div>
      <p id="modal-kid-error" class="hidden text-xs text-rose-600 font-semibold"></p>
      <div class="flex justify-end gap-2 pt-2">
        <button type="button" onclick="closeModal()" class="px-4 py-2 rounded-xl text-sm font-semibold text-slate-600 hover:bg-slate-100 cursor-pointer">Cancel</button>
        <button type="submit" class="px-5 py-2 rounded-xl text-sm font-bold bg-indigo-600 hover:bg-indigo-700 text-white cursor-pointer">Create Account</button>
      </div>
    </form>`
  );
}

async function handleCreateKid(event) {
  event.preventDefault();
  const name = document.getElementById('modal-kid-name').value.trim();
  const username = document.getElementById('modal-kid-username').value.trim().toLowerCase();
  const password = document.getElementById('modal-kid-password').value;
  const avatar = document.getElementById('modal-kid-avatar').value || '🦊';
  const starBalance = Math.max(0, parseInt(document.getElementById('modal-kid-stars').value, 10) || 0);
  const errEl = document.getElementById('modal-kid-error');
  const submitBtn = event.target.querySelector('button[type="submit"]');

  if (/\s/.test(username)) {
    errEl.textContent = 'Username cannot contain spaces.';
    errEl.classList.remove('hidden');
    return;
  }
  if (appData.kids.some((k) => k.username.toLowerCase() === username)) {
    errEl.textContent = `Username "${username}" is already in use.`;
    errEl.classList.remove('hidden');
    return;
  }

  errEl.classList.add('hidden');
  if (submitBtn) submitBtn.disabled = true;

  try {
    const created = await manageKid({ name, username, password, avatar, starBalance });
    const { data: { user } } = await sb.auth.getUser();
    if (!user || await syncFamilyState(user) === false ||
        !appData.kids.some(k => k.id === created.id && k.parentId === user.id && k.username === username)) {
      throw new Error('Could not verify the child profile. The username may already be registered. Refresh the family list before trying again.');
    }
    session.selectedKidId = created.id;
    saveSelectedKidPreference();
    closeModal();
    renderParentDashboard();
    showToast(`Created account for ${name}!`);
  } catch (error) {
    errEl.textContent = error.message || 'Could not finish creating the kid profile.';
    errEl.classList.remove('hidden');
  } finally {
    if (submitBtn) submitBtn.disabled = false;
  }
}

function openEditCurrentKidModal() {
  const kid = appData.kids.find((k) => k.id === session.selectedKidId);
  if (!kid) return;

  const opts = KID_AVATARS.map(
    (em) => `<option value="${em}" ${kid.avatar === em ? 'selected' : ''}>${em}</option>`
  ).join('');

  openModal(
    `Edit ${kid.name}'s Profile`,
    `<form onsubmit="handleUpdateKid(event, '${kid.id}')" class="space-y-4">
      <div class="grid grid-cols-4 gap-3">
        <div>
          <label class="block text-xs font-bold text-slate-600 mb-1">Avatar</label>
          <select id="edit-kid-av" class="w-full px-2.5 py-2.5 rounded-xl border border-slate-300 text-lg bg-white">${opts}</select>
        </div>
        <div class="col-span-3">
          <label class="block text-xs font-bold text-slate-600 mb-1">Name</label>
          <input id="edit-kid-nm" type="text" required value="${escapeHtml(kid.name)}" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm" />
        </div>
      </div>
      <div class="grid grid-cols-2 gap-3">
        <div>
          <label class="block text-xs font-bold text-slate-600 mb-1">Username</label>
          <input id="edit-kid-un" type="text" readonly value="${escapeHtml(kid.username)}" title="Username is fixed after creation" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-slate-100 text-slate-500 text-sm" />
        </div>
        <div>
          <label class="block text-xs font-bold text-slate-600 mb-1">New password (optional)</label>
          <input id="edit-kid-pw" type="password" autocomplete="new-password" minlength="6" placeholder="Leave unchanged" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-slate-100 text-slate-500 text-sm" />
        </div>
      </div>
      <p id="edit-kid-err" class="hidden text-xs text-rose-600 font-semibold"></p>
      <div class="flex items-center justify-between pt-2">
        <button type="button" onclick="openDeleteKidConfirmation('${kid.id}')" class="text-xs font-bold text-rose-600 hover:underline cursor-pointer">Delete Child</button>
        <div class="flex gap-2">
          <button type="button" onclick="closeModal()" class="px-4 py-2 rounded-xl text-sm font-semibold text-slate-600 hover:bg-slate-100 cursor-pointer">Cancel</button>
          <button type="submit" class="px-4 py-2 rounded-xl text-sm font-bold bg-indigo-600 text-white cursor-pointer">Save</button>
        </div>
      </div>
    </form>`
  );
}

async function handleUpdateKid(event, kidId) {
  event.preventDefault();
  const kid = appData.kids.find((k) => k.id === kidId);
  if (!kid) return;

  const name = document.getElementById('edit-kid-nm').value.trim();
  const avatar = document.getElementById('edit-kid-av').value;
  const password = document.getElementById('edit-kid-pw').value;
  const errEl = document.getElementById('edit-kid-err');

  const { error } = await sb
    .from('profiles')
    .update({ display_name: name, avatar })
    .eq('id', kidId);

  if (error) {
    errEl.textContent = error.message;
    errEl.classList.remove('hidden');
    return;
  }

  if (password) {
    try {
      await manageKid({ kidId, password });
    } catch (error) {
      errEl.textContent = 'Profile saved. Password reset failed. ' + error.message;
      errEl.classList.remove('hidden');
      return;
    }
  }
  kid.name = name;
  kid.avatar = avatar;
  closeModal();
  renderParentDashboard();
  showToast('Updated profile!');
}

function openDeleteKidConfirmation(kidId) {
  const kid = appData.kids.find((k) => k.id === kidId);
  if (!kid) return;

  openModal(
    'Delete Kid?',
    `<div class="space-y-4">
      <p class="text-sm text-slate-700">
        Delete <strong>${escapeHtml(kid.name)}</strong>? This also removes their chores and reward claims.
      </p>
      <div class="flex justify-end gap-2">
        <button type="button" onclick="closeModal()" class="px-4 py-2 rounded-xl text-sm font-semibold text-slate-600 hover:bg-slate-100 cursor-pointer">Cancel</button>
        <button type="button" onclick="deleteKidProfile('${kid.id}')" class="px-4 py-2 rounded-xl text-sm font-bold bg-rose-600 hover:bg-rose-700 text-white cursor-pointer">Delete Kid</button>
      </div>
    </div>`
  );
}

async function deleteKidProfile(kidId) {
  const { error } = await sb.from('profiles').delete().eq('id', kidId);
  if (error) {
    showToast(`Failed to delete kid: ${error.message}`);
    return;
  }

  appData.kids = appData.kids.filter((k) => k.id !== kidId);
  appData.tasks = appData.tasks.filter((t) => t.kidId !== kidId);
  appData.claimedRewards = appData.claimedRewards.filter((c) => c.kidId !== kidId);
  const remaining = appData.kids.filter((k) => k.parentId === session.userId);
  session.selectedKidId = remaining.length > 0 ? remaining[0].id : null;
  saveSelectedKidPreference();
  closeModal();
  renderParentDashboard();
  showToast('Removed kid profile.');
}

async function manageKid(body) {
  const { data, error } = await sb.functions.invoke('manage-kid', { body });
  if (error || !data?.id) {
    const detail = await error?.context?.json?.().catch(() => null);
    throw new Error(detail?.error || data?.error || 'Account request failed. Refresh to check before retrying.');
  }
  return data;
}

function copyCurrentKidCredentials() {
  const kid = appData.kids.find((k) => k.id === session.selectedKidId);
  if (!kid) return;
  const text = kid.username;
  const ta = document.createElement('textarea');
  ta.value = text;
  document.body.appendChild(ta);
  ta.select();
  try {
    document.execCommand('copy');
    showToast('Copied kid username!');
  } catch (e) {
    showToast('Unable to copy.');
  }
  document.body.removeChild(ta);
}

async function adjustKidStars(delta) {
  const kid = appData.kids.find((k) => k.id === session.selectedKidId);
  if (!kid) return;
  await walletAction('adjust', kid.id, { p_amount: delta }, 'Star balance updated.');
}

// Read back committed state instead of guessing the balance after concurrent changes.
const walletRequests = new Set();
async function walletAction(action, id, args, message) {
  const key = action + ':' + id;
  if (walletRequests.has(key)) return false;
  walletRequests.add(key);
  try {
    const { error } = await sb.rpc('family_wallet', { p_action: action, p_id: id, ...args });
    if (error) {
      showToast(error.message);
      await handleLiveChange();
      return false;
    }
    if (!await handleLiveChange()) {
      showToast('Change saved. Reload to see your updated balance.');
      return false;
    }
    showToast(message);
    return true;
  } catch {
    showToast('Could not confirm the result. Refresh before trying again.');
    return false;
  } finally {
    walletRequests.delete(key);
  }
}

// =========================================================================
// 4. PARENT ACTIONS: CHORE CREATOR, VERIFICATION QUEUE & REWARD STORE
// =========================================================================

function selectTaskRole(role) {
  document.getElementById('new-task-role').value = role;
  const mandCard = document.getElementById('role-card-mandatory');
  const bonusCard = document.getElementById('role-card-bonus');
  const starBox = document.getElementById('star-reward-box');
  const starInput = document.getElementById('new-task-stars');
  const starHint = document.getElementById('star-reward-hint');
  const quickBtns = document.querySelectorAll('.star-quick-btn');

  if (role === 'mandatory') {
    mandCard.className = 'text-left p-3.5 rounded-2xl border-2 border-indigo-600 bg-indigo-50/60 transition cursor-pointer';
    bonusCard.className = 'text-left p-3.5 rounded-2xl border-2 border-slate-200 bg-white hover:border-amber-300 transition cursor-pointer';
    starBox.classList.add('opacity-60');
    starInput.value = '0';
    starInput.disabled = true;
    starInput.classList.add('bg-slate-100');
    starHint.textContent = 'Locked at 0 ⭐ for Mandatory Gatekeeper duties';
    quickBtns.forEach((b) => (b.disabled = true));
  } else {
    bonusCard.className = 'text-left p-3.5 rounded-2xl border-2 border-amber-500 bg-amber-50/60 transition cursor-pointer';
    mandCard.className = 'text-left p-3.5 rounded-2xl border-2 border-slate-200 bg-white hover:border-indigo-300 transition cursor-pointer';
    starBox.classList.remove('opacity-60');
    starInput.disabled = false;
    starInput.classList.remove('bg-slate-100');
    if (parseInt(starInput.value, 10) <= 0) {
      starInput.value = '20';
    }
    starHint.textContent = 'Stars earned when this Bonus chore is verified';
    quickBtns.forEach((b) => (b.disabled = false));
  }
}

function setTaskStarQuick(val) {
  const input = document.getElementById('new-task-stars');
  if (!input.disabled) {
    input.value = String(val);
  }
}

function toggleTaskVerification(forceState) {
  const hidden = document.getElementById('new-task-requires-ver');
  const next = typeof forceState === 'boolean' ? forceState : hidden.value !== 'true';
  hidden.value = String(next);

  const btn = document.getElementById('btn-toggle-verification');
  const knob = document.getElementById('knob-toggle-verification');
  const subtext = document.getElementById('ver-toggle-subtext');
  const cards = document.getElementById('ver-method-cards');

  btn.setAttribute('aria-checked', String(next));
  if (next) {
    btn.classList.remove('bg-slate-300');
    btn.classList.add('bg-indigo-600');
    knob.classList.remove('translate-x-0');
    knob.classList.add('translate-x-5');
    subtext.textContent = 'ON — Parent verification required before credit/stars are granted';
    subtext.className = 'text-xs font-semibold text-indigo-700';
    cards.classList.remove('hidden');
  } else {
    btn.classList.add('bg-slate-300');
    btn.classList.remove('bg-indigo-600');
    knob.classList.add('translate-x-0');
    knob.classList.remove('translate-x-5');
    subtext.textContent = 'OFF — Kid checks off directly (auto-verified)';
    subtext.className = 'text-xs text-slate-500';
    cards.classList.add('hidden');
  }
}

function selectTaskVerMethod(method) {
  document.getElementById('new-task-ver-method').value = method;
  const appCard = document.getElementById('ver-card-approve');
  const phoCard = document.getElementById('ver-card-photo');

  if (method === 'approve') {
    appCard.className = 'text-left p-3 rounded-xl border-2 border-indigo-600 bg-indigo-50/50 transition cursor-pointer flex items-start gap-2.5';
    phoCard.className = 'text-left p-3 rounded-xl border-2 border-slate-200 bg-white hover:border-indigo-300 transition cursor-pointer flex items-start gap-2.5';
  } else {
    phoCard.className = 'text-left p-3 rounded-xl border-2 border-indigo-600 bg-indigo-50/50 transition cursor-pointer flex items-start gap-2.5';
    appCard.className = 'text-left p-3 rounded-xl border-2 border-slate-200 bg-white hover:border-indigo-300 transition cursor-pointer flex items-start gap-2.5';
  }
}

function handleTaskTitleSmartCheck(val) {
  const lower = val.toLowerCase();
  const banner = document.getElementById('smart-keyword-banner');
  const textEl = document.getElementById('smart-keyword-text');
  smartSuggestionMethod = null;

  if (PHOTO_KEYWORDS.some((kw) => lower.includes(kw))) {
    smartSuggestionMethod = 'photo';
    textEl.innerHTML = '💡 Smart Tip: Visual chore detected — <strong>Upload Picture Proof</strong> recommended.';
    banner.classList.remove('hidden');
  } else if (APPROVE_KEYWORDS.some((kw) => lower.includes(kw))) {
    smartSuggestionMethod = 'approve';
    textEl.innerHTML = '💡 Smart Tip: Activity detected — <strong>Parent Click Approve</strong> recommended.';
    banner.classList.remove('hidden');
  } else {
    banner.classList.add('hidden');
  }
}

function applySmartKeywordSuggestion() {
  if (!smartSuggestionMethod) return;
  toggleTaskVerification(true);
  selectTaskVerMethod(smartSuggestionMethod);
  showToast(
    smartSuggestionMethod === 'photo'
      ? 'Applied: Upload Picture Proof'
      : 'Applied: Parent Click Approve'
  );
}

async function handleCreateTask(event) {
  event.preventDefault();
  const kid = appData.kids.find((k) => k.id === session.selectedKidId);
  if (!kid) return;

  const title = document.getElementById('new-task-title').value.trim();
  const category = document.getElementById('new-task-category').value;
  const role = document.getElementById('new-task-role').value;
  const rawStars = parseInt(document.getElementById('new-task-stars').value, 10) || 0;
  const stars = role === 'mandatory' ? 0 : Math.max(5, rawStars);
  const requiresVerification = document.getElementById('new-task-requires-ver').value === 'true';
  const verificationMethod = document.getElementById('new-task-ver-method').value || 'approve';

  if (!title) return;

  const { data: inserted, error } = await sb
    .from('tasks')
    .insert({
      parent_id: session.userId,
      kid_id: kid.id,
      title,
      category,
      is_mandatory: role === 'mandatory',
      stars,
      requires_verification: requiresVerification,
      verification_method: verificationMethod,
      status: 'todo',
    })
    .select()
    .single();

  if (error) {
    showToast(`Failed to add chore: ${error.message}`);
    return;
  }

  appData.tasks.push({
    id: inserted.id,
    kidId: kid.id,
    title,
    category,
    role,
    stars,
    requiresVerification,
    verificationMethod,
    status: 'todo',
    proofImage: null,
    proofNote: '',
    submittedAt: null,
    feedbackNote: '',
  });

  document.getElementById('new-task-title').value = '';
  document.getElementById('smart-keyword-banner').classList.add('hidden');
  smartSuggestionMethod = null;
  renderParentDashboard();
  showToast(`Added ${role === 'mandatory' ? 'Mandatory' : 'Bonus'} chore!`);
}

function openEditTaskModal(taskId) {
  const task = appData.tasks.find((t) => t.id === taskId);
  if (!task) return;

  const catOpts = CATEGORIES.map(
    (c) => `<option value="${c}" ${task.category === c ? 'selected' : ''}>${getCategoryDisplay(c)}</option>`
  ).join('');

  openModal(
    'Edit Chore',
    `<form onsubmit="handleUpdateTask(event, '${task.id}')" class="space-y-4">
      <div>
        <label class="block text-xs font-bold text-slate-600 mb-1">Chore Title</label>
        <input id="ed-t-title" type="text" required value="${escapeHtml(task.title)}" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm" />
      </div>
      <div class="grid grid-cols-2 gap-3">
        <div>
          <label class="block text-xs font-bold text-slate-600 mb-1">Role</label>
          <select id="ed-t-role" onchange="document.getElementById('ed-t-stars').disabled = (this.value === 'mandatory'); if(this.value==='mandatory') document.getElementById('ed-t-stars').value=0;"
            class="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-sm bg-white">
            <option value="mandatory" ${task.role === 'mandatory' ? 'selected' : ''}>🛡️ Mandatory (0 ⭐)</option>
            <option value="bonus" ${task.role === 'bonus' ? 'selected' : ''}>⭐ Bonus (+Stars)</option>
          </select>
        </div>
        <div>
          <label class="block text-xs font-bold text-slate-600 mb-1">Star Value ⭐</label>
          <input id="ed-t-stars" type="number" min="0" max="500" value="${task.stars}" ${task.role === 'mandatory' ? 'disabled' : ''}
            class="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-sm font-bold" />
        </div>
      </div>
      <div>
        <label class="block text-xs font-bold text-slate-600 mb-1">Category</label>
        <select id="ed-t-cat" class="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-sm bg-white">${catOpts}</select>
      </div>
      <div class="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 space-y-2.5">
        <label class="flex items-center justify-between cursor-pointer">
          <span class="text-sm font-bold text-slate-800">Requires Parent Verification?</span>
          <input id="ed-t-req" type="checkbox" ${task.requiresVerification ? 'checked' : ''}
            onchange="document.getElementById('ed-t-meth-box').classList.toggle('hidden', !this.checked)" class="w-5 h-5" />
        </label>
        <div id="ed-t-meth-box" class="${task.requiresVerification ? '' : 'hidden'} pt-2 border-t border-slate-200">
          <select id="ed-t-meth" class="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm bg-white">
            <option value="approve" ${task.verificationMethod === 'approve' ? 'selected' : ''}>✅ Parent Click Approve</option>
            <option value="photo" ${task.verificationMethod === 'photo' ? 'selected' : ''}>📷 Upload Picture Proof</option>
          </select>
        </div>
      </div>
      <div class="flex justify-end gap-2 pt-2">
        <button type="button" onclick="closeModal()" class="px-4 py-2 rounded-xl text-sm font-semibold text-slate-600 hover:bg-slate-100 cursor-pointer">Cancel</button>
        <button type="submit" class="px-4 py-2 rounded-xl text-sm font-bold bg-indigo-600 text-white cursor-pointer">Save Changes</button>
      </div>
    </form>`
  );
}

async function handleUpdateTask(event, taskId) {
  event.preventDefault();
  const task = appData.tasks.find((t) => t.id === taskId);
  if (!task) return;

  const title = document.getElementById('ed-t-title').value.trim();
  const role = document.getElementById('ed-t-role').value;
  const stars = role === 'mandatory' ? 0 : Math.max(5, parseInt(document.getElementById('ed-t-stars').value, 10) || 10);
  const category = document.getElementById('ed-t-cat').value;
  const requiresVerification = document.getElementById('ed-t-req').checked;
  const verificationMethod = document.getElementById('ed-t-meth').value;

  const { error } = await sb
    .from('tasks')
    .update({
      title,
      is_mandatory: role === 'mandatory',
      stars,
      category,
      requires_verification: requiresVerification,
      verification_method: verificationMethod,
    })
    .eq('id', taskId);

  if (error) {
    showToast(`Update failed: ${error.message}`);
    return;
  }

  task.title = title;
  task.role = role;
  task.stars = stars;
  task.category = category;
  task.requiresVerification = requiresVerification;
  task.verificationMethod = verificationMethod;

  closeModal();
  renderParentDashboard();
  showToast('Chore updated!');
}

async function deleteTask(taskId) {
  const { error } = await sb.from('tasks').delete().eq('id', taskId);
  if (error) {
    showToast(`Delete failed: ${error.message}`);
    return;
  }

  appData.tasks = appData.tasks.filter((t) => t.id !== taskId);
  renderParentDashboard();
  showToast('Chore deleted.');
}

// --- PENDING APPROVALS QUEUE ACTIONS ---

async function approvePendingTask(taskId) {
  await walletAction('approve', taskId, {}, 'Chore approved!');
}

function toggleInlineRejectBox(taskId) {
  const box = document.getElementById(`reject-inline-${taskId}`);
  if (box) {
    box.classList.toggle('hidden');
  }
}

async function submitRejectTask(taskId) {
  const task = appData.tasks.find((t) => t.id === taskId);
  if (!task) return;

  const input = document.getElementById(`reject-note-${taskId}`);
  const note = (input ? input.value.trim() : '') || 'Please double-check and try again!';

  const { error } = await sb
    .from('tasks')
    .update({
      status: 'rejected',
      photo_url: null,
      proof_note: '',
      submitted_at: null,
      feedback: note,
    })
    .eq('id', taskId);

  if (error) {
    showToast(`Could not send back: ${error.message}`);
    return;
  }

  task.status = 'rejected';
  task.proofImage = null;
  task.proofNote = '';
  task.submittedAt = null;
  task.feedbackNote = note;

  renderParentDashboard();
  showToast('Sent back for redo with feedback.');
}

// --- REWARD STORE & CLAIMED REWARDS QUEUE ACTIONS ---

function gateOptions(selected = []) {
  return `<legend class="text-xs font-bold text-slate-700">Gatekeeper categories</legend>
    <p class="mt-1 mb-2 text-xs text-slate-600">Choose one or more. Kids must finish every selected category. Assign at least one Must-Do in each.</p>
    <div class="grid sm:grid-cols-2 gap-2" onchange="syncGateOptions(event.target)">
      ${['', ...CATEGORIES].map(category => `
        <label class="flex items-center gap-2 p-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold cursor-pointer has-[:checked]:border-indigo-400 has-[:checked]:bg-indigo-50 ${category ? '' : 'sm:col-span-2'}">
          <input type="checkbox" class="h-4 w-4 accent-indigo-600" value="${category}"
            ${(category ? selected.includes(category) : !selected.length) ? 'checked' : ''}>
          ${category ? getCategoryDisplay(category) : 'All categories (all assigned Must-Dos)'}
        </label>`).join('')}
    </div>`;
}

function syncGateOptions(input) {
  const [all, ...choices] = input.parentElement.parentElement.querySelectorAll('input');
  if (input === all && all.checked) choices.forEach(choice => choice.checked = false);
  all.checked = !choices.some(choice => choice.checked);
}

function selectedGates(id) {
  return [...document.getElementById(id).querySelectorAll('input:checked')]
    .map(input => input.value).filter(Boolean);
}

function rewardGate(reward, kidId) {
  const categories = reward.gateCategories || [];
  const tasks = appData.tasks.filter(t => t.kidId === kidId && t.role === 'mandatory');
  const groups = categories.length
    ? categories.map(category => categoryGate(category, tasks.filter(t => t.category === category)))
    : [categoryGate('', tasks)];
  const remaining = groups.filter(group => !group.unlocked);
  return {
    groups,
    label: groups.map(group => group.label).join(' + '),
    unlocked: !remaining.length,
    lockReason: remaining.some(group => group.missing) ? 'Waiting for a quest' :
      remaining.some(group => group.todo) ? 'Finish Must-Dos First' : 'Waiting for approval',
  };
}

function categoryGate(category, tasks) {
  const verified = tasks.filter(t => t.status === 'verified').length;
  const pending = tasks.filter(t => t.status === 'pending').length;
  const missing = Boolean(category && !tasks.length);
  const label = category ? getCategoryDisplay(category) : 'All categories';
  const unlocked = !missing && verified === tasks.length;
  const progress = missing ? 'Ask a parent to add a Must-Do quest here.' :
    !tasks.length ? 'No Must-Dos required' :
    `${verified} of ${tasks.length} Must-Dos verified` +
    (pending ? ` · ${pending} awaiting approval` : '');
  return { label, unlocked, progress, missing, todo: verified + pending < tasks.length };
}

async function handleCreateReward(event) {
  event.preventDefault();
  const gateCategories = selectedGates('new-reward-gate');
  const icon = document.getElementById('new-reward-icon').value || '🎁';
  const title = document.getElementById('new-reward-title').value.trim();
  const cost = Math.max(5, parseInt(document.getElementById('new-reward-cost').value, 10) || 25);
  const description = document.getElementById('new-reward-desc').value.trim();

  if (!title) return;

  const { data: inserted, error } = await sb
    .from('rewards')
    .insert({
      parent_id: session.userId,
      title,
      icon,
      cost,
      description,
      ...(gateCategories.length && { gate_categories: gateCategories }),
    })
    .select()
    .single();

  if (error) {
    showToast(`Could not add reward: ${error.message}`);
    return;
  }

  appData.rewards = appData.rewards.filter(r => r.id !== inserted.id);
  appData.rewards.push({
    gateCategories,
    id: inserted.id,
    parentId: session.userId,
    title,
    icon,
    cost,
    description,
  });

  document.getElementById('new-reward-title').value = '';
  document.getElementById('new-reward-gate').innerHTML = gateOptions();
  document.getElementById('new-reward-desc').value = '';
  renderParentDashboard();
  showToast(`Added "${title}" (${cost} ⭐) to Reward Store!`);
}

function openEditRewardModal(rewardId) {
  const rew = appData.rewards.find((r) => r.id === rewardId);
  if (!rew) return;

  const iconOpts = REWARD_ICONS.map(
    (ic) => `<option value="${ic}" ${rew.icon === ic ? 'selected' : ''}>${ic}</option>`
  ).join('');

  openModal(
    'Edit Store Reward',
    `<form onsubmit="handleUpdateReward(event, '${rew.id}')" class="space-y-4">
      <div class="grid grid-cols-4 gap-3">
        <div>
          <label class="block text-xs font-bold text-slate-600 mb-1">Icon</label>
          <select id="ed-r-icon" class="w-full px-2.5 py-2.5 rounded-xl border border-slate-300 text-lg bg-white">${iconOpts}</select>
        </div>
        <div class="col-span-3">
          <label class="block text-xs font-bold text-slate-600 mb-1">Reward Title</label>
          <input id="ed-r-title" type="text" required value="${escapeHtml(rew.title)}" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm" />
        </div>
      </div>
      <div>
        <label class="block text-xs font-bold text-slate-600 mb-1">Star Cost ⭐</label>
        <input id="ed-r-cost" type="number" min="5" max="1000" required value="${rew.cost}" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm font-bold" />
      </div>
      <fieldset id="ed-r-gate">${gateOptions(rew.gateCategories)}</fieldset>
      <div>
        <label class="block text-xs font-bold text-slate-600 mb-1">Description</label>
        <input id="ed-r-desc" type="text" value="${escapeHtml(rew.description || '')}" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm" />
      </div>
      <div class="flex justify-end gap-2 pt-2">
        <button type="button" onclick="closeModal()" class="px-4 py-2 rounded-xl text-sm font-semibold text-slate-600 hover:bg-slate-100 cursor-pointer">Cancel</button>
        <button type="submit" class="px-4 py-2 rounded-xl text-sm font-bold bg-amber-500 text-white cursor-pointer">Save Reward</button>
      </div>
    </form>`
  );
}

async function handleUpdateReward(event, rewardId) {
  event.preventDefault();
  const rew = appData.rewards.find((r) => r.id === rewardId);
  if (!rew) return;

  const icon = document.getElementById('ed-r-icon').value;
  const gateCategories = selectedGates('ed-r-gate');
  const title = document.getElementById('ed-r-title').value.trim();
  const cost = Math.max(5, parseInt(document.getElementById('ed-r-cost').value, 10) || 25);
  const description = document.getElementById('ed-r-desc').value.trim();

  const { error } = await sb
    .from('rewards')
    .update({ icon, title, cost, description,
      ...((gateCategories.length || rew.gateCategories?.length) && { gate_categories: gateCategories }) })
    .eq('id', rewardId);

  if (error) {
    showToast(`Update failed: ${error.message}`);
    return;
  }

  rew.icon = icon;
  rew.title = title;
  rew.cost = cost;
  rew.description = description;
  rew.gateCategories = gateCategories;

  closeModal();
  renderParentDashboard();
  showToast('Reward updated!');
}

async function deleteReward(rewardId) {
  const { error } = await sb.from('rewards').delete().eq('id', rewardId);
  if (error) {
    showToast(`Delete failed: ${error.message}`);
    return;
  }

  appData.rewards = appData.rewards.filter((r) => r.id !== rewardId);
  renderParentDashboard();
  showToast('Reward removed from store.');
}

async function fulfillClaimedReward(claimId) {
  await walletAction('fulfill', claimId, {}, 'Reward fulfilled!');
}

async function refundClaimedReward(claimId) {
  await walletAction('refund', claimId, {}, 'Stars refunded!');
}

// =========================================================================
// 5. KID ACTIONS: CHORE COMPLETION, PHOTO PROOF UPLOAD & REWARD REDEMPTION
// =========================================================================

async function handleKidChoreAction(taskId) {
  const task = appData.tasks.find((t) => t.id === taskId);
  if (!task) return;
  const kid = appData.kids.find((k) => k.id === task.kidId);
  if (!kid) return;

  if (task.status === 'verified') {
    showToast('⭐ Already verified!');
    return;
  }

  if (task.status === 'pending') {
    openKidPendingModal(task);
    return;
  }

  const lockedRewards = appData.rewards.filter(r => r.parentId === kid.parentId && !rewardGate(r, kid.id).unlocked);

  // Case 1: Auto-Verified (requiresVerification === false)
  if (!task.requiresVerification) {
    if (!await walletAction('complete', task.id, {}, 'Chore completed!')) return;
    const unlocked = lockedRewards.filter(r => rewardGate(r, kid.id).unlocked);
    if (unlocked.length) {
      launchConfetti();
      showToast(unlocked.length === 1 ? '🔓 One reward unlocked!' : `🔓 ${unlocked.length} rewards unlocked!`);
    }
    return;
  }

  // Case 2: Requires Parent Click Approve
  if (task.verificationMethod === 'approve') {
    const submittedAt = new Date().toISOString();
    const { error } = await sb
      .from('tasks')
      .update({ status: 'pending', submitted_at: submittedAt, feedback: '' })
      .eq('id', task.id);

    if (error) {
      showToast(`Submission failed: ${error.message}`);
      return;
    }

    task.status = 'pending';
    task.submittedAt = formatLocalTimestamp(submittedAt);
    task.feedbackNote = '';
    renderKidDashboard();
    showToast('👍 Sent to your parent for approval!');
    return;
  }

  // Case 3: Requires Photo Proof Upload
  if (task.verificationMethod === 'photo') {
    openKidPhotoModal(task);
  }
}

function openKidPendingModal(task) {
  const imgHtml =
    task.verificationMethod === 'photo' && task.proofImage
      ? `<div class="rounded-2xl overflow-hidden border border-slate-200 bg-slate-900">
           <img src="${task.proofImage}" alt="Submitted proof" class="w-full max-h-52 object-contain mx-auto" />
         </div>`
      : '';

  openModal(
    'Waiting for Parent Approval',
    `<div class="space-y-4" data-pending-task="${task.id}">
      <div class="p-3.5 rounded-2xl bg-amber-50 border border-amber-200 text-amber-950 text-sm">
        ⏳ You submitted <strong>"${escapeHtml(task.title)}"</strong>${task.submittedAt ? ` (${task.submittedAt})` : ''}. Your parent will review it soon!
      </div>
      ${imgHtml}
      <div class="flex justify-between items-center pt-2">
        <button type="button" onclick="cancelKidSubmission('${task.id}')"
          class="px-3.5 py-2 rounded-xl text-xs font-bold text-rose-600 hover:bg-rose-50 border border-rose-200 cursor-pointer">
          Cancel Submission
        </button>
        <button type="button" onclick="closeModal()"
          class="px-4 py-2 rounded-xl text-sm font-bold bg-slate-900 text-white cursor-pointer">
          Close
        </button>
      </div>
    </div>`
  );
}

async function cancelKidSubmission(taskId) {
  const task = appData.tasks.find((t) => t.id === taskId);
  if (!task) return;

  const { error } = await sb
    .from('tasks')
    .update({
      status: 'todo',
      photo_url: null,
      proof_note: '',
      submitted_at: null,
    })
    .eq('id', taskId);

  if (error) {
    showToast(`Could not cancel: ${error.message}`);
    return;
  }

  task.status = 'todo';
  task.proofImage = null;
  task.proofNote = '';
  task.submittedAt = null;
  closeModal();
  renderKidDashboard();
  showToast('Submission cancelled.');
}

function openKidPhotoModal(task) {
  pendingUploadDataUrl = null;
  pendingUploadBlob = null;

  openModal(
    '📷 Upload Photo Proof',
    `<form onsubmit="submitKidPhotoProof(event, '${task.id}')" class="space-y-4">
      <div class="p-3 rounded-2xl bg-indigo-50 border border-indigo-100">
        <span class="text-[11px] font-bold uppercase tracking-wider text-indigo-600">
          ${task.role === 'mandatory' ? '🛡️ Must-Do Gatekeeper' : `⭐ Bonus (+${task.stars} ⭐)`}
        </span>
        <p class="text-sm font-bold text-slate-900 mt-0.5">${escapeHtml(task.title)}</p>
      </div>

      <div id="kid-upload-preview" class="rounded-2xl border-2 border-dashed border-slate-300 bg-slate-50 p-5 text-center space-y-1.5">
        <div class="text-3xl">📸</div>
        <p class="text-sm font-bold text-slate-700">Snap a photo or choose an image</p>
        <p class="text-xs text-slate-500">Show your parent that this chore is complete!</p>
      </div>

      <div class="grid grid-cols-1 gap-2.5">
        <label class="py-2.5 px-3.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold text-center cursor-pointer shadow-sm transition">
          📁 Choose / Snap Photo
          <input type="file" accept="image/*" capture="environment" onchange="handleKidImageFile(event)" class="hidden" />
        </label>
      </div>

      <div>
        <label class="block text-xs font-bold text-slate-600 mb-1" for="kid-upload-note">Note for Parent (Optional)</label>
        <input id="kid-upload-note" type="text" placeholder="e.g., All clean and shiny!"
          class="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm" />
      </div>

      <p id="kid-upload-error" class="hidden text-xs font-bold text-rose-600 bg-rose-50 border border-rose-200 rounded-xl px-3 py-2"></p>

      <div class="flex justify-end gap-2 pt-2">
        <button type="button" onclick="closeModal()" class="px-4 py-2 rounded-xl text-sm font-semibold text-slate-600 hover:bg-slate-100 cursor-pointer">Cancel</button>
        <button type="submit" id="kid-submit-proof-btn" class="px-5 py-2.5 rounded-xl text-sm font-bold bg-emerald-600 hover:bg-emerald-700 text-white shadow-sm cursor-pointer">
          Submit Proof 🚀
        </button>
      </div>
    </form>`
  );
}

function handleKidImageFile(event) {
  const file = event.target.files && event.target.files[0];
  if (!file) return;

  const reader = new FileReader();
  reader.onload = function (e) {
    const img = new Image();
    img.onload = function () {
      const maxDim = 640;
      let w = img.width;
      let h = img.height;
      if (w > maxDim || h > maxDim) {
        if (w > h) {
          h = Math.round((h * maxDim) / w);
          w = maxDim;
        } else {
          w = Math.round((w * maxDim) / h);
          h = maxDim;
        }
      }
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      canvas.getContext('2d').drawImage(img, 0, 0, w, h);
      pendingUploadDataUrl = canvas.toDataURL('image/jpeg', 0.72);
      canvas.toBlob(
        (blob) => {
          pendingUploadBlob = blob;
        },
        'image/jpeg',
        0.72
      );
      showKidUploadPreview(pendingUploadDataUrl);
    };
    img.src = e.target.result;
  };
  reader.readAsDataURL(file);
}

function showKidUploadPreview(dataUrl) {
  document.getElementById('kid-upload-error').classList.add('hidden');
  const box = document.getElementById('kid-upload-preview');
  box.className = 'rounded-2xl overflow-hidden border-2 border-emerald-400 bg-slate-900 relative';
  box.innerHTML = `
    <img src="${dataUrl}" alt="Proof preview" class="w-full max-h-52 object-contain mx-auto" />
    <span class="absolute top-2 right-2 bg-emerald-600 text-white text-[11px] font-bold px-2.5 py-1 rounded-full shadow">✓ Ready</span>
  `;
}

async function submitKidPhotoProof(event, taskId) {
  event.preventDefault();
  const errEl = document.getElementById('kid-upload-error');
  const submitBtn = document.getElementById('kid-submit-proof-btn');

  if (!pendingUploadBlob) {
    errEl.textContent = 'Please select a photo before submitting proof.';
    errEl.classList.remove('hidden');
    return;
  }

  const task = appData.tasks.find((t) => t.id === taskId);
  if (!task) return;

  if (submitBtn) {
    submitBtn.disabled = true;
    submitBtn.textContent = 'Uploading...';
  }

  try {
    const filePath = `${session.userId}/${task.id}-${Date.now()}.jpg`;
    const { error: uploadError } = await sb.storage
      .from('chore-proofs')
      .upload(filePath, pendingUploadBlob, { contentType: 'image/jpeg', upsert: false });

    if (uploadError) {
      errEl.textContent = `Upload failed: ${uploadError.message}`;
      errEl.classList.remove('hidden');
      return;
    }

    const proofNote = document.getElementById('kid-upload-note').value.trim();
    const submittedAt = new Date().toISOString();

    const { error: updateError } = await sb
      .from('tasks')
      .update({
        status: 'pending',
        photo_url: filePath,
        proof_note: proofNote,
        submitted_at: submittedAt,
        feedback: '',
      })
      .eq('id', task.id).select('id').single();

    if (updateError) {
      await sb.storage.from('chore-proofs').remove([filePath]);
      errEl.textContent = `Save failed: ${updateError.message}`;
      errEl.classList.remove('hidden');
      return;
    }

    task.status = 'pending';
    task.proofImage = pendingUploadDataUrl;
    task.proofNote = proofNote;
    task.submittedAt = formatLocalTimestamp(submittedAt);
    task.feedbackNote = '';

    pendingUploadDataUrl = null;
    pendingUploadBlob = null;
    closeModal();
    renderKidDashboard();
    showToast('📷 Photo proof sent to your parent!');
  } finally {
    if (submitBtn) {
      submitBtn.disabled = false;
      submitBtn.textContent = 'Submit Proof 🚀';
    }
  }
}

/**
 * Opens a confirmation before redeeming an unlocked, affordable Reward Store item.
 */
async function redeemStoreReward(rewardId) {
  const kid = appData.kids.find((k) => k.id === session.userId);
  const reward = appData.rewards.find((r) => r.id === rewardId);
  if (!kid || !reward) return;

  const gate = rewardGate(reward, kid.id);
  if (!gate.unlocked) {
    const next = gate.groups.find(group => !group.unlocked);
    showToast('🔒 ' + next.label + ' · ' + next.progress);
    return;
  }

  if ((kid.starBalance || 0) < reward.cost) {
    showToast(`You need ${reward.cost - kid.starBalance} more ⭐ for ${reward.title}.`);
    return;
  }

  openModal('Confirm Redemption', `
    <div class="space-y-5">
      <div class="text-center rounded-2xl bg-amber-50 border border-amber-200 p-5">
        <div class="text-4xl mb-2">${escapeHtml(reward.icon)}</div>
        <h4 class="font-display text-xl font-bold text-slate-900">${escapeHtml(reward.title)}</h4>
        <p class="mt-2 text-sm text-slate-600">Redeem this reward for <strong class="text-amber-700">${reward.cost} ⭐</strong>?</p>
      </div>
      <p class="text-sm text-slate-600 text-center">Your balance will be <strong>${kid.starBalance - reward.cost} ⭐</strong> after redeeming.</p>
      <div class="grid grid-cols-2 gap-3">
        <button type="button" onclick="closeModal()"
          class="py-3 px-4 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-sm font-bold cursor-pointer">
          Not now
        </button>
        <button type="button" onclick="confirmRewardRedemption('${reward.id}', ${reward.cost})"
          class="py-3 px-4 rounded-xl bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-600 hover:to-orange-600 text-white text-sm font-bold cursor-pointer">
          Confirm redeem
        </button>
      </div>
    </div>
  `);
}

async function confirmRewardRedemption(rewardId, confirmedCost) {
  const kid = appData.kids.find((k) => k.id === session.userId);
  const reward = appData.rewards.find((r) => r.id === rewardId);
  if (!kid || !reward) {
    closeModal();
    showToast('This reward is no longer available. Refresh and try again.');
    return;
  }

  const gate = rewardGate(reward, kid.id);
  if (confirmedCost !== reward.cost || !gate.unlocked || (kid.starBalance || 0) < reward.cost) {
    closeModal();
    showToast('Your reward or star balance changed. Check the Reward Store and try again.');
    await handleLiveChange();
    return;
  }

  const previousClaimIds = new Set(appData.claimedRewards.map((claim) => claim.id));
  closeModal();
  if (await walletAction('redeem', rewardId, {
    p_amount: reward.cost, p_expected: kid.starBalance
  }, 'Reward redeemed!')) {
    if (session?.userId !== kid.id) return;
    launchConfetti();
    const newClaim = appData.claimedRewards.find(
      (claim) => claim.kidId === kid.id && !previousClaimIds.has(claim.id) &&
        claim.rewardTitle === reward.title && claim.cost === reward.cost && claim.status === 'claimed'
    );
    if (newClaim) {
      openRewardVoucher(newClaim.id);
    } else {
      showToast('Reward redeemed. Check My Vouchers for your ticket.');
    }
  }
}

// =========================================================================
// 6. UI RENDERING (MASTER ROUTER, PARENT HUB, KID DASHBOARD)
// =========================================================================

function renderApp() {
  const landing = document.getElementById('view-landing');
  const parent = document.getElementById('view-parent');
  const kid = document.getElementById('view-kid');

  landing.classList.add('hidden');
  parent.classList.add('hidden');
  kid.classList.add('hidden');

  if (!session) {
    landing.classList.remove('hidden');
    return;
  }

  if (session.role === 'parent') {
    if (!appData.parents.some((p) => p.id === session.userId)) {
      logout();
      return;
    }
    parent.classList.remove('hidden');
    renderParentDashboard();
  } else if (session.role === 'kid') {
    if (!appData.kids.some((k) => k.id === session.userId)) {
      logout();
      return;
    }
    kid.classList.remove('hidden');
    renderKidDashboard();
  }
}

function renderParentDashboard() {
  const parent = appData.parents.find((p) => p.id === session.userId);
  if (!parent) return;

  document.getElementById('parent-header-name').textContent = `${parent.name}${parent.email ? ` • ${parent.email}` : ''}`;

  const myKids = appData.kids.filter((k) => k.parentId === parent.id);
  const myKidIds = myKids.map((k) => k.id);

  // Global Pending Tasks & Claimed Rewards across all kids belonging to this parent
  const allPendingTasks = appData.tasks.filter(
    (t) => myKidIds.includes(t.kidId) && t.status === 'pending'
  );
  const allActiveClaims = appData.claimedRewards.filter(
    (c) => myKidIds.includes(c.kidId) && c.status === 'claimed'
  );

  // Update Header Notification Pills
  const navAppBadge = document.getElementById('nav-badge-approvals');
  const navClaimBadge = document.getElementById('nav-badge-claims');
  if (allPendingTasks.length > 0) {
    navAppBadge.classList.remove('hidden');
    document.getElementById('nav-count-approvals').textContent = String(allPendingTasks.length);
  } else {
    navAppBadge.classList.add('hidden');
  }
  if (allActiveClaims.length > 0) {
    navClaimBadge.classList.remove('hidden');
    document.getElementById('nav-count-claims').textContent = String(allActiveClaims.length);
  } else {
    navClaimBadge.classList.add('hidden');
  }

  // Render Action Queues Section
  renderParentActionQueues(allPendingTasks, allActiveClaims);

  // Render Kid Switcher Tabs in Top Bar
  const switcherEl = document.getElementById('parent-kid-switcher-tabs');
  switcherEl.innerHTML = myKids
    .map((k) => {
      const active = k.id === session.selectedKidId;
      return `
        <button type="button" onclick="selectKidTab('${k.id}')"
          class="px-3.5 py-2 rounded-xl text-xs font-bold transition flex items-center gap-1.5 cursor-pointer ${
            active
              ? 'bg-indigo-600 text-white shadow-sm'
              : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
          }">
          <span>${k.avatar}</span>
          <span>${escapeHtml(k.name)}</span>
          <span class="px-1.5 py-0.5 rounded-full text-[10px] ${active ? 'bg-indigo-500 text-white' : 'bg-amber-100 text-amber-800'}">
            ${k.starBalance} ⭐
          </span>
        </button>
      `;
    })
    .join('');

  const emptyEl = document.getElementById('parent-no-kids-empty');
  const workspaceEl = document.getElementById('parent-kid-workspace');

  if (myKids.length === 0) {
    emptyEl.classList.remove('hidden');
    workspaceEl.classList.add('hidden');
    return;
  }

  emptyEl.classList.add('hidden');
  workspaceEl.classList.remove('hidden');

  if (!myKids.some((k) => k.id === session.selectedKidId)) {
    session.selectedKidId = myKids[0].id;
    saveSelectedKidPreference();
  }

  const kid = myKids.find((k) => k.id === session.selectedKidId);
  if (!kid) return;

  const kidTasks = appData.tasks.filter((t) => t.kidId === kid.id);
  const mandatoryTasks = sortTasksByCategory(kidTasks.filter((t) => t.role === 'mandatory'));
  const bonusTasks = sortTasksByCategory(kidTasks.filter((t) => t.role === 'bonus'));
  const unverifiedMandatory = mandatoryTasks.filter((t) => t.status !== 'verified');

  // Populate Selected Child Overview Card
  document.getElementById('overview-kid-avatar').textContent = kid.avatar;
  document.getElementById('overview-kid-name').textContent = kid.name;
  document.getElementById('overview-kid-username').textContent = kid.username;
  document.getElementById('overview-kid-stars').textContent = `${kid.starBalance} ⭐`;

  const gkPill = document.getElementById('overview-gatekeeper-pill');
  if (unverifiedMandatory.length === 0) {
    gkPill.className = 'px-3 py-1 rounded-full text-xs font-bold bg-emerald-100 text-emerald-800 border border-emerald-300';
    gkPill.textContent = 'All Must-Dos Verified';
  } else {
    gkPill.className = 'px-3 py-1 rounded-full text-xs font-bold bg-amber-100 text-amber-900 border border-amber-300';
    gkPill.textContent = `${unverifiedMandatory.length} Must-Do remaining`;
  }

  // Render Categorized Task Lists for Selected Kid
  document.getElementById('chore-manager-heading').textContent = `${kid.avatar} ${kid.name}'s Chore Manager`;
  document.getElementById('parent-mandatory-count').textContent = `${mandatoryTasks.length} task${mandatoryTasks.length === 1 ? '' : 's'}`;
  document.getElementById('parent-bonus-count').textContent = `${bonusTasks.length} task${bonusTasks.length === 1 ? '' : 's'}`;

  document.getElementById('parent-mandatory-list').innerHTML =
    mandatoryTasks.length === 0
      ? `<p class="text-xs text-slate-400 bg-slate-50 rounded-xl p-3 border border-dashed border-slate-200">No Mandatory Gatekeeper chores yet.</p>`
      : mandatoryTasks.map((t) => renderParentTaskRow(t)).join('');

  document.getElementById('parent-bonus-list').innerHTML =
    bonusTasks.length === 0
      ? `<p class="text-xs text-slate-400 bg-slate-50 rounded-xl p-3 border border-dashed border-slate-200">No Bonus Star chores yet.</p>`
      : bonusTasks.map((t) => renderParentTaskRow(t)).join('');

  // Render Reward Store Icon Picker & Active Items
  renderRewardIconPicker();
  const myRewards = appData.rewards.filter((r) => r.parentId === parent.id);
  document.getElementById('parent-store-count').textContent = `${myRewards.length} item${myRewards.length === 1 ? '' : 's'}`;

  const gateSelect = document.getElementById('new-reward-gate');
  if (!gateSelect.childElementCount) gateSelect.innerHTML = gateOptions();
  const storeListEl = document.getElementById('parent-store-list');
  storeListEl.innerHTML =
    myRewards.length === 0
      ? `<p class="text-xs text-slate-400 bg-slate-50 rounded-xl p-4 border border-dashed border-slate-200 text-center">No rewards in your store yet. Add one above!</p>`
      : myRewards
          .map(
            (rew) => `
          <div class="p-3.5 rounded-2xl border border-slate-200 bg-white hover:border-amber-300 transition flex items-center justify-between gap-3">
            <div class="flex items-center gap-3 min-w-0">
              <div class="w-11 h-11 rounded-xl bg-amber-50 border border-amber-200 flex items-center justify-center text-2xl shrink-0">
                ${rew.icon}
              </div>
              <div class="min-w-0">
                <div class="flex items-center gap-2">
                  <h5 class="font-bold text-sm text-slate-900 truncate">${escapeHtml(rew.title)}</h5>
                  <span class="px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 text-xs font-extrabold shrink-0">
                    ${rew.cost} ⭐
                  </span>
                </div>
                <p class="mt-1 text-xs font-semibold text-indigo-700">🛡️ ${escapeHtml(rewardGate(rew, kid.id).label)}</p>
                ${rew.description ? `<p class="text-xs text-slate-500 truncate mt-0.5">${escapeHtml(rew.description)}</p>` : ''}
              </div>
            </div>
            <div class="flex items-center gap-1 shrink-0">
              <button type="button" onclick="openEditRewardModal('${rew.id}')" title="Edit Reward"
                class="p-1.5 rounded-lg text-slate-400 hover:text-indigo-600 hover:bg-indigo-50 cursor-pointer">✏️</button>
              <button type="button" onclick="deleteReward('${rew.id}')" title="Delete Reward"
                class="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer">🗑️</button>
            </div>
          </div>
        `
          )
          .join('');
}

function renderParentTaskRow(task) {
  const verBadge = !task.requiresVerification
    ? `<span class="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-slate-100 text-slate-600">⚡ Auto-Verify</span>`
    : task.verificationMethod === 'photo'
    ? `<span class="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200">📷 Photo Proof</span>`
    : `<span class="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-sky-50 text-sky-700 border border-sky-200">✅ Parent Approve</span>`;

  let statusBadge = `<span class="text-[11px] font-medium px-2 py-0.5 rounded-full bg-slate-100 text-slate-500">To Do</span>`;
  if (task.status === 'verified') {
    statusBadge = `<span class="text-[11px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800">Verified ✓</span>`;
  } else if (task.status === 'pending') {
    statusBadge = `<span class="text-[11px] font-bold px-2 py-0.5 rounded-full bg-amber-100 text-amber-800">Pending</span>`;
  } else if (task.status === 'rejected') {
    statusBadge = `<span class="text-[11px] font-bold px-2 py-0.5 rounded-full bg-rose-100 text-rose-800">Sent Back</span>`;
  }

  return `
    <div class="p-3 rounded-2xl border flex items-center justify-between gap-3 ${
      task.status === 'verified'
        ? 'bg-emerald-50/40 border-emerald-200'
        : task.status === 'pending'
        ? 'bg-amber-50/50 border-amber-300'
        : 'bg-white border-slate-200'
    }">
      <div class="min-w-0 space-y-1">
        <div class="flex flex-wrap items-center gap-2">
          <span class="text-sm font-bold ${task.status === 'verified' ? 'line-through text-slate-400' : 'text-slate-900'}">
            ${escapeHtml(task.title)}
          </span>
          ${
            task.role === 'bonus'
              ? `<span class="px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 border border-amber-300 text-xs font-extrabold">+${task.stars} ⭐</span>`
              : `<span class="px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 text-[11px] font-bold">0 ⭐</span>`
          }
        </div>
        <div class="flex flex-wrap items-center gap-1.5">
          <span class="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-slate-100 text-slate-600">${escapeHtml(getCategoryDisplay(task.category))}</span>
          ${verBadge}
          ${statusBadge}
        </div>
      </div>

      <div class="flex items-center gap-1 shrink-0">
        <button type="button" onclick="openEditTaskModal('${task.id}')" class="p-1.5 rounded-lg text-slate-400 hover:text-indigo-600 hover:bg-indigo-50 cursor-pointer" title="Edit">✏️</button>
        <button type="button" onclick="deleteTask('${task.id}')" class="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer" title="Delete">🗑️</button>
      </div>
    </div>
  `;
}

function renderParentActionQueues(pendingTasks, activeClaims) {
  const queuesSection = document.getElementById('parent-action-queues');
  const tasksCard = document.getElementById('parent-pending-tasks-card');
  const claimsCard = document.getElementById('parent-claimed-rewards-card');

  if (pendingTasks.length === 0 && activeClaims.length === 0) {
    queuesSection.classList.add('hidden');
    return;
  }

  queuesSection.classList.remove('hidden');

  // 1. Pending Task Approvals
  if (pendingTasks.length > 0) {
    tasksCard.classList.remove('hidden');
    document.getElementById('queue-pending-count').textContent = String(pendingTasks.length);
    document.getElementById('parent-pending-tasks-list').innerHTML = pendingTasks
      .map((task) => {
        const kid = appData.kids.find((k) => k.id === task.kidId) || { name: 'Kid', avatar: '🦊' };
        const isPhoto = task.verificationMethod === 'photo';
        return `
          <div class="bg-white rounded-2xl p-4 border border-amber-200 shadow-xs space-y-3">
            <div class="flex items-start justify-between gap-3">
              <div class="flex items-start gap-3 min-w-0">
                ${
                  isPhoto && task.proofImage
                    ? `<button type="button" onclick="openLightbox('${task.id}')"
                        class="relative w-20 h-20 rounded-xl overflow-hidden border-2 border-indigo-200 hover:border-indigo-500 shrink-0 cursor-pointer group">
                        <img src="${task.proofImage}" alt="Proof" class="w-full h-full object-cover group-hover:scale-105 transition" />
                        <span class="absolute bottom-1 right-1 bg-slate-900/80 text-white text-[10px] px-1.5 py-0.5 rounded font-bold">🔍</span>
                      </button>`
                    : `<div class="w-12 h-12 rounded-xl bg-indigo-100 text-indigo-700 flex items-center justify-center text-xl shrink-0">✅</div>`
                }
                <div class="min-w-0 space-y-1">
                  <div class="flex flex-wrap items-center gap-1.5">
                    <span class="text-xs font-extrabold text-slate-800">${kid.avatar} ${escapeHtml(kid.name)}</span>
                    <span class="text-[11px] font-bold px-2 py-0.5 rounded-full ${
                      task.role === 'mandatory' ? 'bg-slate-100 text-slate-800' : 'bg-amber-100 text-amber-900'
                    }">
                      ${task.role === 'mandatory' ? '🛡️ Mandatory (Gatekeeper)' : `⭐ Bonus (+${task.stars} Stars)`}
                    </span>
                    <span class="text-[11px] font-semibold px-2 py-0.5 rounded-full ${
                      isPhoto ? 'bg-indigo-100 text-indigo-800' : 'bg-sky-100 text-sky-800'
                    }">
                      ${isPhoto ? '📷 Photo Proof' : '✅ Parent Approve'}
                    </span>
                  </div>
                  <h4 class="font-bold text-slate-900 text-sm sm:text-base">${escapeHtml(task.title)}</h4>
                  ${
                    task.proofNote
                      ? `<p class="text-xs text-slate-600 bg-slate-50 px-2.5 py-1 rounded-lg border border-slate-200">💬 "${escapeHtml(task.proofNote)}"</p>`
                      : ''
                  }
                </div>
              </div>
            </div>

            <div class="flex flex-wrap items-center justify-end gap-2 pt-1">
              <button type="button" onclick="toggleInlineRejectBox('${task.id}')"
                class="px-3 py-1.5 rounded-xl text-xs font-bold text-slate-700 bg-slate-100 hover:bg-slate-200 cursor-pointer">
                ↩ Send Back / Redo
              </button>
              <button type="button" onclick="approvePendingTask('${task.id}')"
                class="px-4 py-1.5 rounded-xl text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 shadow-xs cursor-pointer">
                ✅ Approve ${task.role === 'bonus' ? `(+${task.stars} ⭐)` : ''}
              </button>
            </div>

            <!-- Inline Optional Feedback Input for Send Back / Redo -->
            <div id="reject-inline-${task.id}" class="hidden pt-2 border-t border-slate-100 flex items-center gap-2">
              <input id="reject-note-${task.id}" type="text" placeholder="Optional feedback note for kid..."
                class="flex-1 px-3 py-1.5 rounded-xl border border-slate-300 text-xs" />
              <button type="button" onclick="submitRejectTask('${task.id}')"
                class="px-3 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold cursor-pointer shrink-0">
                Confirm Redo
              </button>
            </div>
          </div>
        `;
      })
      .join('');
  } else {
    tasksCard.classList.add('hidden');
  }

  // 2. Claimed Rewards Queue (Fulfillment Center)
  if (activeClaims.length > 0) {
    claimsCard.classList.remove('hidden');
    document.getElementById('queue-claims-count').textContent = String(activeClaims.length);
    document.getElementById('parent-claimed-rewards-list').innerHTML = activeClaims
      .map(
        (claim) => `
        <div class="bg-white rounded-2xl p-4 border border-violet-200 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div class="flex items-center gap-3">
            <div class="w-12 h-12 rounded-2xl bg-violet-100 border border-violet-200 flex items-center justify-center text-2xl shrink-0">
              ${claim.rewardIcon}
            </div>
            <div>
              <p class="text-sm font-bold text-slate-900">
                ${claim.kidAvatar} ${escapeHtml(claim.kidName)} claimed <span class="text-violet-700">${escapeHtml(claim.rewardTitle)}</span> — <strong>${claim.cost} ⭐</strong>
              </p>
                <p class="text-xs text-slate-500 mt-0.5">Redeemed ${escapeHtml(claim.claimedAt)} · ${escapeHtml(voucherCode(claim))}</p>
            </div>
          </div>
          <div class="flex items-center gap-2 shrink-0 self-end sm:self-center">
            <button type="button" onclick="refundClaimedReward('${claim.id}')"
              class="px-3 py-1.5 rounded-xl text-xs font-bold text-slate-600 bg-slate-100 hover:bg-slate-200 cursor-pointer">
              Cancel & Refund
            </button>
            <button type="button" onclick="fulfillClaimedReward('${claim.id}')"
              class="px-3.5 py-1.5 rounded-xl text-xs font-bold text-white bg-violet-600 hover:bg-violet-700 shadow-xs cursor-pointer">
              ✅ Mark Fulfilled
            </button>
          </div>
        </div>
      `
      )
      .join('');
  } else {
    claimsCard.classList.add('hidden');
  }
}

/**
 * Renders the complete Kid Dashboard
 */
function renderKidDashboard() {
  const kid = appData.kids.find((k) => k.id === session.userId);
  if (!kid) return;

  document.getElementById('kid-nav-avatar').textContent = kid.avatar;
  document.getElementById('kid-nav-greeting').textContent = `Hi, ${kid.name}!`;
  document.getElementById('kid-wallet-balance').textContent = `${kid.starBalance} ⭐`;
  document.getElementById('kid-store-wallet-pill').textContent = `Wallet: ${kid.starBalance} ⭐`;

  const myTasks = appData.tasks.filter((t) => t.kidId === kid.id);
  const mandatoryTasks = sortTasksByCategory(myTasks.filter((t) => t.role === 'mandatory'));
  const bonusTasks = sortTasksByCategory(myTasks.filter((t) => t.role === 'bonus'));

  const mandTotal = mandatoryTasks.length;
  const mandVerified = mandatoryTasks.filter((t) => t.status === 'verified').length;
  const mandPending = mandatoryTasks.filter((t) => t.status === 'pending').length;
  const familyRewards = appData.rewards.filter(r => r.parentId === kid.parentId);
  const gates = new Map(familyRewards.map(r => [r.id, rewardGate(r, kid.id)]));
  const unlockedCount = [...gates.values()].filter(g => g.unlocked).length;

  // Update Dual-Segment Gatekeeper Progress Bar
  const verifiedPct = mandTotal > 0 ? Math.round((mandVerified / mandTotal) * 100) : 100;
  const pendingPct = mandTotal > 0 ? Math.round((mandPending / mandTotal) * 100) : 0;

  document.getElementById('kid-gatekeeper-fraction').textContent =
    mandTotal > 0 ? `${mandVerified} / ${mandTotal} Verified` : 'No Must-Dos';
  document.getElementById('kid-gk-bar-verified').dataset.progress = String(verifiedPct);
  document.getElementById('kid-gk-bar-pending').dataset.progress = String(pendingPct);

  // Dynamic Lock / Unlock Banner
  const lockBanner = document.getElementById('kid-lock-status-banner');
  lockBanner.className = 'rounded-2xl p-4 border text-sm font-bold ' +
    (unlockedCount ? 'bg-emerald-50 border-emerald-200 text-emerald-900' : 'bg-amber-50 border-amber-200 text-amber-900');
  lockBanner.textContent = familyRewards.length
    ? (unlockedCount ? '🔓 ' : '🔒 ') + unlockedCount + ' of ' + familyRewards.length +
      ' rewards unlocked. Check each reward for the Must-Dos and stars you need.'
    : 'Your rewards will appear here when a parent adds them.';

  // Render Section 1: Must-Do Chores (Gatekeepers)
  const mandListEl = document.getElementById('kid-mandatory-list');
  mandListEl.innerHTML =
    mandatoryTasks.length === 0
      ? `<div class="bg-white rounded-2xl p-6 border border-dashed border-slate-300 text-center text-xs text-slate-500">No Must-Do chores assigned right now!</div>`
      : mandatoryTasks.map((t) => renderKidChoreCard(t)).join('');

  // Render Section 2: Bonus Chores (Earn Extra Stars)
  const bonusListEl = document.getElementById('kid-bonus-list');
  bonusListEl.innerHTML =
    bonusTasks.length === 0
      ? `<div class="bg-white rounded-2xl p-6 border border-dashed border-slate-300 text-center text-xs text-slate-500">No Bonus chores assigned right now!</div>`
      : bonusTasks.map((t) => renderKidChoreCard(t)).join('');

  // Render Reward Store Grid
  const storeGridEl = document.getElementById('kid-reward-store-grid');
  storeGridEl.innerHTML =
    familyRewards.length === 0
      ? `<div class="col-span-full bg-white rounded-3xl p-8 border border-dashed border-slate-300 text-center text-sm text-slate-500">Your parent hasn't added any items to the Reward Store yet!</div>`
      : familyRewards
          .map((rew) => {
            const gate = gates.get(rew.id);
            const canAfford = (kid.starBalance || 0) >= rew.cost;
            const missingStars = Math.max(0, rew.cost - (kid.starBalance || 0));
            const progressPct = Math.min(100, Math.round(((kid.starBalance || 0) / rew.cost) * 100));

            let ctaButtonHtml = '';
            if (!gate.unlocked) {
              ctaButtonHtml = `
                <button type="button" disabled
                  class="w-full py-2.5 px-3 rounded-xl bg-slate-100 text-slate-500 border border-slate-200 text-xs font-bold cursor-not-allowed">
                  🔒 ${gate.lockReason}
                </button>`;
            } else if (!canAfford) {
              ctaButtonHtml = `
                <div class="space-y-1.5">
                  <div class="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden">
                    <div class="progress-fill h-full bg-amber-400 rounded-full" data-progress="${progressPct}"></div>
                  </div>
                  <button type="button" disabled
                    class="w-full py-2 px-3 rounded-xl bg-amber-50 text-amber-800 border border-amber-200 text-xs font-bold cursor-not-allowed">
                    Need ${missingStars} more ⭐
                  </button>
                </div>`;
            } else {
              ctaButtonHtml = `
                <button type="button" onclick="redeemStoreReward('${rew.id}')"
                  class="w-full py-2.5 px-3 rounded-xl bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-600 hover:to-orange-600 text-white text-xs font-extrabold shadow-md shadow-amber-200 transition active:scale-[0.98] cursor-pointer">
                  Redeem for ${rew.cost} ⭐
                </button>`;
            }

            return `
              <div class="bg-white rounded-3xl border-2 ${
                gate.unlocked && canAfford ? 'border-amber-300 shadow-md shadow-amber-100' : 'border-slate-200'
              } p-5 flex flex-col justify-between gap-4 transition">
                <div class="space-y-2.5">
                  <div class="flex items-center justify-between">
                    <span class="text-4xl">${rew.icon}</span>
                    <span class="px-2.5 py-1 rounded-full bg-amber-100 text-amber-900 border border-amber-300 text-xs font-extrabold">
                      ${rew.cost} ⭐
                    </span>
                  </div>
                  <div>
                    <h4 class="font-display text-lg font-bold text-slate-900 leading-snug">${escapeHtml(rew.title)}</h4>
                    ${rew.description ? `<p class="text-xs text-slate-500 mt-1">${escapeHtml(rew.description)}</p>` : ''}
                  </div>
                </div>
                <div class="space-y-3">
                  <p class="text-xs font-bold text-slate-700">${gate.unlocked ? '🔓 Reward unlocked' : 'Complete all of these'}</p>
                  ${gate.groups.map(group => `
                    <div class="rounded-xl p-3 text-xs ${group.unlocked ? 'bg-emerald-50 text-emerald-900' : 'bg-indigo-50 text-indigo-900'}">
                      <p class="font-bold">${escapeHtml(group.label)}${group.unlocked ? ' ✓ Done' : ''}</p>
                      <p class="mt-1">${group.progress}</p>
                    </div>`).join('')}
                  ${ctaButtonHtml}
                </div>
              </div>
            `;
          })
          .join('');

  refreshVouchers();
}

function renderKidChoreCard(task) {
  const isVerified = task.status === 'verified';
  const isPending = task.status === 'pending';
  const isRejected = task.status === 'rejected';

  let borderBg = 'bg-white border-slate-200 hover:border-amber-400 shadow-xs';
  if (isVerified) borderBg = 'bg-emerald-50/90 border-emerald-300';
  else if (isPending) borderBg = 'bg-amber-50/90 border-amber-300';
  else if (isRejected) borderBg = 'bg-rose-50/60 border-rose-300';

  const rolePill =
    task.role === 'mandatory'
      ? `<span class="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-700 border border-slate-200">Must-Do • 0 ⭐</span>`
      : `<span class="text-[11px] font-extrabold px-2.5 py-0.5 rounded-full bg-amber-100 text-amber-900 border border-amber-300">+${task.stars} ⭐</span>`;

  let microcopy = '';
  if (task.role === 'bonus') {
    microcopy = !task.requiresVerification
      ? `<span class="text-[11px] font-semibold text-emerald-700">⚡ Instant stars</span>`
      : `<span class="text-[11px] font-semibold text-indigo-700">${
          task.verificationMethod === 'photo' ? '📷' : '✅'
        } Earns +${task.stars} ⭐ after parent approves</span>`;
  } else {
    microcopy = !task.requiresVerification
      ? `<span class="text-[11px] font-semibold text-slate-500">⚡ Instant check-off</span>`
      : `<span class="text-[11px] font-semibold text-indigo-700">${
          task.verificationMethod === 'photo' ? '📷 Photo proof required' : '✅ Parent approval required'
        }</span>`;
  }

  let btnHtml = '';
  if (isVerified) {
    btnHtml = `<span class="px-3 py-1.5 rounded-xl bg-emerald-100 text-emerald-800 text-xs font-extrabold shrink-0">Verified ✓</span>`;
  } else if (isPending) {
    btnHtml = `<span class="px-3 py-1.5 rounded-xl bg-amber-200/80 text-amber-950 text-xs font-bold shrink-0">⏳ Pending</span>`;
  } else if (task.requiresVerification && task.verificationMethod === 'photo') {
    btnHtml = `<span class="px-3.5 py-2 rounded-xl bg-indigo-600 text-white text-xs font-bold shadow-xs shrink-0">📷 Upload Photo Proof</span>`;
  } else {
    btnHtml = `<span class="px-3.5 py-2 rounded-xl bg-amber-500 text-white text-xs font-bold shadow-xs shrink-0">Mark Done</span>`;
  }

  return `
    <button type="button" onclick="handleKidChoreAction('${task.id}')"
      class="w-full text-left p-4 rounded-2xl border-2 transition flex flex-col gap-2.5 cursor-pointer active:scale-[0.99] ${borderBg}">
      <div class="flex items-center justify-between gap-3 w-full">
        <div class="min-w-0 space-y-1.5">
          <p class="text-sm sm:text-base font-bold ${isVerified ? 'line-through text-slate-400' : 'text-slate-900'}">
            ${escapeHtml(task.title)}
          </p>
          <div class="flex flex-wrap items-center gap-2">
            ${rolePill}
            <span class="text-[11px] font-medium px-2 py-0.5 rounded-full bg-slate-100 text-slate-600">${escapeHtml(getCategoryDisplay(task.category))}</span>
            ${microcopy}
          </div>
        </div>
        ${btnHtml}
      </div>

      ${
        isRejected && task.feedbackNote
          ? `<div class="w-full bg-rose-100/80 border border-rose-200 rounded-xl px-3 py-2 text-xs text-rose-900 font-semibold">
              ↩ Parent Feedback: "${escapeHtml(task.feedbackNote)}"
            </div>`
          : ''
      }
    </button>
  `;
}

// =========================================================================
// 7. HELPERS (ICON PICKERS, LIGHTBOX, MODAL, CONFETTI, TOAST)
// =========================================================================

function renderRewardIconPicker() {
  const picker = document.getElementById('reward-icon-picker');
  if (!picker) return;
  const current = document.getElementById('new-reward-icon').value || '🎮';
  picker.innerHTML = REWARD_ICONS.map(
    (ic) => `
      <button type="button" onclick="document.getElementById('new-reward-icon').value='${ic}'; renderRewardIconPicker();"
        class="w-9 h-9 rounded-xl border text-lg flex items-center justify-center transition cursor-pointer ${
          current === ic ? 'bg-amber-500 border-amber-600 shadow-xs scale-105' : 'bg-white border-slate-200 hover:bg-amber-50'
        }">
        ${ic}
      </button>
    `
  ).join('');
}

function openLightbox(taskId) {
  const task = appData.tasks.find((t) => t.id === taskId);
  if (!task || !task.proofImage) return;

  document.getElementById('lightbox-title').textContent = task.title;
  document.getElementById('lightbox-subtitle').textContent = task.submittedAt || 'Photo Proof';
  document.getElementById('lightbox-img').src = task.proofImage;

  const noteBar = document.getElementById('lightbox-note-bar');
  if (task.proofNote) {
    noteBar.textContent = `💬 Kid's Note: "${task.proofNote}"`;
    noteBar.classList.remove('hidden');
  } else {
    noteBar.classList.add('hidden');
  }

  const lb = document.getElementById('lightbox-modal');
  lb.classList.remove('hidden');
  lb.classList.add('flex');
}

function closeLightbox() {
  const lb = document.getElementById('lightbox-modal');
  lb.classList.add('hidden');
  lb.classList.remove('flex');
}

function openModal(title, html) {
  document.getElementById('modal-title').textContent = title;
  document.getElementById('modal-body').innerHTML = html;
  const m = document.getElementById('app-modal');
  m.classList.remove('hidden');
  m.classList.add('flex');
}

function closeModal() {
  document.getElementById('modal-body').replaceChildren();
  const m = document.getElementById('app-modal');
  m.classList.add('hidden');
  m.classList.remove('flex');
}

function showToast(msg) {
  const container = document.getElementById('toast-container');
  const el = document.createElement('div');
  el.className = 'bg-slate-900 text-white text-xs sm:text-sm font-semibold px-4 py-3 rounded-2xl shadow-xl border border-slate-700 animate-pop pointer-events-auto';
  el.textContent = msg;
  container.appendChild(el);
  setTimeout(() => {
    el.classList.add('toast-fade-out');
    setTimeout(() => el.remove(), 260);
  }, 3200);
}

function launchConfetti() {
  const canvas = document.getElementById('confetti-canvas');
  const ctx = canvas.getContext('2d');
  canvas.width = window.innerWidth;
  canvas.height = window.innerHeight;

  const colors = ['#a98bd2', '#f4a69f', '#a0c4ff', '#b7d7c2'];
  const particles = Array.from({ length: 110 }, () => ({
    x: canvas.width * (0.25 + Math.random() * 0.5),
    y: canvas.height * 0.45,
    vx: (Math.random() - 0.5) * 14,
    vy: -Math.random() * 14 - 4,
    size: Math.random() * 8 + 5,
    color: colors[Math.floor(Math.random() * colors.length)],
    rot: Math.random() * 360,
    vRot: (Math.random() - 0.5) * 12,
    alpha: 1,
  }));

  let frame = 0;
  function tick() {
    frame++;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    let active = false;
    particles.forEach((p) => {
      if (p.alpha <= 0) return;
      active = true;
      p.x += p.vx;
      p.y += p.vy;
      p.vy += 0.42;
      p.rot += p.vRot;
      if (frame > 55) p.alpha -= 0.02;
      ctx.save();
      ctx.globalAlpha = Math.max(0, p.alpha);
      ctx.translate(p.x, p.y);
      ctx.rotate((p.rot * Math.PI) / 180);
      ctx.fillStyle = p.color;
      ctx.fillRect(-p.size / 2, -p.size / 2, p.size, p.size * 0.6);
      ctx.restore();
    });
    if (active && frame < 125) {
      requestAnimationFrame(tick);
    } else {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
    }
  }
  requestAnimationFrame(tick);
}

function formatLocalTimestamp(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    console.warn('Unable to parse timestamp from Supabase:', value);
    return value;
  }

  const time = date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  if (date.toDateString() === new Date().toDateString()) {
    return `Today, ${time}`;
  }

  return date.toLocaleDateString([], { month: 'short', day: 'numeric' }) + `, ${time}`;
}

function formatVoucherTimestamp(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    console.warn('Unable to parse reward redemption timestamp:', value);
    return 'Date unavailable';
  }

  return date.toLocaleString([], {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

function escapeHtml(str) {
  if (typeof str !== 'string') return '';
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

window.onload = async function () {
  document.addEventListener('visibilitychange', scheduleFamilyRefresh);
  for (const event of ['pageshow', 'focus', 'online']) {
    window.addEventListener(event, scheduleFamilyRefresh);
  }
  setInterval(scheduleFamilyRefresh, 45000);
  const { data: { session: activeSession } } = await sb.auth.getSession();
  if (activeSession && activeSession.user) {
    if (await syncFamilyState(activeSession.user) === false) {
      showToast('Unable to load your family. Please sign in again.');
    } else {
      subscribeToFamilyRealtime();
    }
  }
  renderApp();
};
