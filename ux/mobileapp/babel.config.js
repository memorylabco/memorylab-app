module.exports = function (api) {
  api.cache(true);
  return {
    // npm nests babel-preset-expo inside expo here.
    presets: [require.resolve('babel-preset-expo', { paths: [require.resolve('expo/package.json')] })],
  };
};
