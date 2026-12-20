'use strict';

const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const pmCapabilities = ['measure_pm25', 'measure_pm1', 'measure_pm10'];
const airCapabilities = [...pmCapabilities, 'measure_aqi', 'status_led'];
const ledSettings = (enabled) => ({ settings: { statusLed: { enabled } } });
const normalState = () => ({
  air: {
    airQualityLevel: 3,
    sensors: [
      { type: 'pm2.5', value: 25 },
      { type: 'pm1', value: 10 },
      { type: 'pm10', value: 35 },
    ],
  },
});
const flush = () => new Promise(setImmediate);

function load(file, dependencies, globals = {}) {
  const context = {
    module: { exports: {} },
    console,
    require(id) {
      assert(Object.hasOwn(dependencies, id), `Unexpected dependency: ${id}`);
      return dependencies[id];
    },
    ...globals,
  };
  vm.runInNewContext(fs.readFileSync(path.join(root, file), 'utf8'), context, { filename: file });
  return context.module.exports;
}

function harness({
  settings = {}, capabilities = airCapabilities, id = 'bbx-existing', baseOnly = false,
} = {}) {
  const events = [];
  const timers = [];
  const behavior = {};
  let now = Date.UTC(2026, 11, 20);
  class MockDate extends Date {

    constructor(...args) {
      super(...(args.length ? args : [now]));
    }

    static now() {
      return now;
    }

  }
  class Device extends EventEmitter {

    constructor() {
      super();
      this.data = Object.freeze({ id });
      this.settings = {
        address: '192.0.2.1',
        polling_enabled: 'Yes',
        poll_interval: 60000,
        use_kick: true,
        delay_after_kick: 65,
        product: 'airSensor',
        hv: '1',
        fv: '20240101',
        apiLevel: '20200831',
        ...settings,
      };
      this.capabilities = new Set(capabilities);
      this.values = {};
      this.settingWrites = [];
      this.additions = [];
      this.available = true;
      this.errors = [];
      this.capabilityListeners = {};
      this.homey = { clock: { getTimezone: () => 'Europe/Warsaw' } };
    }

    getData() {
      return this.data;
    }

    getName() {
      return 'Existing airSensor';
    }

    getSetting(key) {
      return this.settings[key];
    }

    hasCapability(key) {
      return this.capabilities.has(key);
    }

    registerCapabilityListener(key, listener) {
      this.capabilityListeners[key] = listener;
    }

    getAvailable() {
      return this.available;
    }

    setAvailable() {
      this.available = true;
    }

    setUnavailable() {
      this.available = false;
    }

    log(...args) {
      this.errors.push(args);
    }

    async setSettings(values) {
      this.settingWrites.push({ ...values });
      Object.assign(this.settings, values);
    }

    async addCapability(key) {
      await Promise.resolve();
      this.capabilities.add(key);
      this.additions.push(key);
      events.push('addCapability');
    }

    async setCapabilityValue(key, value) {
      assert(this.hasCapability(key), `Missing capability: ${key}`);
      if (behavior.capabilityError === key) throw new Error('Capability write failed');
      this.values[key] = value;
    }

  }
  class API {

    async getDeviceState() {
      events.push('metadata');
      if (behavior.metadataWait) await behavior.metadataWait;
      if (behavior.metadataError) throw new Error('Device offline');
      return {
        product: 'airSensor', hv: '1', fv: '20240101', apiLevel: '20200831',
      };
    }

    async airSensorGetState() {
      events.push('read');
      if (behavior.stateError) throw new Error('State request failed');
      return behavior.state === undefined ? normalState() : behavior.state;
    }

    async airSensorGetKick() {
      events.push('kick');
      if (behavior.kickWait) await behavior.kickWait;
      if (behavior.kickError) throw new Error('Kick request failed');
    }

    async airSensorGetSettings(address) {
      assert.equal(address, settings.address || '192.0.2.1');
      events.push('led:read');
      const state = behavior.settingsState === undefined ? ledSettings(behavior.ledEnabled ?? 1) : behavior.settingsState;
      if (behavior.settingsWait) await behavior.settingsWait;
      if (behavior.settingsError) throw new Error('Settings request failed');
      return state;
    }

    async airSensorSetStatusLed(address, enabled) {
      assert.equal(address, settings.address || '192.0.2.1');
      events.push(`led:write:${enabled}`);
      if (behavior.ledWriteWait) await behavior.ledWriteWait;
      if (behavior.ledWriteError) throw new Error('Settings write failed');
      behavior.ledEnabled = enabled ? 1 : 0;
      return behavior.ledWriteState === undefined ? ledSettings(behavior.ledEnabled) : behavior.ledWriteState;
    }

  }
  const Base = load('lib/bleboxdevice.js', { homey: { Device }, './bleboxapi.js': API }, {
    Date: MockDate,
    setTimeout(callback, delay) {
      timers.push({ callback, delay });
    },
  });
  const Air = load('drivers/airsensor/device.js', { '../../lib/bleboxdevice': Base });
  const device = new (baseOnly ? Base : Air)();
  if (baseOnly) {
    device.pollBleBox = async () => {
      events.push('read');
    };
  }
  const poll = device.pollDevice;
  device.pollDevice = function pollDevice() {
    const running = poll.call(this);
    if (!this.loop) this.loop = running;
    return running;
  };
  return {
    device,
    events,
    timers,
    behavior,
    measurements: () => events.filter((event) => event === 'read' || event === 'kick'),
    pollWrites: () => device.settingWrites.filter((values) => Object.hasOwn(values, 'last_poll')),
    async start() {
      await device.onInit(); await flush();
    },
    async advance() {
      const timer = timers.shift();
      assert(timer, 'Expected a scheduled poll');
      now += timer.delay;
      timer.callback();
      await flush();
      return timer.delay;
    },
    async change(values) {
      if (device.onSettings) {
        await device.onSettings({ oldSettings: { ...device.settings }, newSettings: { ...device.settings, ...values }, changedKeys: Object.keys(values) });
      }
      Object.assign(device.settings, values);
    },
    async stop() {
      await device.onDeleted();
      if (timers.length) timers.shift().callback();
      if (device.loop) await device.loop;
    },
  };
}

