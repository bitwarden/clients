/* eslint-disable @typescript-eslint/no-require-imports */
const { concurrently } = require("concurrently");
const rimraf = require("rimraf");

const args = process.argv.splice(2);

rimraf.sync("build");

concurrently(
  [
    {
      name: "Main",
      command: "pnpm run build:main:watch",
      prefixColor: "yellow",
    },
    {
      name: "Prel",
      command: "pnpm run build:preload:watch",
      prefixColor: "magenta",
    },
    {
      name: "Rend",
      command: "pnpm run build:renderer:watch",
      prefixColor: "cyan",
    },
    {
      name: "Elec",
      command: `pnpm exec wait-on ./build/main.js ./build/index.html ./build/app/main.js && pnpm exec electron --no-sandbox --inspect=5858 --remote-debugging-port=9222 ${args.join(
        " ",
      )} ./build --watch`,
      prefixColor: "green",
    },
  ],
  {
    prefix: "name",
    outputStream: process.stdout,
    killOthersOn: ["success", "failure"],
  },
);
