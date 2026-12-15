/**
 * Storybook framework preset pairing the web-components renderer with the webpack5 builder.
 * Storybook does not publish a web-components webpack5 framework, so this local preset fills that
 * role; TypeScript compilation is configured in the parent `main.ts` via `webpackFinal`.
 *
 * Storybook loads a framework's preset from the extensionless path `<framework>/preset`, which
 * only resolves through its CommonJS `require` fallback; this file is therefore CommonJS `.js`.
 */
module.exports = {
  core: {
    builder: require.resolve("@storybook/builder-webpack5"),
    renderer: require.resolve("@storybook/web-components/preset"),
  },
};
