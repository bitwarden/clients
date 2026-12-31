const fs = require("fs");
const path = require("path");
const webpack = require("webpack");
const { merge } = require("webpack-merge");
const HtmlWebpackPlugin = require("html-webpack-plugin");
const MiniCssExtractPlugin = require("mini-css-extract-plugin");
const CopyWebpackPlugin = require("copy-webpack-plugin");
const { AngularWebpackPlugin } = require("@ngtools/webpack");
const TerserPlugin = require("terser-webpack-plugin");
const TsconfigPathsPlugin = require("tsconfig-paths-webpack-plugin");
const { EnvironmentPlugin, DefinePlugin } = require("webpack");
const configurator = require(path.resolve(__dirname, "config/config"));

// Desktop runs on a pinned Electron whose Chromium/V8 natively provides everything core-js
// would polyfill here (explicit resource management, Uint8Array base64/hex, ...). Shared
// libs such as libs/common still import core-js for the browser extension and web, so
// replace every core-js module with a no-op instead of shipping the polyfills.
const coreJsNoOpPlugin = new webpack.NormalModuleReplacementPlugin(
  /^core-js(\/.*)?$/,
  path.resolve(__dirname, "webpack/empty-module.js"),
);

module.exports.getEnv = function getEnv() {
  const NODE_ENV = process.env.NODE_ENV == null ? "development" : process.env.NODE_ENV;
  const ENV = process.env.ENV == null ? "development" : process.env.ENV;

  return { NODE_ENV, ENV };
};

const DEFAULT_PARAMS = {
  outputPath: process.env.OUTPUT_PATH
    ? path.isAbsolute(process.env.OUTPUT_PATH)
      ? process.env.OUTPUT_PATH
      : path.resolve(__dirname, process.env.OUTPUT_PATH)
    : path.resolve(__dirname, "build"),
};

/**
 * @param {{
 *  configName: string;
 *  renderer: {
 *    entry: string;
 *    entryModule: string;
 *    tsConfig: string;
 *  };
 *  main: {
 *    entry: string;
 *    tsConfig: string;
 *  };
 *  preload: {
 *    entry: string;
 *    tsConfig: string;
 *  };
 *  outputPath?: string;
 *  importAliases?: import("webpack").ResolveOptions["alias"];
 * }} params
 */