for (const id of ['existing-discovery-id', 'bbx-existing-manual-id']) {
  test(`migrates existing ${id} in place and only once`, async () => {
    const h = harness({
      id,
      capabilities: pmCapabilities,
      settings: {
        polling_enabled: 'No', use_kick: undefined, delay_after_kick: undefined, poll_interval: 180000,
      },
    });
    const identity = h.device.getData();
    await h.start();
    await h.start();
    assert.equal(h.device.getData(), identity);
    assert.equal(identity.id, id);
    assert.deepEqual(h.device.additions, ['measure_aqi', 'status_led']);
    assert.equal(h.device.settings.address, '192.0.2.1');
    assert.equal(h.device.settings.poll_interval, 180000);
    assert.equal(h.device.settings.polling_enabled, 'No');
    assert.equal(h.device.settings.use_kick, true);
    assert.equal(h.device.settings.delay_after_kick, 65);
    assert.deepEqual([...h.device.capabilities], airCapabilities);
  });
}

test('preserves existing capabilities, disabled kick, zero delay and other settings', async () => {
  const h = harness({ settings: { polling_enabled: 'No', use_kick: false, delay_after_kick: 0 } });
  await h.start();
  assert.deepEqual(h.device.additions, []);
  assert.equal(h.device.settings.use_kick, false);
  assert.equal(h.device.settings.delay_after_kick, 0);
  assert.equal(h.device.settingWrites.some((values) => Object.hasOwn(values, 'use_kick')), false);
});

