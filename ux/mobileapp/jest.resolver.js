const presetResolver = require(require('jest-expo/jest-preset').resolver);

// The phone and ux/storage each install drizzle-orm, and the driver and the schema must share one copy.
module.exports = (request, options) =>
  presetResolver(request, /^drizzle-orm($|\/)/.test(request) ? { ...options, basedir: __dirname } : options);
