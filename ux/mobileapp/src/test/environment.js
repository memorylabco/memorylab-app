const NativeEnvironment = require(require('jest-expo/jest-preset').testEnvironment);
const { globals: onThePhone } = require('../../../agent/hermes/globals.json');

// Jest runs a timed-out test's after-hooks while its body runs on, and the body then acts on the next test's screen.
class Environment extends NativeEnvironment {
  bodies = new WeakMap();

  constructor(config, context) {
    super(config, context);
    // Node's Intl has more than the phone's.
    const { Intl } = this.global;
    for (const name of Object.getOwnPropertyNames(Intl)) if (!onThePhone.Intl.members.includes(name)) delete Intl[name];
    // Jest's fake timers put back the Intl there was when they were made.
    this.fakeTimersModern = new this.fakeTimersModern.constructor({ config: config.projectConfig, global: this.global });
  }

  async handleTestEvent(event, state) {
    await super.handleTestEvent?.(event, state);
    if (event.name === 'test_fn_start') this.track(event.test);
    if (event.name === 'test_fn_failure' || event.name === 'test_fn_success') await this.settled(event.test, state.testTimeout);
  }

  track(test) {
    const fn = test.fn;
    if (fn.length > 0 || fn.constructor?.name === 'GeneratorFunction') return;
    const bodies = this.bodies;
    test.fn = function () {
      const result = fn.call(this);
      if (typeof result?.then !== 'function') return result;
      // A thenable such as React's act runs its work on each call of then.
      const body = Promise.resolve(result);
      bodies.set(test, body);
      return body;
    };
  }

  async settled(test, limit) {
    const body = this.bodies.get(test);
    if (!body) return;
    let timer;
    await Promise.race([Promise.allSettled([body]), new Promise((resolve) => (timer = setTimeout(resolve, limit)))]);
    clearTimeout(timer);
  }
}

module.exports = Environment;