test('awaits migration before the first measurement and keeps the default cadence', async (t) => {
  const h = harness({ capabilities: pmCapabilities });
  t.after(() => h.stop());
  await h.start();
  assert(h.events.indexOf('addCapability') < h.events.indexOf('read'));
  assert.deepEqual(h.measurements(), ['read']);
  assert.deepEqual(h.device.values, {
    measure_pm25: 25, measure_pm1: 10, measure_pm10: 35, measure_aqi: 3, status_led: true,
  });
  assert.equal(h.timers[0].delay, 60000);
  assert.equal(h.pollWrites().length, 1);
  await h.advance();
  assert.deepEqual(h.measurements(), ['read', 'kick']);
  assert.equal(h.timers[0].delay, 65000);
  assert.equal(h.pollWrites().length, 1);
  await h.advance();
  assert.deepEqual(h.measurements(), ['read', 'kick', 'read']);
  assert.equal(h.pollWrites().length, 2);
});

for (const [interval, delaySeconds, beforeKick] of [[180000, 65, 115000], [65000, 65, 60000], [60000, 65, 60000], [120000, 0, 120000]]) {
  test(`kick timing for interval=${interval}, delay=${delaySeconds}`, async (t) => {
    const h = harness({ settings: { poll_interval: interval, delay_after_kick: delaySeconds } });
    t.after(() => h.stop());
    await h.start();
    assert.equal(h.timers[0].delay, beforeKick);
    await h.advance();
    assert.equal(h.timers[0].delay, delaySeconds * 1000);
    await h.advance();
    assert.deepEqual(h.measurements(), ['read', 'kick', 'read']);
  });
}

test('kick disabled uses ordinary polling and adopts a changed interval', async (t) => {
  const h = harness({ settings: { use_kick: false } });
  t.after(() => h.stop());
  await h.start();
  assert.equal(h.timers[0].delay, 60000);
  await h.change({ poll_interval: 180000 });
  await h.advance();
  assert.equal(h.timers[0].delay, 180000);
  assert.deepEqual(h.measurements(), ['read', 'read']);
});

test('turning kick off and on resets the phase without another loop', async (t) => {
  const h = harness();
  t.after(() => h.stop());
  await h.start();
  await h.change({ use_kick: false });
  await h.advance();
  assert.deepEqual(h.measurements(), ['read', 'read']);
  await h.change({ use_kick: true });
  await h.advance();
  assert.deepEqual(h.measurements(), ['read', 'read', 'read']);
  await h.advance();
  assert.equal(h.measurements().at(-1), 'kick');
  assert.equal(h.timers.length, 1);
});

test('updated kick delay and interval apply to subsequent phase waits', async (t) => {
  const h = harness();
  t.after(() => h.stop());
  await h.start();
  await h.change({ poll_interval: 180000, delay_after_kick: 10 });
  await h.advance();
  assert.equal(h.timers[0].delay, 10000);
  await h.advance();
  assert.equal(h.timers[0].delay, 170000);
});

test('failed kick remains retryable and does not update last_poll', async (t) => {
  const h = harness();
  t.after(() => h.stop());
  await h.start();
  h.behavior.kickError = true;
  await h.advance();
  assert.equal(h.device.available, false);
  assert.equal(h.pollWrites().length, 1);
  assert.equal(h.timers[0].delay, 60000);
  h.behavior.kickError = false;
  await h.advance();
  assert.deepEqual(h.measurements(), ['read', 'kick', 'kick']);
  assert.equal(h.timers[0].delay, 65000);
  await h.advance();
  assert.equal(h.pollWrites().length, 2);
});

test('measurement delay starts only after the kick request completes', async (t) => {
  const h = harness();
  t.after(() => h.stop());
  await h.start();
  let complete;
  h.behavior.kickWait = new Promise((resolve) => {
    complete = resolve;
  });
  await h.advance();
  assert.equal(h.timers.length, 0);
  complete();
  await flush();
  assert.equal(h.timers[0].delay, 65000);
});

