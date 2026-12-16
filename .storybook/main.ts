// This file has been automatically migrated to valid ESM format by Storybook.
import { globSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "path";

import { StorybookConfig } from "@storybook/angular";
import remarkGfm from "remark-gfm";
import TsconfigPathsPlugin from "tsconfig-paths-webpack-plugin";

const require = createRequire(import.meta.url);

// Sidebar groups follow CODEOWNERS. Directories must not overlap, or a story is indexed twice.
function group(titlePrefix: string, ...directories: string[]) {
  return directories.map((directory) => ({
    directory: `../${directory}`,
    files: "**/*.@(mdx|stories.@(js|jsx|ts|tsx))",
    titlePrefix,
  }));
}

// Tags each story with the client its file lives in, for the sidebar tag filter.
const CLIENT_TAGS: [RegExp, string][] = [
  [/\/(apps\/web|bitwarden_license\/bit-web)\//, "web"],
  [/\/(apps\/browser|bitwarden_license\/bit-browser)\//, "browser"],
  [/\/(apps\/desktop|bitwarden_license\/bit-desktop)\//, "desktop"],
];

const stories = [
  ...group("", "libs/storybook/src", "libs/components/src"),
  ...group(
    "Admin Console",
    "apps/web/src/app/admin-console",
    "bitwarden_license/bit-web/src/app/admin-console",
  ),
  ...group(
    "Auth",
    "apps/web/src/app/auth",
    "bitwarden_license/bit-web/src/app/auth",
    "libs/angular/src/auth",
    "libs/auth/src",
  ),
  ...group("Autofill", "apps/browser/src/autofill"),
  ...group(
    "Billing",
    "apps/web/src/app/billing",
    "bitwarden_license/bit-web/src/app/billing",
    "libs/angular/src/billing",
    "libs/pricing/src",
    "libs/subscription/src",
  ),
  ...group(
    "DIRT",
    "apps/browser/src/dirt",
    "apps/web/src/app/dirt",
    "bitwarden_license/bit-web/src/app/dirt",
    "libs/dirt/card/src",
  ),
  ...group("PAM", "apps/web/src/app/pam", "bitwarden_license/bit-web/src/app/pam"),
  ...group("Providers", "bitwarden_license/bit-web/src/app/providers"),
  ...group("Secrets Manager", "bitwarden_license/bit-web/src/app/secrets-manager"),
  ...group("Tools", "apps/browser/src/tools", "libs/importer/src", "libs/tools/send/send-ui/src"),
  ...group(
    "UI Foundation",
    "apps/browser/src/platform/popup/layout",
    "apps/browser/src/popup/components/extension-anon-layout-wrapper",
    "apps/web/src/app/layouts",
  ),
  ...group("Vault", "apps/browser/src/vault", "apps/web/src/app/vault", "libs/vault/src"),
];

// Fail fast when a story lives outside every group, since Storybook would silently skip it.
const unlisted = globSync("{apps,bitwarden_license,libs}/**/*.{mdx,stories.ts}", {
  cwd: join(import.meta.dirname, ".."),
  exclude: (path) => path.includes("node_modules"),
}).filter((file) => !stories.some(({ directory }) => file.startsWith(`${directory.slice(3)}/`)));
if (unlisted.length > 0) {
  throw new Error(`Add these stories to a group in .storybook/main.ts:\n${unlisted.join("\n")}`);
}

const config: StorybookConfig = {
  stories,
  experimental_indexers: async (indexers = []) =>
    indexers.map((indexer) => ({
      ...indexer,
      createIndex: async (fileName, options) => {
        const entries = await indexer.createIndex(fileName, options);
        const client = CLIENT_TAGS.find(([path]) => path.test(fileName))?.[1];
        return client
          ? entries.map((entry) => ({ ...entry, tags: [...(entry.tags ?? []), client] }))
          : entries;
      },
    })),
  addons: [
    getAbsolutePath("@storybook/addon-links"),
    getAbsolutePath("@storybook/addon-a11y"),
    getAbsolutePath("@storybook/addon-designs"),
    getAbsolutePath("@storybook/addon-themes"),
    {
      // @storybook/addon-docs is part of @storybook/addon-essentials

      name: getAbsolutePath("@storybook/addon-docs"),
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
    name: getAbsolutePath("@storybook/angular"),
    options: {},
  },
  core: {
    disableTelemetry: true,
  },
  env: (config) => ({
    ...config,
    FLAGS: JSON.stringify({}),
  }),
  webpackFinal: async (config, { configType }) => {
    if (config.resolve) {
      config.resolve.plugins = [new TsconfigPathsPlugin()] as any;
      config.resolve.fallback = {
        ...config.resolve.fallback,
        path: require.resolve("path-browserify"),
      };
    }
    return config;
  },
  docs: {},
  staticDirs: [
    "../apps/web/src/images",
    // Component templates reference images via relative paths like `../../../images/foo.png`,
    // which the browser resolves against the iframe's root URL as `/images/foo.png`. The entry
    // above only serves these files at the root (e.g. `/foo.png`), so this second entry mirrors
    // the same directory under `/images` too.
    { from: "../apps/web/src/images", to: "/images" },
    { from: "../libs/angular/src/billing/images/premium", to: "/images/premium" },
  ],
  refs: (config, { configType }) => {
    if (configType === "PRODUCTION") {
      const autofillUrl = process.env.AUTOFILL_CHROMATIC_URL;

      return {
        autofill: {
          /**
           * If we don't have a chromatic URL for the current branch's build, default to `main`
           * and include it in the sidebar title to notify users that they're not looking at the
           * current branch's stories
           */
          title: `Autofill Components ${autofillUrl ? "" : "(main)"}`,
          url: autofillUrl ?? "https://main--695ffc4bef53d3a5ae4c8067.chromatic.com",
        },
      };
    }

    // Only use storybook composition if we're running the script for both storybooks
    if (process.env.STORYBOOK_DEV === "combined") {
      return {
        autofill: {
          title: "Autofill Components",
          url: "http://localhost:6007",
        },
      };
    }

    return {
      autofill: {
        disable: true,
      },
    };
  },
};

export default config;

// Recommended for mono-repositories
function getAbsolutePath(value: string): any {
  return dirname(require.resolve(join(value, "package.json")));
}
