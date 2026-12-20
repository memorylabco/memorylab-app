// The phone's Metro config, which hermes/run.mjs bundles with. sql.js requires node:fs and node:crypto only under Node.
const config = require('../../mobileapp/metro.config.js');

const resolveRequest = config.resolver.resolveRequest;
module.exports = {
  ...config,
  resolver: {
    ...config.resolver,
    resolveRequest: (context, moduleName, platform) =>
      context.originModulePath.endsWith('sql-asm.js') && moduleName.startsWith('node:')
        ? { type: 'empty' }
        : resolveRequest(context, moduleName, platform),
  },
};
