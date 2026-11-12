/** @type {import('jest').Config} */
module.exports = {
  displayName: ".github workflow tests",
  rootDir: __dirname,
  testEnvironment: "node",
  testMatch: ["<rootDir>/ci-cd-workflow.spec.ts"],
  transform: {
    "^.+\\.ts$": [
      "ts-jest",
      {
        // Inline tsconfig: strict mode, and full type-checking (no isolatedModules).
        tsconfig: {
          strict: true,
          noImplicitAny: true,
          module: "commonjs",
          target: "es2022",
          esModuleInterop: true,
          types: ["jest", "node"],
        },
      },
    ],
  },
};
