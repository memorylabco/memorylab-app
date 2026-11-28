const path = require('node:path');
const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);

// The phone and ux/storage each install drizzle-orm, and the driver and the schema must share one copy.
const fromApp = path.join(__dirname, 'package.json');
config.resolver.resolveRequest = (context, moduleName, platform) =>
  context.resolveRequest(
    /^drizzle-orm($|\/)/.test(moduleName) ? { ...context, originModulePath: fromApp } : context,
    moduleName,
    platform,
  );

module.exports = config;
