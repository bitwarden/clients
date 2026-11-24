// @ts-check
import { fixupPluginRules } from "@eslint/compat";
import eslint from "@eslint/js";
import tseslint from "typescript-eslint";
import angular from "angular-eslint";
// @ts-ignore
import importPlugin from "eslint-plugin-import";
import eslintConfigPrettier from "eslint-config-prettier";
import eslintPluginTailwindCSS from "eslint-plugin-tailwindcss";
import rxjs from "eslint-plugin-rxjs";
import angularRxjs from "eslint-plugin-rxjs-angular";
import storybook from "eslint-plugin-storybook";
import jest from "eslint-plugin-jest";

import platformPlugins from "./libs/eslint/platform/index.mjs";
import componentPlugins from "./libs/eslint/components/index.mjs";

/// @bitwarden/legacy-crypto is a holding pen for crypto primitives being retired in favour of the
/// SDK
const LEGACY_CRYPTO_RESTRICTED_PATTERN = {
  group: ["@bitwarden/legacy-crypto", "@bitwarden/legacy-crypto/**"],
  message:
    "@bitwarden/legacy-crypto holds crypto primitives that are being retired in favour of the SDK. " +
    "Do not add new imports if possible — implement the operation in the SDK and contact the Key Management team.",
};

// Common is at the base level - should not import from other libs except shared
const COMMON_FORBIDDEN_PACKAGES = [
  "@bitwarden/admin-console",
  "@bitwarden/angular",
  "@bitwarden/auth",
  "@bitwarden/billing",
  "@bitwarden/components",
  "@bitwarden/importer",
  "@bitwarden/key-management",
  "@bitwarden/key-management-ui",
  "@bitwarden/node",
  "@bitwarden/platform",
  "@bitwarden/tools",
  "@bitwarden/ui",
  "@bitwarden/vault",
];

// Key management can depend on common, node, angular, components, eslint, platform, ui
const KEY_MANAGEMENT_FORBIDDEN_PACKAGES = [
  "@bitwarden/auth",
  "@bitwarden/admin-console",
  "@bitwarden/billing",
  "@bitwarden/importer",
  "@bitwarden/key-management-ui",
  "@bitwarden/tools",
  "@bitwarden/vault",
];

// Node can depend on common, shared, auth
const NODE_FORBIDDEN_PACKAGES = [
  "@bitwarden/admin-console",
  "@bitwarden/angular",
  "@bitwarden/components",
  "@bitwarden/importer",
  "@bitwarden/key-management-ui",
  "@bitwarden/platform",
  "@bitwarden/tools",
  "@bitwarden/ui",
  "@bitwarden/vault",
];

