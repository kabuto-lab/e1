const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');
const ts = require('typescript');
const React = require('react');

const filename = path.resolve(__dirname, '../apps/web/lib/metrika.ts');
const source = fs.readFileSync(filename, 'utf8');
const compiled = ts.transpileModule(source, {
  fileName: filename,
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const plain = value => JSON.parse(JSON.stringify(value));

function storage() {
  const values = new Map();
  return {
    getItem: key => values.has(String(key)) ? values.get(String(key)) : null,
    setItem: (key, value) => values.set(String(key), String(value)),
    removeItem: key => values.delete(String(key)),
    clear: () => values.clear(),
    values,
  };
}

// Run the shipped helper with controllable browser capabilities, without
// loading the external analytics SDK or initiating real navigations/payments.
function browser(options = {}) {
  const calls = [];
  let now = options.now ?? 1_800_000_000_000;
  const local = options.local ?? storage();
  const session = options.session ?? storage();
  const anchors = [];
  const attached = new Set();
  const document = {
    body: {
      appendChild(anchor) { attached.add(anchor); return anchor; },
      append(anchor) { attached.add(anchor); },
      removeChild(anchor) { attached.delete(anchor); return anchor; },
    },
    createElement(tag) {
      assert.equal(tag.toLowerCase(), 'a');
      const anchor = {
        tagName: 'A', clicked: 0, removed: 0, style: {},
        setAttribute(name, value) { this[name] = String(value); },
        getAttribute(name) { return this[name] ?? null; },
        click() {
          assert.ok(attached.has(this), 'the navigation link must be attached for the messenger goal to observe it');
          this.clicked++;
          if (options.clickThrows) throw new Error('navigation unavailable');
        },
        remove() { attached.delete(this); this.removed++; },
      };
      anchors.push(anchor);
      return anchor;
    },
  };
  const window = {
    location: new URL('https://mymuseclub.com/'), document,
    ym: options.sdk === undefined ? (...args) => calls.push(args) : options.sdk,
  };
  for (const [name, value] of [['localStorage', local], ['sessionStorage', session]]) {
    Object.defineProperty(window, name, {
      get() {
        if (options.blockStorage) throw new Error('storage denied');
        return value;
      },
    });
  }
  class Clock extends Date { static now() { return now; } }
  const globals = {
    window, document, location: window.location, URL, Date: Clock,
    process: { env: { NODE_ENV: options.environment ?? 'production' } },
    console,
  };
  for (const name of ['localStorage', 'sessionStorage']) {
    Object.defineProperty(globals, name, { enumerable: true, get: () => window[name] });
  }
  function load() {
    const module = { exports: {} };
    // Копируем дескрипторы, чтобы геттеры localStorage/sessionStorage не вызывались при spread.
    const sandbox = Object.defineProperties({}, Object.getOwnPropertyDescriptors(globals));
    vm.runInNewContext(compiled, Object.assign(sandbox, { exports: module.exports, module, require }), { filename });
    return module.exports;
  }
  return { helper: load(), reload: load, calls, window, local, session, anchors, attached,
    advance: ms => { now += ms; }, goals: () => calls.map(call => call[2]) };
}

test('successful client registration preserves the old event and adds the exact new goal', () => {
  const page = browser();
  page.helper.ymGoal('register', { role: 'client' });
  assert.deepEqual(page.goals(), ['register', 'client_register_success']);
  assert.ok(page.calls.every(call => call[0] === 111497387 && call[1] === 'reachGoal'));
});

test('successful model registration adds the model goal without counting it as a client', () => {
  const page = browser();
  page.helper.ymGoal('register', { role: 'model' });
  assert.deepEqual(page.goals(), ['register', 'model_register_success']);
});

test('messenger contact clicks send explicit per-channel goals with model id only', () => {
  const page = browser();
  page.helper.ymModelContactClick('model-uuid-1', 'telegram');
  page.helper.ymModelContactClick('model-uuid-1', 'whatsapp');
  page.helper.ymModelContactClick('model-uuid-2', 'max');
  assert.deepEqual(page.goals(), ['messenger_telegram', 'messenger_whatsapp', 'messenger_max']);
  assert.deepEqual(plain(page.calls[0][3]), { model_id: 'model-uuid-1', channel: 'telegram' });
  assert.deepEqual(plain(page.calls[1][3]), { model_id: 'model-uuid-1', channel: 'whatsapp' });
});

test('admin verification approval sends model_verification_success from the admin browser session', () => {
  const page = browser();
  page.helper.ymModelVerificationSuccess('profile-uuid-1');
  assert.deepEqual(page.goals(), ['model_verification_success']);
  assert.deepEqual(page.calls[0].slice(0, 3), [111497387, 'reachGoal', 'model_verification_success']);
  assert.deepEqual(plain(page.calls[0][3]), { profile_id: 'profile-uuid-1' });
});

test('placement package payment goal is sent once per orderId despite polling or page reloads', () => {
  const page = browser();
  page.helper.ymPlacementPackagePaid('order-1', 7);
  page.helper.ymPlacementPackagePaid('order-1', 7);
  page.reload().ymPlacementPackagePaid('order-1', 7);
  page.helper.ymPlacementPackagePaid('order-2', 3);
  assert.deepEqual(page.goals(), ['placement_package_payment_success', 'placement_package_payment_success']);
  assert.deepEqual(plain(page.calls[0][3]), { order_id: 'order-1', package_days: 7 });
});

test('placement package payment goal still fires when sessionStorage is blocked', () => {
  const page = browser({ blockStorage: true });
  page.helper.ymPlacementPackagePaid('order-blocked', 30);
  assert.deepEqual(page.goals(), ['placement_package_payment_success']);
  assert.deepEqual(plain(page.calls[0][3]), { order_id: 'order-blocked', package_days: 30 });
});

test('login, failed registration and other roles do not produce registration-success aliases', () => {
  const page = browser();
  for (const role of ['manager', 'admin', undefined]) page.helper.ymGoal('register', { role });
  page.helper.ymGoal('login', { role: 'client' });
  page.helper.ymGoal('register_failed');
  assert.deepEqual(page.goals(), ['register', 'register', 'register', 'login', 'register_failed']);
});

test('massage booking request goal stays separate without legacy escrow aliases', () => {
  const page = browser();
  page.helper.ymGoal('massage_booking_created', { guest: true });
  assert.deepEqual(page.goals(), ['massage_booking_created']);
});

test('successful actions before SDK load are queued in production instead of dropped', () => {
  const page = browser({ sdk: null });
  page.helper.ymGoal('register', { role: 'client' });
  assert.equal(typeof page.window.ym, 'function');
  const queue = Array.from(page.window.ym.a ?? [], args => Array.from(args));
  assert.deepEqual(queue.map(args => args[2]), ['register', 'client_register_success']);
  assert.ok(queue.every(args => args[0] === 111497387));
});

test('SDK failures never throw into a completed user action', () => {
  const page = browser({ sdk: () => { throw new Error('analytics blocked'); } });
  assert.doesNotThrow(() => page.helper.ymGoal('register', { role: 'client' }));
  assert.doesNotThrow(() => page.helper.ymGoal('phone_reveal'));
});

test('helpers remain safe during SSR without a window', () => {
  const module = { exports: {} };
  vm.runInNewContext(compiled, { exports: module.exports, module, require, process: { env: { NODE_ENV: 'production' } }, URL, console }, { filename });
  const helper = module.exports;
  assert.doesNotThrow(() => helper.ymGoal('register', { role: 'client' }));
});

function authForm(page, responsePromise, { isLogin = false } = {}) {
  const authPath = '../apps/web/page/Auth/ui/AuthCard.tsx';
  const authSource = fs.readFileSync(path.resolve(__dirname, authPath), 'utf8');
  const output = ts.transpileModule(authSource, {
    fileName: 'AuthCard.tsx',
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
  }).outputText;
  const loginCalls = [], requests = [], redirects = [];
  const Role = { Client: 'client', Model: 'model', Manager: 'manager', Admin: 'admin', Moderator: 'moderator' };
  const mocks = {
    react: { ...React, useState: initial => [typeof initial === 'function' ? initial() : initial, () => {}] },
    '@/components/AuthProvider': { useAuth: () => ({ login: (...args) => loginCalls.push(args) }) },
    '@/components/Logo': { __esModule: true, default: () => null },
    '@/enums': { Role, ContactMethod: { Telegram: 'telegram' } },
    '@/lib/api-url': { apiUrl: path => '/api' + path },
    '@/lib/metrika': page.helper,
    'next/link': { __esModule: true, default: () => null },
    'next/navigation': { useRouter: () => ({ push: value => redirects.push(value) }) },
    './LoginForm': { LoginForm: () => null },
    './RecoveryCodeCard': { RecoveryCodeCard: () => null },
    './RegistrationForm': { RegfistrationForm: () => null },
  };
  const module = { exports: {} };
  vm.runInNewContext(output, {
    exports: module.exports, module,
    require: name => Object.hasOwn(mocks, name) ? mocks[name] : require(name),
    fetch: (url, init) => { requests.push({ url, init }); return responsePromise; },
    URLSearchParams, console,
  }, { filename: 'apps/web/page/Auth/ui/AuthCard.tsx' });
  function* elements(value) {
    if (Array.isArray(value)) {
      for (const child of value) yield* elements(child);
    } else if (value && typeof value === 'object' && value.props) {
      yield value; yield* elements(value.props.children);
    }
  }
  const tree = module.exports.AuthCard({ initialTab: isLogin ? 'login' : 'register' });
  const form = [...elements(tree)].find(element => element.type === 'form');
  assert.ok(form, 'the real AuthCard component must expose its form handler');
  return { submit: () => form.props.onSubmit({ preventDefault() {} }), loginCalls, requests, redirects };
}

test('the real registration handler always registers a model and waits for server creation before sending goals', async () => {
  // Даже если в URL передан ?role=client, самостоятельная регистрация создаёт только модель.
  for (const roleParam of ['client', 'model', 'manager']) {
    const page = browser();
    let respond;
    const pending = new Promise(resolve => { respond = resolve; });
    const form = authForm(page, pending, { role: roleParam });
    const action = form.submit();
    assert.deepEqual(page.goals(), []);
    assert.equal(form.requests[0].url, '/api/auth/register');
    assert.equal(JSON.parse(form.requests[0].init.body).role, 'model');
    respond({ ok: true, json: async () => ({ accessToken: 'fixture-access', refreshToken: 'fixture-refresh', user: { role: 'model' } }) });
    await action;
    assert.deepEqual(page.goals(), ['register', 'model_register_success']);
    assert.equal(form.loginCalls.length, 1);
  }
});

test('the real registration handler does not report success for failed or malformed responses', async () => {
  for (const response of [
    { ok: false, status: 400, json: async () => ({ message: 'Registration rejected' }) },
    { ok: true, json: async () => ({ user: { role: 'client' } }) },
  ]) {
    const page = browser();
    const form = authForm(page, Promise.resolve(response));
    await form.submit();
    assert.deepEqual(page.goals(), ['register_failed']);
    assert.equal(form.loginCalls.length, 0);
  }
});

test('the real login handler keeps the old login event without falsely counting a new registration', async () => {
  const page = browser();
  const form = authForm(page, Promise.resolve({ ok: true, json: async () => ({ accessToken: 'fixture-access', user: { role: 'client' } }) }), { isLogin: true });
  await form.submit();
  assert.equal(form.requests[0].url, '/api/auth/login');
  assert.deepEqual(page.goals(), ['login']);
  assert.equal(form.loginCalls.length, 1);
});