module.exports.buildConfig = function buildConfig(params) {
  params = { ...DEFAULT_PARAMS, ...params };
  const { NODE_ENV, ENV } = module.exports.getEnv();

  console.log(`Building ${params.configName} Desktop App`);

  const envConfig = configurator.load(NODE_ENV, process.env.CHANNEL);
  configurator.log(envConfig);

  const commonConfig = {
    resolve: {
      extensions: [".tsx", ".ts", ".js"],
      symlinks: false,
      modules: [
        path.resolve(__dirname, "../../node_modules"),
        path.resolve(process.cwd(), "node_modules"),
      ],
      alias: params.importAliases,
    },
  };

  // Pick up locally linked @bitwarden packages (notably the SDK) on `--watch`:
  //  - unmanagedPaths: content-hash them instead of trusting package.json version,
  //    which a local build never bumps. Mirrors apps/web and apps/browser.
  //  - poll: resolve.symlinks is false, so the native macOS watcher misses changes
  //    made at the symlink's real path. Gated on a local symlink since polling has a
  //    real CPU cost on registry installs.
  const sdkLinkPaths = [
    path.resolve(__dirname, "../../node_modules/@bitwarden/sdk-internal"),
    path.resolve(process.cwd(), "node_modules/@bitwarden/sdk-internal"),
  ];
  const isLocalLinkedSdk = sdkLinkPaths.some((p) => {
    try {
      return fs.lstatSync(p).isSymbolicLink();
    } catch {
      return false;
    }
  });
  const localSdkWatch = {
    snapshot: {
      unmanagedPaths: [path.resolve(__dirname, "../../node_modules/@bitwarden/")],
    },
    ...(isLocalLinkedSdk ? { watchOptions: { poll: 1000 } } : {}),
  };

  const getOutputConfig = (isDev) => ({
    filename: "[name].js",
    path: params.outputPath,
    ...(isDev && { devtoolModuleFilenameTemplate: "[absolute-resource-path]" }),
  });

  const mainConfig = {
    name: "main",
    mode: NODE_ENV,
    ...localSdkWatch,
    target: "electron-main",
    node: {
      __dirname: false,
      __filename: false,
    },
    entry: {
      main: params.main.entry,
    },
    optimization: {
      minimize: false,
    },
    output: {
      ...getOutputConfig(NODE_ENV === "development"),
      // The renderer shares the output path and lazy-loads the same modules (e.g. the SDK
      // .wasm), so equal chunk names would overwrite each other.
      chunkFilename: "main/[name].js",
    },
    devtool: NODE_ENV === "development" ? "cheap-source-map" : false,
    module: {
      rules: [
        {
          test: /\.tsx?$/,
          use: {
            loader: "ts-loader",
            options: { configFile: params.main.tsConfig },
          },
          exclude: /node_modules\/(?!(@bitwarden)\/).*/,
        },
        {
          test: /\.node$/,
          loader: "node-loader",
        },
      ],
    },
    experiments: {
      asyncWebAssembly: true,
    },
    resolve: {
      ...commonConfig.resolve,
      plugins: [new TsconfigPathsPlugin({ configFile: params.main.tsConfig })],
    },
    plugins: [
      coreJsNoOpPlugin,
      new CopyWebpackPlugin({
        patterns: [
          path.resolve(__dirname, "src/package.json"),
          // For beta builds (CHANNEL=beta), *_beta.{png,ico} variants overwrite their
          // default siblings so the runtime tray/window icons resolve to beta assets
          // without any code changes. Non-beta builds filter *_beta.* out entirely.
          {
            from: path.resolve(__dirname, "src/images"),
            to: "images",
            filter: (resourcePath) =>
              !/_beta\.(png|ico)$/.test(resourcePath) && !/_dev\.png$/.test(resourcePath),
          },
          // Development builds ship the DEV-badged icon so a client running from
          // source is distinguishable in the dock and taskbar.
          ...(NODE_ENV === "development"
            ? [
                {
                  context: path.resolve(__dirname, "src/images"),
                  from: "*_dev.png",
                  to: "images",
                },
              ]
            : []),
          ...(process.env.CHANNEL === "beta"
            ? [
                {
                  context: path.resolve(__dirname, "src/images"),
                  from: "*_beta.{png,ico}",
                  to({ absoluteFilename }) {
                    return path.join(
                      "images",
                      path.basename(absoluteFilename).replace("_beta", ""),
                    );
                  },
                  force: true,
                },
              ]
            : []),
          {
            from: path.resolve(__dirname, "../../libs/angular/src/billing/images/premium"),
            to: "images/premium",
          },
          { from: path.resolve(__dirname, "src/locales"), to: "locales" },
        ],
      }),
      new DefinePlugin({
        BIT_ENVIRONMENT: JSON.stringify(NODE_ENV),
      }),
      new EnvironmentPlugin({
        FLAGS: envConfig.flags,
        DEV_FLAGS: NODE_ENV === "development" ? envConfig.devFlags : {},
      }),
    ],
    externals: {
      "electron-reload": "commonjs2 electron-reload",
      "@bitwarden/desktop-napi": "commonjs2 @bitwarden/desktop-napi",
    },
  };

  const preloadConfig = {
    name: "preload",
    mode: NODE_ENV,
    ...localSdkWatch,
    target: "electron-preload",
    node: {
      __dirname: false,
      __filename: false,
    },
    entry: {
      preload: params.preload.entry,
    },
    optimization: {
      minimize: false,
    },
    output: getOutputConfig(NODE_ENV === "development"),
    devtool: NODE_ENV === "development" ? "cheap-source-map" : false,
    module: {
      rules: [
        {
          test: /\.tsx?$/,
          use: {
            loader: "ts-loader",
            options: { configFile: params.preload.tsConfig },
          },
          exclude: /node_modules\/(?!(@bitwarden)\/).*/,
        },
      ],
    },
    resolve: {
      ...commonConfig.resolve,
      plugins: [new TsconfigPathsPlugin({ configFile: params.preload.tsConfig })],
    },
    plugins: [
      coreJsNoOpPlugin,
      new DefinePlugin({
        BIT_ENVIRONMENT: JSON.stringify(NODE_ENV),
      }),
    ],
  };

  const rendererConfig = {
    name: "renderer",
    mode: NODE_ENV,
    ...localSdkWatch,
    devtool: "source-map",
    target: "web",
    node: {
      __dirname: false,
    },
    entry: {
      "app/main": params.renderer.entry,
    },
    output: {
      filename: "[name].js",
      path: params.outputPath,
    },
    optimization: {
      minimizer: [
        new TerserPlugin({
          terserOptions: {
            // Replicate Angular CLI behaviour
            compress: {
              global_defs: {
                ngDevMode: false,
                ngI18nClosureMode: false,
              },
            },
          },
        }),
      ],
      splitChunks: {
        cacheGroups: {
          commons: {
            test: /[\\/]node_modules[\\/]/,
            name: "app/vendor",
            chunks: (chunk) => {
              return chunk.name === "app/main";
            },
          },
        },
      },
    },
    module: {
      rules: [
        {
          test: /\.[cm]?js$/,
          exclude: /\.wasm\.js$/,
          use: [
            {
              loader: "babel-loader",
              options: {
                configFile: path.resolve(__dirname, "../../babel.config.json"),
              },
            },
          ],
        },
        {
          test: /\.[jt]sx?$/,
          loader: "@ngtools/webpack",
        },
        {
          test: /\.(html)$/,
          loader: "html-loader",
        },
        {
          test: /.(ttf|otf|eot|svg|woff(2)?)(\?[a-z0-9]+)?$/,
          exclude: /loading.svg/,
          generator: {
            filename: "fonts/[name].[contenthash][ext]",
          },
          type: "asset/resource",
        },
        {
          test: /\.(jpe?g|png|gif|svg)$/i,
          exclude: /.*(bwi-font)\.svg/,
          generator: {
            filename: "images/[name][ext]",
          },
          type: "asset/resource",
        },
        {
          // Component stylesheets (`styleUrl`). Angular inlines these into each component, so they're
          // returned as a string instead of being extracted into the global stylesheet.
          test: /\.s?css$/,
          resourceQuery: /ngResource/,
          use: [
            { loader: "css-loader", options: { exportType: "string" } },
            {
              loader: "postcss-loader",
              options: { postcssOptions: { config: path.resolve(__dirname, "postcss.config.js") } },
            },
          ],
        },
        {
          // Adds Sass in front of the rule above; webpack chains the loaders of every matching rule.
          test: /\.scss$/,
          resourceQuery: /ngResource/,
          use: ["sass-loader"],
        },
        {
          test: /\.css$/,
          resourceQuery: { not: [/ngResource/] },
          use: [
            {
              loader: MiniCssExtractPlugin.loader,
            },
            "css-loader",
            "resolve-url-loader",
            {
              loader: "postcss-loader",
              options: {
                sourceMap: true,
              },
            },
          ],
        },
        {
          test: /\.scss$/,
          resourceQuery: { not: [/ngResource/] },
          use: [
            {
              loader: MiniCssExtractPlugin.loader,
              options: {
                publicPath: "../",
              },
            },
            "css-loader",
            "resolve-url-loader",
            {
              loader: "sass-loader",
              options: {
                sourceMap: true,
              },
            },
          ],
        },
        // Hide System.import warnings. ref: https://github.com/angular/angular/issues/21560
        {
          test: /[\/\\]@angular[\/\\].+\.js$/,
          parser: { system: true },
        },
      ],
    },
    experiments: {
      asyncWebAssembly: true,
    },
    resolve: {
      ...commonConfig.resolve,
      fallback: {
        path: require.resolve("path-browserify"),
        fs: false,
      },
      plugins: [new TsconfigPathsPlugin({ configFile: params.renderer.tsConfig })],
    },
    plugins: [
      coreJsNoOpPlugin,
      new AngularWebpackPlugin({
        tsconfig: params.renderer.tsConfig,
        entryModule: params.renderer.entryModule,
        sourceMap: true,
      }),
      // ref: https://github.com/angular/angular/issues/20357
      new webpack.ContextReplacementPlugin(
        /\@angular(\\|\/)core(\\|\/)fesm5/,
        path.resolve(__dirname, "./src"),
      ),
      new HtmlWebpackPlugin({
        template: path.resolve(__dirname, "src/index.html"),
        filename: "index.html",
        chunks: ["app/vendor", "app/main"],
      }),
      new webpack.SourceMapDevToolPlugin({
        include: ["app/main.js"],
      }),
      new MiniCssExtractPlugin({
        filename: "[name].[contenthash].css",
        chunkFilename: "[id].[contenthash].css",
      }),
      new webpack.DefinePlugin({
        BIT_ENVIRONMENT: JSON.stringify(NODE_ENV),
      }),
      new webpack.EnvironmentPlugin({
        ENV: ENV,
        FLAGS: envConfig.flags,
        DEV_FLAGS: NODE_ENV === "development" ? envConfig.devFlags : {},
        ADDITIONAL_REGIONS: envConfig.additionalRegions ?? [],
      }),
    ],
  };

  return [mainConfig, rendererConfig, preloadConfig];
};