export default tseslint.config(
  ...storybook.configs["flat/recommended"],
  {
    // Everything in this config object targets our TypeScript files (Components, Directives, Pipes etc)
    files: ["**/*.ts", "**/*.mts", "**/*.js"],
    extends: [
      eslint.configs.recommended,
      ...tseslint.configs.recommended,
      //...tseslint.configs.stylistic,
      ...angular.configs.tsRecommended,
      importPlugin.flatConfigs.recommended,
      importPlugin.flatConfigs.typescript,
      eslintConfigPrettier, // Disables rules that conflict with Prettier
    ],
    linterOptions: {
      reportUnusedDisableDirectives: "error",
    },
    plugins: {
      rxjs: fixupPluginRules(rxjs),
      "rxjs-angular": fixupPluginRules(angularRxjs),
      "@bitwarden/platform": platformPlugins,
      "@bitwarden/components": componentPlugins,
    },
    languageOptions: {
      parserOptions: {
        project: ["./tsconfig.eslint.json"],
        sourceType: "module",
        ecmaVersion: 2020,
      },
    },
    settings: {
      "import/parsers": {
        "@typescript-eslint/parser": [".ts"],
      },
      "import/resolver": {
        typescript: {
          alwaysTryTypes: true,
        },
      },
    },
    processor: angular.processInlineTemplates,
    rules: {
      ...rxjs.configs.recommended.rules,
      "rxjs-angular/prefer-takeuntil": ["error", { alias: ["takeUntilDestroyed"] }],
      "rxjs/no-exposed-subjects": ["error", { allowProtected: true }],

      // TODO: Enable these.
      "@angular-eslint/component-class-suffix": "error",
      "@angular-eslint/contextual-lifecycle": "error",
      "@angular-eslint/directive-class-suffix": "error",
      "@angular-eslint/no-empty-lifecycle-method": 0,
      "@angular-eslint/no-input-rename": 0,
      "@angular-eslint/no-inputs-metadata-property": "error",
      "@angular-eslint/no-output-native": 0,
      "@angular-eslint/no-output-on-prefix": 0,
      "@angular-eslint/no-output-rename": "error",
      "@angular-eslint/no-outputs-metadata-property": "error",
      "@angular-eslint/prefer-inject": 0,
      "@angular-eslint/prefer-on-push-component-change-detection": "error",
      "@angular-eslint/prefer-output-emitter-ref": "error",
      "@angular-eslint/prefer-signals": "error",
      "@angular-eslint/prefer-standalone": 0,
      "@angular-eslint/use-lifecycle-interface": "error",
      "@angular-eslint/use-pipe-transform-interface": 0,

      "@bitwarden/platform/required-using": "error",
      "@bitwarden/platform/no-enums": "error",
      "@bitwarden/platform/no-page-script-url-leakage": "error",
      "@bitwarden/platform/no-unawaited-using-return": "error",
      "@bitwarden/components/require-theme-colors-in-svg": "error",

      "@typescript-eslint/explicit-member-accessibility": ["error", { accessibility: "no-public" }],
      "@typescript-eslint/no-explicit-any": "off", // TODO: This should be re-enabled
      "@typescript-eslint/no-floating-promises": "error",
      "@typescript-eslint/no-misused-promises": ["error", { checksVoidReturn: false }],
      "@typescript-eslint/no-this-alias": ["error", { allowedNames: ["self"] }],
      "@typescript-eslint/no-unused-expressions": ["error", { allowTernary: true }],
      "@typescript-eslint/no-unused-vars": ["error", { args: "none" }],

      curly: ["error", "all"],
      "no-console": "error",

      "import/order": [
        "error",
        {
          alphabetize: {
            order: "asc",
          },
          "newlines-between": "always",
          pathGroups: [
            {
              pattern: "@bitwarden/**",
              group: "external",
              position: "after",
            },
            {
              pattern: "src/**/*",
              group: "parent",
              position: "before",
            },
          ],
          pathGroupsExcludedImportTypes: ["builtin"],
        },
      ],
      "import/namespace": ["off"], // This doesn't resolve namespace imports correctly, but TS will throw for this anyway
      "import/no-restricted-paths": [
        "error",
        {
          zones: [
            {
              target: ["libs/**/*"],
              from: ["apps/**/*"],
              message: "Libs should not import app-specific code.",
            },
            {
              target: ["libs/**/*"],
              from: ["bitwarden_license/**/*"],
              message: "Libs should not import licensed code from bitwarden_license/.",
            },
            {
              // avoid specific frameworks or large dependencies in common
              target: "./libs/common/**/*",
              from: [
                // Angular
                "./libs/angular/**/*",
                "./node_modules/@angular*/**/*",

                // Node
                "./libs/node/**/*",

                //Generator
                "./libs/tools/generator/components/**/*",
                "./libs/tools/generator/core/**/*",
                "./libs/tools/generator/extensions/**/*",

                // Import/export
                "./libs/importer/**/*",
                "./libs/tools/export/vault-export/vault-export-core/**/*",
              ],
            },
            {
              // avoid import of unexported state objects
              target: [
                "!(libs)/**/*",
                "libs/!(common)/**/*",
                "libs/common/!(src)/**/*",
                "libs/common/src/!(platform)/**/*",
                "libs/common/src/platform/!(state)/**/*",
              ],
              from: ["./libs/common/src/platform/state/**/*"],
              // allow module index import
              except: ["**/state/index.ts"],
            },
            {
              target: ["libs/**/*"],
              from: ["apps/**/*"],
              message: "Libs should not import app-specific code.",
            },
          ],
        },
      ],
      "import/no-unresolved": "off", // TODO: Look into turning off once each package is an actual package.,
    },
  },
  {
    files: ["**/*.component.ts", "**/*.directive.ts", "**/*.service.ts"],
    rules: {
      "@bitwarden/components/enforce-readonly-angular-properties": ["error", { onlyOnPush: true }],
    },
  },
  {
    // Everything in this config object targets our HTML files (external templates,
    // and inline templates as long as we have the `processor` set on our TypeScript config above)
    files: ["**/*.html"],
    extends: [
      // Apply the recommended Angular template rules
      // ...angular.configs.templateRecommended,
      // Apply the Angular template rules which focus on accessibility of our apps
      // ...angular.configs.templateAccessibility,
    ],
    languageOptions: {
      parser: angular.templateParser,
    },
    plugins: {
      "@angular-eslint/template": angular.templatePlugin,
      tailwindcss: eslintPluginTailwindCSS,
      "@bitwarden/components": componentPlugins,
    },
    rules: {
      "@angular-eslint/template/button-has-type": "error",
      "@angular-eslint/template/elements-content": [
        "error",
        {
          allowList: ["bitIconButton", "bit-chip-action", "appA11yTitle", "aria-labelledby"],
        },
      ],
      "tailwindcss/no-custom-classname": [
        "error",
        {
          // uses negative lookahead to whitelist any class that doesn't start with "tw-"
          // in other words: classnames that start with tw- must be valid TailwindCSS classes
          whitelist: ["(?!(tw)\\-).*", "tw-app-region-drag", "tw-app-region-no-drag"],
        },
      ],
      "tailwindcss/enforces-negative-arbitrary-values": "error",
      "tailwindcss/enforces-shorthand": "error",
      "tailwindcss/no-contradicting-classname": "error",
      "@bitwarden/components/require-label-on-biticonbutton": [
        "error",
        { ignoreIfHas: ["bitPasswordInputToggle"] },
      ],
      "@bitwarden/components/no-bwi-class-usage": "warn",
      "@bitwarden/components/no-icon-children-in-bit-button": "warn",
      "@bitwarden/components/no-bit-dialog-wrapper": "error",
    },
  },

  // Global quirks
  {
    files: ["apps/browser/src/**/*.ts", "libs/**/*.ts"],
    ignores: [
      "apps/browser/src/autofill/{deprecated/content,content,notification}/**/*.ts",
      "apps/browser/src/**/background/**/*.ts", // It's okay to have long lived listeners in the background
      "apps/browser/src/platform/background.ts",
      "apps/browser/src/**/*.spec.ts", // Specs are not production dispatch paths.
    ],
    rules: {
      "no-restricted-syntax": [
        "error",
        ...safariAddListenerSyntaxRules(),
        // This block owns the non-background browser files; the background block below covers the rest, so
        // together they follow these methods everywhere without a third, colliding `no-restricted-syntax` block.
        doAutoFillSyntaxRule(),
        unsafeAutofillTabWithCipherSyntaxRule(),
        reportCommandSyntaxRule(),
      ],
    },
  },
  {
    files: ["apps/browser/src/**/background/**/*.ts"],
    ignores: [
      "apps/browser/src/**/*.spec.ts", // Specs are not production dispatch paths.
    ],
    rules: {
      "no-restricted-syntax": [
        "error",
        doAutoFillSyntaxRule(),
        unsafeAutofillTabWithCipherSyntaxRule(),
        reportCommandSyntaxRule(),
      ],
    },
  },
  // Autofill reads ciphers only through `FillCipherPolicy`. A later block replaces the
  // `no-restricted-syntax` options of an earlier one, so these blocks repeat the entries of the two
  // blocks above for the same Autofill files and add `fillCipherPolicySyntaxRules`.
  {
    files: ["apps/browser/src/autofill/**/*.ts"],
    ignores: [
      "apps/browser/src/autofill/services/default-fill-cipher-policy.ts", // The policy wraps `CipherService`.
      "apps/browser/src/**/*.spec.ts",
    ],
    rules: {
      "no-restricted-syntax": ["error", ...fillCipherPolicySyntaxRules()],
    },
  },
  {
    files: ["apps/browser/src/autofill/**/*.ts"],
    ignores: [
      "apps/browser/src/autofill/{deprecated/content,content,notification}/**/*.ts",
      "apps/browser/src/**/background/**/*.ts",
      "apps/browser/src/autofill/services/default-fill-cipher-policy.ts",
      "apps/browser/src/**/*.spec.ts",
    ],
    rules: {
      "no-restricted-syntax": [
        "error",
        ...safariAddListenerSyntaxRules(),
        doAutoFillSyntaxRule(),
        unsafeAutofillTabWithCipherSyntaxRule(),
        reportCommandSyntaxRule(),
        ...fillCipherPolicySyntaxRules(),
      ],
    },
  },
  {
    files: ["apps/browser/src/autofill/**/background/**/*.ts"],
    ignores: ["apps/browser/src/**/*.spec.ts"],
    rules: {
      "no-restricted-syntax": [
        "error",
        doAutoFillSyntaxRule(),
        unsafeAutofillTabWithCipherSyntaxRule(),
        reportCommandSyntaxRule(),
        ...fillCipherPolicySyntaxRules(),
      ],
    },
  },
  // The orchestrator is the one caller of `reportCommand`, so this block repeats the entries of the
  // non-background Autofill block above without `reportCommandSyntaxRule`.
  {
    files: ["apps/browser/src/autofill/orchestration/default-orchestrator.ts"],
    rules: {
      "no-restricted-syntax": [
        "error",
        ...safariAddListenerSyntaxRules(),
        doAutoFillSyntaxRule(),
        unsafeAutofillTabWithCipherSyntaxRule(),
        ...fillCipherPolicySyntaxRules(),
      ],
    },
  },
  {
    files: ["**/src/**/*.ts"],
    rules: {
      "no-restricted-imports": buildNoRestrictedImports(),
    },
  },

  // Desktop app overrides
  {
    files: ["apps/desktop/src/**/*.ts"],
    rules: {
      "no-restricted-syntax": [
        "error",
        {
          selector:
            "CallExpression[callee.type='MemberExpression'][callee.object.name='shell'][callee.property.name='openExternal']",
          message:
            "Do not call shell.openExternal() directly. Use SafeShell.openExternal() instead.",
        },
      ],
    },
  },

  // App overrides. Be considerate if you override these.
  {
    files: ["apps/browser/src/**/*.ts"],
    ignores: [
      "apps/browser/src/**/{content,popup,spec}/**/*.ts",
      "apps/browser/src/**/autofill/{notification,overlay}/**/*.ts",
      "apps/browser/src/**/autofill/**/{autofill-overlay-content,collect-autofill-content,dom-element-visibility,insert-autofill-content}.service.ts",
      "apps/browser/src/**/*.spec.ts",
    ],
    rules: {
      "no-restricted-globals": [
        "error",
        {
          name: "window",
          message:
            "The `window` object is not available in service workers and may not be available within the background script. Consider using `self`, `globalThis`, or another global property instead.",
        },
      ],
    },
  },
  {
    files: ["bitwarden_license/bit-common/src/**/*.ts"],
    rules: {
      "no-restricted-imports": buildNoRestrictedImports(["@bitwarden/bit-common/*"]),
    },
  },
  // bit-pam stays free of Angular so background scripts can use it; UI code goes in bit-pam-components.
  {
    files: ["bitwarden_license/bit-pam/src/**/*.ts"],
    rules: {
      "no-restricted-imports": buildNoRestrictedImports([
        "@bitwarden/bit-pam",
        "@bitwarden/bit-pam-components",
        "@angular",
        "@bitwarden/angular",
        "@bitwarden/components",
        "@bitwarden/ui-common",
        "@bitwarden/vault",
      ]),
    },
  },
  {
    files: ["bitwarden_license/bit-pam-components/src/**/*.ts"],
    rules: {
      "no-restricted-imports": buildNoRestrictedImports(["@bitwarden/bit-pam-components"]),
    },
  },
  {
    files: ["bitwarden_license/bit-sm/src/**/*.ts"],
    rules: {
      "no-restricted-imports": buildNoRestrictedImports([
        "@bitwarden/bit-sm",
        "@bitwarden/bit-web/*",
        "@bitwarden/bit-cli/*",
      ]),
    },
  },
  {
    files: ["apps/**/*.ts"],
    rules: {
      // Catches static imports
      "no-restricted-imports": buildNoRestrictedImports([
        "bitwarden_license/**",
        "@bitwarden/bit-common/*",
        "@bitwarden/bit-sm",
        "@bitwarden/bit-pam",
        "@bitwarden/bit-pam-components",
        "@bitwarden/bit-web/*",
        "@bitwarden/bit-cli/*",
      ]),
    },
  },
  {
    files: ["apps/web/src/**/*.ts"],
    rules: {
      "no-restricted-imports": buildNoRestrictedImports([
        "bitwarden_license/**",
        "@bitwarden/bit-common/*",
        "@bitwarden/bit-sm",
        "@bitwarden/bit-pam",
        "@bitwarden/bit-pam-components",
        "@bitwarden/bit-web/*",

        "**/app/core/*",
        "**/reports/*",
        "**/app/shared/*",
        "**/organizations/settings/*",
        "**/organizations/policies/*",
      ]),
    },
  },
  // Browser background and content scripts are not allowed to import from the popup directory
  {
    files: ["apps/browser/src/**/*.ts"],
    rules: {
      "no-restricted-imports": buildNoRestrictedImports([
        "@angular",
        "bitwarden_license/**",
        "@bitwarden/bit-common/*",
        "@bitwarden/bit-sm",
        "@bitwarden/bit-pam",
        "@bitwarden/bit-pam-components",
        "@bitwarden/bit-web/*",

        "**/popup/*",
      ]),
    },
  },
  // This removes the previous rule forbidding imports from the popup directory
  {
    files: ["apps/browser/src/**/popup/**/*.ts"],
    rules: {
      "no-restricted-imports": buildNoRestrictedImports([
        "bitwarden_license/**",
        "@bitwarden/bit-common/*",
        "@bitwarden/bit-sm",
        "@bitwarden/bit-pam",
        "@bitwarden/bit-pam-components",
        "@bitwarden/bit-web/*",
        "@bitwarden/bit-cli/*",
      ]),
    },
  },
  // The browser popup's entry runs before Chrome shows the popup (see apps/browser/src/popup/main.ts),
  // so these files may only import each other and the stylesheet. Any other import is parsed while
  // the popup is still withheld, which brings back the blank popup this split exists to avoid.
  {
    files: [
      "apps/browser/src/popup/main.ts",
      "bitwarden_license/bit-browser/src/popup/main.ts",
      "apps/browser/src/platform/popup/shell/popup-shell.ts",
      "apps/browser/src/platform/browser/popup-view.ts",
    ],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              regex:
                "^(?!(\\.\\./platform/popup/shell/popup-shell|@bitwarden/browser/platform/popup/shell/popup-shell|\\./scss|@bitwarden/browser/popup/scss|\\.\\./\\.\\./browser/popup-view)$)",
              message:
                "Runs before the popup is shown. Import app code from popup/bootstrap.ts instead.",
            },
          ],
        },
      ],
    },
  },
  {
    files: ["libs/nx-plugin/**/*.ts", "libs/nx-plugin/**/*.js"],
    rules: {
      "no-console": "off",
    },
  },
  // Tailwind migrated clients & libs
  {
    files: [
      "apps/web/**/*.html",
      "apps/browser/**/*.html",
      "bitwarden_license/bit-web/**/*.html",
      "bitwarden_license/bit-pam-components/**/*.html",
      "libs/**/*.html",
    ],
    rules: {
      "tailwindcss/no-custom-classname": [
        "error",
        {
          // In migrated clients we only allow tailwind classes plus the following exceptions
          whitelist: [
            "((bwi)\\-?).*", // Font icons
            "logo",
            "logo-themed",
            "file-selector",
            "filter.*", // Temporary until filters are migrated
            "tw-app-region*", // Custom utility for native passkey modals
            "tw-@container",
          ],
        },
      ],
    },
  },
  /// Bandaids for keeping existing circular dependencies from getting worse and new ones from being created
  /// Will be removed after Nx is implemented and existing circular dependencies are removed.
  {
    files: ["libs/common/src/**/*.ts"],
    rules: {
      "no-restricted-imports": buildNoRestrictedImports(COMMON_FORBIDDEN_PACKAGES),
    },
  },
  {
    files: ["libs/shared/src/**/*.ts"],
    rules: {
      "no-restricted-imports": buildNoRestrictedImports([
        // Shared shouldnt have deps
        "@bitwarden/admin-console",
        "@bitwarden/angular",
        "@bitwarden/auth",
        "@bitwarden/billing",
        "@bitwarden/common",
        "@bitwarden/components",
        "@bitwarden/importer",
        "@bitwarden/key-management",
        "@bitwarden/key-management-ui",
        "@bitwarden/node",
        "@bitwarden/platform",
        "@bitwarden/tools",
        "@bitwarden/ui",
        "@bitwarden/vault",
      ]),
    },
  },
  {
    files: ["libs/auth/src/**/*.ts"],
    rules: {
      "no-restricted-imports": buildNoRestrictedImports([
        // Auth can only depend on common, shared, angular, node, platform, eslint
        "@bitwarden/admin-console",
        "@bitwarden/billing",
        "@bitwarden/components",
        "@bitwarden/importer",
        "@bitwarden/key-management-ui",
        "@bitwarden/tools",
        "@bitwarden/ui",
        "@bitwarden/vault",
      ]),
    },
  },
  {
    files: ["libs/key-management/src/**/*.ts"],
    rules: {
      "no-restricted-imports": buildNoRestrictedImports(KEY_MANAGEMENT_FORBIDDEN_PACKAGES),
    },
  },
  {
    files: ["libs/billing/src/**/*.ts"],
    rules: {
      "no-restricted-imports": buildNoRestrictedImports([
        // Billing can depend on auth, common, angular, components, eslint, node, platform, ui
        "@bitwarden/admin-console",
        "@bitwarden/importer",
        "@bitwarden/key-management-ui",
        "@bitwarden/tools",
        "@bitwarden/vault",
      ]),
    },
  },
  {
    files: ["libs/components/src/**/*.ts"],
    rules: {
      "no-restricted-imports": buildNoRestrictedImports([
        // Components can depend on common, shared
        "@bitwarden/admin-console",
        "@bitwarden/auth",
        "@bitwarden/billing",
        "@bitwarden/eslint",
        "@bitwarden/importer",
        "@bitwarden/key-management-ui",
        "@bitwarden/node",
        "@bitwarden/tools",
        "@bitwarden/vault",
      ]),
    },
  },
  {
    files: ["libs/ui/src/**/*.ts"],
    rules: {
      "no-restricted-imports": buildNoRestrictedImports([
        // UI can depend on common, shared, auth
        "@bitwarden/admin-console",
        "@bitwarden/billing",
        "@bitwarden/importer",
        "@bitwarden/key-management-ui",
        "@bitwarden/node",
        "@bitwarden/platform",
        "@bitwarden/tools",
        "@bitwarden/vault",
      ]),
    },
  },
  {
    files: ["libs/key-management-ui/src/**/*.ts"],
    rules: {
      "no-restricted-imports": buildNoRestrictedImports([
        // Key-management-ui can depend on key-management, common, angular, shared, auth, components, ui, eslint
        "@bitwarden/admin-console",
        "@bitwarden/billing",
        "@bitwarden/importer",
        "@bitwarden/node",
        "@bitwarden/platform",
        "@bitwarden/tools",
        "@bitwarden/vault",
      ]),
    },
  },
  {
    files: ["libs/angular/src/**/*.ts"],
    rules: {
      "no-restricted-imports": buildNoRestrictedImports([
        // Angular can depend on common, shared, components, ui
        "@bitwarden/admin-console",
        "@bitwarden/auth",
        "@bitwarden/billing",
        "@bitwarden/importer",
        "@bitwarden/key-management-ui",
        "@bitwarden/node",
        "@bitwarden/platform",
        "@bitwarden/tools",
        "@bitwarden/vault",
      ]),
    },
  },
  {
    files: ["libs/vault/src/**/*.ts"],
    rules: {
      "no-restricted-imports": buildNoRestrictedImports([
        // Vault can depend on most libs
        "@bitwarden/admin-console",
        "@bitwarden/importer",
        "@bitwarden/tools",
      ]),
    },
  },
  {
    files: ["libs/admin-console/src/**/*.ts"],
    rules: {
      "no-restricted-imports": buildNoRestrictedImports([
        // Admin console can depend on all libs
      ]),
    },
  },
  {
    files: ["libs/tools/src/**/*.ts"],
    rules: {
      "no-restricted-imports": buildNoRestrictedImports([
        // Tools can depend on most libs
        "@bitwarden/admin-console",
      ]),
    },
  },
  {
    files: ["libs/platform/src/**/*.ts"],
    rules: {
      "no-restricted-imports": buildNoRestrictedImports([
        // Platform cant depend on most libs
        "@bitwarden/admin-console",
        "@bitwarden/auth",
        "@bitwarden/billing",
        "@bitwarden/importer",
        "@bitwarden/key-management",
        "@bitwarden/key-management-ui",
        "@bitwarden/tools",
        "@bitwarden/vault",
      ]),
    },
  },
  {
    files: ["libs/importer/src/**/*.ts"],
    rules: {
      "no-restricted-imports": buildNoRestrictedImports([
        // Importer can depend on most libs but not other domain libs
        "@bitwarden/admin-console",
        "@bitwarden/tools",
      ]),
    },
  },
  {
    files: ["libs/eslint/src/**/*.ts"],
    rules: {
      "no-restricted-imports": buildNoRestrictedImports([
        // ESLint should not depend on app code
        "@bitwarden/admin-console",
        "@bitwarden/angular",
        "@bitwarden/auth",
        "@bitwarden/billing",
        "@bitwarden/components",
        "@bitwarden/importer",
        "@bitwarden/key-management",
        "@bitwarden/key-management-ui",
        "@bitwarden/node",
        "@bitwarden/platform",
        "@bitwarden/tools",
        "@bitwarden/ui",
        "@bitwarden/vault",
      ]),
    },
  },
  {
    files: ["libs/node/src/**/*.ts"],
    rules: {
      "no-restricted-imports": buildNoRestrictedImports(NODE_FORBIDDEN_PACKAGES),
    },
  },
  {
    files: ["libs/legacy-crypto/src/**/*.ts"],
    rules: {
      "no-restricted-imports": buildNoRestrictedImports(
        [
          // Legacy crypto can only depend on common, logging, key-management
          "@bitwarden/admin-console",
          "@bitwarden/angular",
          "@bitwarden/auth",
          "@bitwarden/billing",
          "@bitwarden/components",
          "@bitwarden/importer",
          "@bitwarden/key-management-ui",
          "@bitwarden/node",
          "@bitwarden/platform",
          "@bitwarden/tools",
          "@bitwarden/ui",
          "@bitwarden/vault",
        ],
        false,
        true,
      ),
    },
  },

  // Within a package, import sibling code via relative paths rather than the package's own
  // `@bitwarden/*` alias. Scoped to libs here; the rule self-limits to the file's owning package.
  // https://contributing.bitwarden.com/contributing/code-style/web/typescript#imports-within-the-same-package
  {
    files: [
      "libs/**/*.ts",
      "bitwarden_license/bit-common/src/**/*.ts",
      "bitwarden_license/bit-sm/src/**/*.ts",
      "bitwarden_license/bit-pam/src/**/*.ts",
      "bitwarden_license/bit-pam-components/src/**/*.ts",
    ],
    rules: {
      "@bitwarden/platform/no-self-package-import": "error",
    },
  },

  /// Team overrides
  {
    files: [
      "apps/cli/src/admin-console/**/*.ts",
      "apps/web/src/app/admin-console/**/*.ts",
      "bitwarden_license/bit-cli/src/admin-console/**/*.ts",
      "bitwarden_license/bit-web/src/app/admin-console/**/*.ts",
      "bitwarden_license/bit-web/src/app/providers/**/*.ts",
      "libs/admin-console/src/**/*.ts",
    ],
    rules: {
      "@angular-eslint/component-class-suffix": "error",
      "@angular-eslint/contextual-lifecycle": "error",
      "@angular-eslint/directive-class-suffix": "error",
      "@angular-eslint/no-empty-lifecycle-method": "error",
      "@angular-eslint/no-input-rename": "error",
      "@angular-eslint/no-inputs-metadata-property": "error",
      "@angular-eslint/no-output-native": "error",
      "@angular-eslint/no-output-on-prefix": "error",
      "@angular-eslint/no-output-rename": "error",
      "@angular-eslint/no-outputs-metadata-property": "error",
      "@angular-eslint/use-lifecycle-interface": "error",
      "@angular-eslint/use-pipe-transform-interface": "error",
    },
  },
  {
    files: ["libs/common/src/state-migrations/**/*.ts"],
    rules: {
      "import/no-restricted-paths": [
        "error",
        {
          basePath: "libs/common/src/state-migrations",
          zones: [
            {
              target: "./",
              from: "../",
              // Relative to from, not basePath
              except: ["state-migrations"],
              message:
                "State migrations should rarely import from the greater codebase. If you need to import from another location, take into account the likelihood of change in that code and consider copying to the migration instead.",
            },
          ],
        },
      ],
    },
  },

  // Jest test files configuration
  {
    files: ["**/*.spec.ts", "**/*.spec.js"],
    plugins: {
      jest,
    },
    rules: {
      "jest/no-alias-methods": "error",
    },
  },

  // Playwright fixtures
  {
    files: ["e2e/**/*.ts"],
    rules: {
      // Playwright requires a destructuring pattern as the first fixture argument, so a
      // fixture that depends on nothing has to be declared as `async ({}, use)`.
      "no-empty-pattern": "off",
    },
  },

  // Keep ignores at the end
  {
    ignores: [
      "**/build/",
      "**/dist/",
      "**/coverage/",
      ".angular/",
      ".debug/",
      "storybook-static/",

      "**/node_modules/",

      "**/webpack.*.js",
      "**/jest.config.js",

      "apps/browser/config/config.js",
      "apps/browser/webpack/manifest.js",

      "apps/desktop/desktop_native",

      "apps/web/config.js",
      "apps/web/scripts/*.js",
      "apps/web/tailwind.config.js",

      "apps/cli/config/config.js",

      "tailwind.config.js",
      "libs/components/tailwind.config.base.js",
      "libs/components/tailwind.config.js",

      "scripts/*.js",
      "jest.preset.js",

      // Agent configuration and its tooling, not shipped code.
      ".claude/",
    ],
  },
);