test('metadata outage skips commands and recovers without advancing the phase', async (t) => {
  const h = harness();
  t.after(() => h.stop());
  await h.start();
  h.behavior.metadataError = true;
  await h.advance();
  assert.deepEqual(h.measurements(), ['read']);
  assert.equal(h.pollWrites().length, 1);
  h.behavior.metadataError = false;
  await h.advance();
  assert.deepEqual(h.measurements(), ['read', 'kick']);
});

test('malformed state is reported and the polling loop recovers', async (t) => {
  const h = harness();
  t.after(() => h.stop());
  h.behavior.state = { air: {} };
  await h.start();
  assert.equal(h.pollWrites().length, 0);
  assert.equal(h.device.available, false);
  assert(h.device.errors.some((args) => String(args[0]).includes('Invalid airSensor')));
  h.behavior.state = normalState();
  await h.advance();
  assert.equal(h.device.available, true);
  assert.equal(h.pollWrites().length, 1);
});

test('missing or nonnumeric readings preserve previous values while zero is accepted', async (t) => {
  const h = harness({ settings: { use_kick: false } });
  t.after(() => h.stop());
  h.device.values = { measure_pm10: 50, measure_pm1: 20, measure_aqi: 2 };
  h.behavior.state = { air: { airQualityLevel: null, sensors: [null, { type: 'pm2.5', value: 0 }, { type: 'pm1', value: NaN }, { type: 'unknown', value: 30 }] } };
  await h.start();
  assert.deepEqual(h.device.values, {
    measure_pm10: 50, measure_pm1: 20, measure_aqi: 2, measure_pm25: 0, status_led: true,
  });
});

test('capability write and state request failures propagate to the poll loop', async (t) => {
  const h = harness();
  t.after(() => h.stop());
  h.behavior.capabilityError = 'measure_aqi';
  await h.start();
  assert.equal(h.pollWrites().length, 0);
  assert.equal(h.device.available, false);
  delete h.behavior.capabilityError;
  h.behavior.stateError = true;
  await h.advance();
  assert.equal(h.pollWrites().length, 0);
  h.behavior.stateError = false;
  await h.advance();
  assert.equal(h.pollWrites().length, 1);
});

test('unrelated polling retains interval fallback, settings throttling and duplicate-loop guard', async (t) => {
  const h = harness({ baseOnly: true, settings: { poll_interval: 0 } });
  t.after(() => h.stop());
  await h.start();
  assert.equal(h.timers[0].delay, 1000);
  h.device.emit('poll');
  await flush();
  assert.equal(h.timers.length, 1);
  for (let i = 0; i < 59; i += 1) await h.advance();
  assert.equal(h.pollWrites().length, 1);
  await h.advance();
  assert.equal(h.pollWrites().length, 2);
  assert.equal(h.events.includes('kick'), false);
  assert.equal(h.device.settingWrites.some((values) => Object.hasOwn(values, 'product')), false);
});

test('discovery address changes retain the running loop and update its address', async (t) => {
  const h = harness();
  t.after(() => h.stop());
  await h.start();
  assert.equal(h.device.onDiscoveryResult({ id: h.device.getData().id }), true);
  assert.equal(h.device.onDiscoveryResult({ id: 'another-device' }), false);
  await h.device.onDiscoveryAvailable({ id: h.device.getData().id });
  await h.device.onDiscoveryAddressChanged({ address: '192.0.2.2' });
  assert.equal(h.device.settings.address, '192.0.2.2');
  assert.equal(h.timers.length, 1);
});

test('deletion during the measurement wait prevents any later reading', async () => {
  const h = harness();
  await h.start();
  await h.advance();
  assert.equal(h.timers[0].delay, 65000);
  await h.stop();
  assert.deepEqual(h.measurements(), ['read', 'kick']);
  assert.equal(h.timers.length, 0);
});

