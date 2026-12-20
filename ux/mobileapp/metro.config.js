const path = require('node:path');
const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);

// The phone and ux/storage each install drizzle-orm, and the driver and the schema must share one copy.
const fromApp = path.join(__dirname, 'package.json');
const drizzle = /^drizzle-orm($|\/)/;

// LangChain's packages build for a browser or for Node, and the phone has no Node.
const langChain = /^(@langchain\/|langsmith($|\/))/;
const inLangChain = /[/\\]node_modules[/\\](@langchain[/\\]|langsmith[/\\])/;

config.resolver.resolveRequest = (context, moduleName, platform) => {
  // LangGraph's interrupt() finds its run through AsyncLocalStorage, which Hermes lacks.
  if (moduleName === 'node:async_hooks') return context.resolveRequest(context, '@memorylab/agent/asyncLocalStorage', platform);
  if (drizzle.test(moduleName)) return context.resolveRequest({ ...context, originModulePath: fromApp }, moduleName, platform);
  if (langChain.test(moduleName) || inLangChain.test(context.originModulePath)) {
    const unstable_conditionNames = [...context.unstable_conditionNames, 'browser'];
    return context.resolveRequest({ ...context, unstable_conditionNames }, moduleName, platform);
  }
  return context.resolveRequest(context, moduleName, platform);
};

module.exports = config;