/**
 * // Helper function for building no-restricted-imports rule
 * @param {string[]} additionalForbiddenPatterns
 * @param {boolean} skipPlatform
 * @param {boolean} allowLegacyCrypto Only the re-export shims listed above may set this.
 * @returns {any}
 */
function buildNoRestrictedImports(
  additionalForbiddenPatterns = [],
  skipPlatform = false,
  allowLegacyCrypto = false,
) {
  return [
    "error",
    {
      paths: [
        {
          name: "@bitwarden/commercial-sdk-internal",
          message: "Use @bitwarden/sdk-internal instead.",
        },
      ],
      // Object form rather than plain strings so the legacy-crypto group can carry its own message.
      // ESLint requires every entry in `patterns` to be the same shape.
      patterns: [
        ...(skipPlatform
          ? []
          : [{ group: ["**/platform/**/internal", "**/platform/messaging/**"] }]),
        { group: ["**/src/**/*"], message: "Prevent relative imports across libs." },
        ...(additionalForbiddenPatterns.length > 0 ? [{ group: additionalForbiddenPatterns }] : []),
        ...(allowLegacyCrypto ? [] : [LEGACY_CRYPTO_RESTRICTED_PATTERN]),
      ],
    },
  ];
}

/**
 * `no-restricted-syntax` entries that flag native `addListener` calls on `chrome` events.
 * @returns {any[]}
 */