test('deletion during metadata request prevents a device command afterward', async () => {
  const h = harness();
  let complete;
  h.behavior.metadataWait = new Promise((resolve) => {
    complete = resolve;
  });
  await h.start();
  await h.device.onDeleted();
  complete();
  await h.device.loop;
  assert.deepEqual(h.measurements(), []);
  assert.equal(h.timers.length, 0);
});

test('kick API awaits HTTP completion and propagates rejection', async () => {
  let complete;
  let settled = false;
  const request = new Promise((resolve) => {
    complete = resolve;
  });
  const API = load('lib/bleboxapi.js', {
    './util.js': {
      sendGetCommand(endpoint, address) {
        assert.equal(endpoint, '/s/kick');
        assert.equal(address, '192.0.2.1');
        return request;
      },
    },
  });
  const call = new API().airSensorGetKick('192.0.2.1').then(() => {
    settled = true;
  });
  await flush();
  assert.equal(settled, false);
  complete({});
  await call;
  assert.equal(settled, true);
  const FailedAPI = load('lib/bleboxapi.js', {
    './util.js': {
      sendGetCommand: async () => {
        throw new Error('HTTP timeout');
      },
    },
  });
  await assert.rejects(new FailedAPI().airSensorGetKick('192.0.2.1'), /HTTP timeout/);
});

for (const [apiLevel, endpoint] of [['20191112', '/api/air/state'], ['20200831', '/state'], ['20200229', '/state'], ['new-firmware', '/state']]) {
  test(`retains airSensor endpoint for API ${apiLevel}`, async () => {
    const API = load('lib/bleboxapi.js', {
      './util.js': {
        sendGetCommand: async (actual) => {
          assert.equal(actual, endpoint); return normalState();
        },
      },
    });
    const state = await new API().airSensorGetState('192.0.2.1', apiLevel);
    assert.equal(state.air.airQualityLevel, 3);
  });
}

for (const method of [1, 2]) {
  test(`pairing method ${method} retains identity format and settings`, async () => {
    const metadata = {
      id: 'hardware-id', type: 'airSensor', product: 'airSensor', deviceName: 'Air', apiLevel: '20200831', hv: '1', fv: '1',
    };
    class Driver {

      log() {}

    }
    class API {

      async getDeviceState() {
        return metadata;
      }

    }
    const Base = load('lib/bleboxdriver_v2.js', { homey: { Driver }, './bleboxapi.js': API });
    const Air = load('drivers/airsensor/driver.js', { '../../lib/bleboxdriver_v2.js': Base });
    const driver = new Air();
    driver.homey = { discovery: { getStrategy: () => ({ getDiscoveryResults: () => ({ one: { id: 'discovery-id', address: '192.0.2.1' } }) }) } };
    await driver.onInit();
    const handlers = {};
    await driver.onPair({
      setHandler(name, handler) {
        handlers[name] = handler;
      },
      async emit() {
        return null;
      },
    });
    await handlers.methodChanged(method);
    await handlers.ipChanged('192.0.2.1');
    const devices = await handlers.list_devices();
    assert.equal(devices.length, 1);
    assert.equal(devices[0].data.id, method === 1 ? 'discovery-id' : 'bbx-hardware-id');
    assert.equal(devices[0].settings.polling_enabled, 'Yes');
    assert.equal(devices[0].settings.poll_interval, 60000);
    assert.equal(devices[0].settings.webhooks_enabled, 'No');
  });
}

test('existing fork device gains LED control without replacing capabilities or settings', async () => {
  const h = harness({ capabilities: [...pmCapabilities, 'measure_aqi'], settings: { polling_enabled: 'No' } });
  const originalSettings = { ...h.device.settings };
  await h.start();
  await h.start();
  assert.deepEqual(h.device.additions, ['status_led']);
  assert.deepEqual(h.device.settings, originalSettings);
  assert.equal(h.device.values.status_led, true);
  await h.device.capabilityListeners.status_led(false);
  assert.equal(h.device.values.status_led, false);
  assert.deepEqual(h.measurements(), []);
});

