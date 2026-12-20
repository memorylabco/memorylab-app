const NativeEnvironment = require(require('jest-expo/jest-preset').testEnvironment);

// Jest runs a timed-out test's after-hooks while its body runs on, and the body then acts on the next test's screen.
class Environment extends NativeEnvironment {
  bodies = new WeakMap();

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