function safariAddListenerSyntaxRules() {
  const message =
    "Using addListener in the browser popup produces a memory leak in Safari, use `BrowserApi.addListener` instead";
  return [
    {
      message,
      // This selector covers events like chrome.storage.onChange & chrome.runtime.onMessage
      selector:
        "CallExpression > [object.object.object.name='chrome'][property.name='addListener']",
    },
    {
      message,
      // This selector covers events like chrome.storage.local.onChange
      selector:
        "CallExpression > [object.object.object.object.name='chrome'][property.name='addListener']",
    },
  ];
}

/**
 * `no-restricted-syntax` entries that flag `CipherService` lookups (`cipherService.x` and
 * `this.cipherService.x`) that Autofill must make through `FillCipherPolicy`.
 * @returns {any[]}
 */
function fillCipherPolicySyntaxRules() {
  const lookups =
    "/^(getAllDecrypted|getAllDecryptedForUrl|getNextCipherForUrl|getNextCardCipher|getNextIdentityCipher|getLastLaunchedForUrl|getLastUsedForUrl|updateLastUsedIndexForUrl|ciphers\\$|cipherViews\\$)$/";
  const message =
    "Autofill looks up ciphers through FillCipherPolicy with a CipherUse, not through CipherService. See fill-cipher-policy.ts.";
  return [
    {
      selector: `MemberExpression[object.name='cipherService'][property.name=${lookups}]`,
      message,
    },
    {
      selector: `MemberExpression[object.type='MemberExpression'][object.property.name='cipherService'][property.name=${lookups}]`,
      message,
    },
  ];
}

