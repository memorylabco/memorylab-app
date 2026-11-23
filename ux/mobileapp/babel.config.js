module.exports = function (api) {
  api.cache(true);
  return {
    // npm nests babel-preset-expo inside expo here.
    presets: [require.resolve('babel-preset-expo', { paths: [require.resolve('expo/package.json')] })],
    // Drizzle's migrations import their SQL files as strings.
    plugins: [['inline-import', { extensions: ['.sql'] }]],
  };
};
