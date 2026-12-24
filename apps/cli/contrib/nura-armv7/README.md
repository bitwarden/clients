# Bitwarden CLI on Nura/ARMv7 (`grouper`)

Running the **official** Bitwarden CLI natively on a 2012 Nexus 7 under
Nura 26.06 (formerly postmarketOS).

| Item | Value |
| --- | --- |
| Device | ASUS Nexus 7 (2012), codename `grouper` |
| SoC / CPU | NVIDIA Tegra 3, 4x Cortex-A9, ARMv7-A, NEON, VFPv3 |
| RAM | 1 GB |
| Storage | Internal only, no microSD |
| OS | Nura 26.06 "Alpen Avocado" |
| Base | Alpine Linux 3.24, musl, `armv7` |
| CLI | `@bitwarden/cli` 2026.11.2 |
| Node.js | Alpine `nodejs` 24.24.0 (armv7) |

## Why this is a packaging port, not a source port

The official CLI is a webpack bundle of TypeScript plus a Bitwarden SDK
compiled to **WebAssembly**. It has no native Node addons. The only
ARMv7-specific component is the Node.js runtime, which Nura already provides
for `armv7`. No Bitwarden source code needs to be changed.

The package is therefore `noarch` JavaScript/WASM and declares a runtime
dependency on the device's armv7 `nodejs`.

## Package

`bitwarden-cli-2026.11.2-r0.apk`

- Installed size: ~68 MB
- Compressed apk: ~19 MB
- Runtime dependency: `nodejs>=22`
- Installs to `/usr/lib/bitwarden-cli`
- Provides `/usr/bin/bw`, a wrapper that caps the V8 heap for a 1 GB device

The apk was installed and smoke-tested in an Alpine 3.24 x86_64 environment
(`bw --version`, `bw status`) to validate the package metadata, signature and
wrapper before device installation.

## Dependency overrides

Bitwarden pins the CLI's npm dependencies exactly. To pick up security fixes
without modifying the CLI code, `package.json` uses npm `overrides`:

| Package | Forced version |
| --- | --- |
| `@koa/router` | 15.7.2 |
| `form-data` | 4.0.7 |
| `jsdom` | 30.1.3 |
| `koa` | 3.3.1 |
| `multer` | 2.5.0 |
| `node-forge` | 1.4.5 |
| `semver` | 7.8.6 |
| `tldts` | 7.6.9 |
| `tmp` | 0.2.7 |

`raw-body` is intentionally left at 2.5.3: version 4.0.0 is incompatible with
`co-body`/`koa-bodyparser`. The affected code is only reachable through
`bw serve`, which is out of scope on a 1 GB device.

The override set was validated with `npm audit` (0 reported vulnerabilities),
a Koa JSON body-parsing test, jsdom `DOMParser`, tough-cookie/tldts, and tmp.

## Build

Requirements: an Alpine 3.24 environment (x86_64 is fine), `abuild` and `npm`.

```sh
apk add abuild npm
abuild-keygen -a -n
abuild -F -r          # as root in a container/chroot
# or: abuild -r        # as a normal user with fakeroot
```

The aport contains a pinned `package.json` / `package-lock.json`; `npm ci`
verifies every dependency against its registry integrity hash.

## Install

```sh
scp bitwarden-cli-2026.11.2-r0.apk chris-6b269424.rsa.pub groupernura:
ssh groupernura
sudo cp chris-6b269424.rsa.pub /etc/apk/keys/
sudo apk add --force-non-repository ./bitwarden-cli-2026.11.2-r0.apk
bw --version
```

`nodejs` is pulled from the Nura repository automatically. The key filename
must match the key name embedded in the apk signature
(`.SIGN.RSA.chris-6b269424.rsa.pub`), so do not rename it. `apk` may require
`--force-non-repository` when installing a local file on a system without an
apk cache; the package is still signature-verified.

## Measured on the device

Measured on a Nexus 7 (2012) with Node.js 24.24.0 and
`--max-old-space-size=256 --max-semi-space-size=8`, using GNU `time`:

| Command | Elapsed | Peak RSS |
| --- | --- | --- |
| `bw status` | 8.55 s | 126,380 kB |
| `bw sdk-version` | 8.80 s | 124,804 kB |
| `bw generate` | 10.61 s | 124,368 kB |
| `bw status` (installed wrapper) | 6.47 s | 124,556 kB |

The ~7-10 s startup is dominated by V8 and WASM initialization on the
Cortex-A9. The measured peak is well below the wrapper's 256 MB heap cap.

The first three figures were taken by extracting the armv7 Node.js and the CLI
payload into `$HOME` and running them with `LD_LIBRARY_PATH`, because the SSH
account on the tablet does not have passwordless `sudo`. The final row is from
the installed `/usr/bin/bw` after `apk add`; installation, `bw login` and
`bw status` were verified on the device.

After the dependency overrides below were added, a user-space `bw status` run
on the tablet measured 7.47 s and 124,276 kB peak RSS.

## Memory notes

- zram swap is already enabled on this device (1.4 GB, zstd).
- The wrapper uses a 256 MB old-space cap and a small semi-space.
- Avoid `bw serve` on a 1 GB device; use one-shot CLI commands.
- Run from a console or SSH session when memory is tight.

## Known limitations

- Startup takes several seconds on Cortex-A9 hardware.
- No `bw serve` service packaging.
- Desktop biometric unlock is not available.
- Upstream Node.js dropped armv7 prebuilt binaries as of Node 24; Nura/Alpine
  still builds Node.js for armv7 from source, which is what this port uses.

## Upgrade / removal

```sh
sudo apk del bitwarden-cli
```

Vault data and configuration under `~/.config/Bitwarden CLI` are preserved.
Bump `pkgver` in the APKBUILD, regenerate the lockfile, and rebuild to upgrade.

## References

- <https://github.com/bitwarden/clients>
- <https://www.npmjs.com/package/@bitwarden/cli>
- <https://nura.eco>
- <https://pkgs.alpinelinux.org/package/v3.24/main/armv7/nodejs>