/**
 * A `no-restricted-syntax` entry that flags direct calls to the `AutofillService.doAutoFill*`
 * methods.
 * @returns {any}
 */
function doAutoFillSyntaxRule() {
  return {
    selector:
      "CallExpression[callee.type='MemberExpression'][callee.property.name=/^doAutoFill(ActiveTab|OnTab)?$/]",
    message:
      "Request a fill using the AutofillOrchestrator (autofillTabWithCipher / fillInlineMenuCipher / fillUnsavedCipher). See autofill.design.md and orchestration/design.md for additional information.",
  };
}

/**
 * A `no-restricted-syntax` entry that flags every call to `AutofillLifecycleService.reportCommand`
 * outside the autofill orchestrator, its only caller by design.
 * @returns {any}
 */
function reportCommandSyntaxRule() {
  return {
    selector:
      "CallExpression[callee.type='MemberExpression'][callee.property.name='reportCommand']",
    message:
      "Only the AutofillOrchestrator calls reportCommand. Request the fill through the AutofillOrchestrator instead. See AutofillLifecycleService.reportCommand.",
  };
}

/**
 * A `no-restricted-syntax` entry that flags every call to
 * `AutofillOrchestrator.unsafeAutofillTabWithCipher`.
 * @returns {any}
 */
function unsafeAutofillTabWithCipherSyntaxRule() {
  return {
    selector:
      "CallExpression[callee.type='MemberExpression'][callee.property.name='unsafeAutofillTabWithCipher']",
    message:
      "unsafeAutofillTabWithCipher can fill a tab the user is not looking at. Only call this method after confirming the sender is internal to the extension with BrowserApi.senderIsInternal, and disable this rule inline with that justification. See orchestration/design.md for additional information.",
  };
}