for (const enabled of [0, 1, false, true]) {
  test(`reads LED state ${enabled} without writing device settings`, async (t) => {
    const h = harness();
    t.after(() => h.stop());
    h.behavior.settingsState = ledSettings(enabled);
    await h.start();
    assert.equal(h.device.values.status_led, enabled === 1 || enabled === true);
    assert.equal(h.events.some((event) => event.startsWith('led:write:')), false);
  });
}

test('external LED changes synchronize on measurements without changing kick timing', async (t) => {
  const h = harness();
  t.after(() => h.stop());
  await h.start();
  h.behavior.ledEnabled = 0;
  await h.advance();
  assert.equal(h.device.values.status_led, true);
  assert.equal(h.events.filter((event) => event === 'led:read').length, 1);
  await h.advance();
  assert.equal(h.device.values.status_led, false);
  assert.deepEqual(h.measurements(), ['read', 'kick', 'read']);
});

test('unsupported or failing settings reads preserve LED state and air measurements', async (t) => {
  const h = harness({ settings: { use_kick: false } });
  t.after(() => h.stop());
  await h.start();
  for (const state of [null, {}, ledSettings('0'), ledSettings(2)]) {
    h.behavior.settingsState = state;
    await h.advance();
    assert.equal(h.device.values.status_led, true);
    assert.equal(h.device.getAvailable(), true);
  }
  h.behavior.settingsError = true;
  await h.advance();
  assert.equal(h.device.values.measure_aqi, 3);
  assert.equal(h.device.values.status_led, true);
  assert.equal(h.device.getAvailable(), true);
  assert.equal(h.pollWrites().length, 6);
  h.behavior.settingsError = false;
  delete h.behavior.settingsState;
  h.behavior.ledEnabled = 0;
  await h.advance();
  assert.equal(h.device.values.status_led, false);
});

test('LED commands await confirmation and failures retain the previous state', async () => {
  const h = harness({ settings: { polling_enabled: 'No' } });
  await h.start();
  let complete;
  h.behavior.ledWriteWait = new Promise((resolve) => {
    complete = resolve;
  });
  let settled = false;
  const command = h.device.capabilityListeners.status_led(false).then(() => {
    settled = true;
  });
  await flush();
  assert.equal(settled, false);
  assert.equal(h.device.values.status_led, true);
  complete();
  await command;
  assert.equal(h.device.values.status_led, false);
  h.behavior.ledWriteError = true;
  await assert.rejects(h.device.capabilityListeners.status_led(true), /Settings write failed/);
  assert.equal(h.device.values.status_led, false);
  h.behavior.ledWriteError = false;
  await h.device.capabilityListeners.status_led(true);
  assert.equal(h.device.values.status_led, true);
  assert.deepEqual(h.measurements(), []);
});

test('LED writes read back an empty response and reject unconfirmed changes', async () => {
  const h = harness({ settings: { polling_enabled: 'No' } });
  await h.start();
  h.behavior.ledWriteState = {};
  await h.device.capabilityListeners.status_led(false);
  assert.equal(h.device.values.status_led, false);
  assert.deepEqual(h.events.slice(-2), ['led:write:false', 'led:read']);
  h.behavior.settingsState = ledSettings('1');
  await assert.rejects(h.device.capabilityListeners.status_led(true), /valid status LED state/);
  assert.equal(h.device.values.status_led, false);
  h.behavior.ledWriteState = ledSettings(0);
  await assert.rejects(h.device.capabilityListeners.status_led(true), /did not apply/);
  assert.equal(h.device.values.status_led, false);
});

