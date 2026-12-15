import { createRequire } from "module";
import { dirname, join, resolve } from "path";
import { fileURLToPath } from "url";

import type { StorybookConfigWebpack } from "@storybook/builder-webpack5";
import remarkGfm from "remark-gfm";
import type { StorybookConfig as StorybookCoreConfig } from "storybook/internal/types";
import TsconfigPathsPlugin from "tsconfig-paths-webpack-plugin";

type StorybookConfig = Omit<StorybookCoreConfig, keyof StorybookConfigWebpack> &
  StorybookConfigWebpack;

const require = createRequire(import.meta.url);
const configDirectory = dirname(fileURLToPath(import.meta.url));
const browserTsconfigPath = resolve(configDirectory, "../../../../../tsconfig.json");

const getAbsolutePath = (value: string): string =>
  dirname(require.resolve(join(value, "package.json")));

const config: StorybookConfig = {
  stories: ["../lit-stories/**/*.lit-stories.@(js|jsx|ts|tsx)", "../lit-stories/**/*.mdx"],
  addons: [
    getAbsolutePath("@storybook/addon-links"),
    getAbsolutePath("@storybook/addon-a11y"),
    getAbsolutePath("@storybook/addon-designs"),
    {
      name: "@storybook/addon-docs",
      options: {
        mdxPluginOptions: {
          mdxCompileOptions: {
            remarkPlugins: [remarkGfm],
          },
        },
      },
    },
  ],
  framework: {
    name: join(configDirectory, "framework"),
    options: {},
  },
  core: {
    disableTelemetry: true,
  },
  env: (existingConfig) => ({
    ...existingConfig,
    FLAGS: JSON.stringify({}),
  }),
  webpackFinal: async (config) => {
    config.module = config.module ?? {};
    config.module.rules = [
      ...(config.module.rules ?? []),
      {
        test: /\.tsx?$/,
        exclude: /node_modules/,
        loader: require.resolve("ts-loader"),
        options: {
          configFile: browserTsconfigPath,
          transpileOnly: true,
        },
      },
    ];
    config.resolve = config.resolve ?? {};
    config.resolve.extensions = [...(config.resolve.extensions ?? []), ".ts", ".tsx"];
    config.resolve.plugins = [
      ...(config.resolve.plugins ?? []),
      new TsconfigPathsPlugin({ configFile: browserTsconfigPath }),
    ];
    return config;
  },
};

export default config;
