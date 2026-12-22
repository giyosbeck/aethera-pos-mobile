module.exports = function (api) {
  api.cache(true);
  return {
    // NativeWind compiles `className` to native styles; its JSX runtime must wrap every component.
    presets: [['babel-preset-expo', { jsxImportSource: 'nativewind' }], 'nativewind/babel'],
  };
};