test('pending LED reads cannot overwrite a newer command and writes remain ordered', async () => {
  const h = harness({ settings: { polling_enabled: 'No' } });
  await h.start();
  let complete;
  h.behavior.settingsWait = new Promise((resolve) => {
    complete = resolve;
  });
  const refresh = h.device.syncStatusLed();
  await flush();
  const off = h.device.capabilityListeners.status_led(false);
  const on = h.device.capabilityListeners.status_led(true);
  await flush();
  assert.equal(h.events.some((event) => event.startsWith('led:write:')), false);
  complete();
  await Promise.all([refresh, off, on]);
  assert.equal(h.device.values.status_led, true);
  assert.deepEqual(h.events.slice(-3), ['led:read', 'led:write:false', 'led:write:true']);
});

test('deletion prevents queued LED commands', async () => {
  const h = harness({ settings: { polling_enabled: 'No' } });
  await h.start();
  let complete;
  h.behavior.settingsWait = new Promise((resolve) => {
    complete = resolve;
  });
  const refresh = h.device.syncStatusLed();
  await flush();
  const command = h.device.capabilityListeners.status_led(false);
  await h.device.onDeleted();
  complete();
  await refresh;
  await assert.rejects(command, /deleted/);
  assert.equal(h.events.some((event) => event.startsWith('led:write:')), false);
});

test('LED API reads settings and posts only the selected LED flag', async () => {
  const calls = [];
  let fail = false;
  const API = load('lib/bleboxapi.js', {
    './util.js': {
      async sendGetCommand(endpoint, address) {
        calls.push({ endpoint, address });
        if (fail) throw new Error('Settings read timeout');
        return ledSettings(1);
      },
      async sendPostCommand(endpoint, address, body) {
        calls.push({ endpoint, address, body: JSON.parse(JSON.stringify(body)) });
        if (fail) throw new Error('Settings write timeout');
        return ledSettings(body.settings.statusLed.enabled);
      },
    },
  });
  const api = new API();
  assert.equal((await api.airSensorGetSettings('192.0.2.1')).settings.statusLed.enabled, 1);
  for (const enabled of [true, false]) {
    assert.equal((await api.airSensorSetStatusLed('192.0.2.1', enabled)).settings.statusLed.enabled, enabled ? 1 : 0);
  }
  assert.deepEqual(calls, [
    { endpoint: '/api/settings/state', address: '192.0.2.1' },
    { endpoint: '/api/settings/set', address: '192.0.2.1', body: ledSettings(1) },
    { endpoint: '/api/settings/set', address: '192.0.2.1', body: ledSettings(0) },
  ]);
  fail = true;
  await assert.rejects(api.airSensorGetSettings('192.0.2.1'), /Settings read timeout/);
  await assert.rejects(api.airSensorSetStatusLed('192.0.2.1', true), /Settings write timeout/);
});

test('generated manifest retains fork IDs, features and matching package versions', () => {
  const read = (file) => JSON.parse(fs.readFileSync(path.join(root, file), 'utf8'));
  const app = read('app.json');
  const air = app.drivers.find((driver) => driver.id === 'airsensor');
  const flatten = (items) => (items || []).flatMap((item) => (item.children ? flatten(item.children) : [item]));
  assert.equal(app.id, 'eu.blebox');
  assert.equal(air.class, 'sensor');
  assert.deepEqual(air.capabilities, airCapabilities);
  assert.equal(app.capabilities.status_led.type, 'boolean');
  assert.equal(app.capabilities.status_led.getable, true);
  assert.equal(app.capabilities.status_led.setable, true);
  assert.equal(app.capabilities.status_led.uiComponent, 'toggle');
  const settings = flatten(air.settings);
  assert.equal(settings.find((setting) => setting.id === 'use_kick').value, true);
  assert.equal(settings.find((setting) => setting.id === 'delay_after_kick').value, 65);
  assert(app.drivers.some((driver) => driver.id === 'rollerGate'));
  assert.equal(app.version, read('.homeycompose/app.json').version);
  assert.equal(app.version, read('package.json').version);
  assert.equal(app.version, read('package-lock.json').version);
  assert.equal(app.version, read('package-lock.json').packages[''].version);
});
