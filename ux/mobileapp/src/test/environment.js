const NativeEnvironment = require(require('jest-expo/jest-preset').testEnvironment);

// Jest runs a timed-out test's after-hooks while its body runs on, and the body then acts on the next test's screen.
class Environment extends NativeEnvironment {
  async handleTestEvent(event, state) {
    await super.handleTestEvent?.(event, state);
    if (event.name === 'test_fn_start') this.track(event.test);
    if (event.name === 'test_fn_failure' || event.name === 'test_fn_success') await this.settled(state.testTimeout);
  }

  track(test) {
    this.body = undefined;
    const fn = test.fn;
    if (fn.length > 0) return;
    const env = this;
    test.fn = function () {
      env.body = fn.call(this);
      return env.body;
    };
  }

  async settled(limit) {
    if (typeof this.body?.then !== 'function') return;
    let timer;
    await Promise.race([Promise.allSettled([this.body]), new Promise((resolve) => (timer = setTimeout(resolve, limit)))]);
    clearTimeout(timer);
  }
}

module.exports = Environment;
