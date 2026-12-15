/* eslint-disable @typescript-eslint/no-require-imports, no-console */
/**
 * Fix up the WiX project electron-builder generates, before candle and light compile it
 * into an MSI.
 *
 * Two things need fixing that electron-builder's config can't express:
 *
 * - ProductVersion: MSI caps the major and minor fields at 255 and the build field at
 *   65535, so CalVer's 2026.x.y fails to compile (CNDL0242). The MSI drops the century and
 *   carries 26.x.y. Only the MSI's own version changes; the app and every other artifact
 *   keep 2026.x.y. electron-builder appends a fourth build-number field, which MSI ignores
 *   when comparing versions, so it is dropped too.
 * - Install marker: the app turns its auto-updater off when it was installed from the MSI,
 *   because the updater would run the NSIS installer over an MSI-managed install. The MSI
 *   installs a marker file next to the executable for the app to find. The file name must
 *   match MSI_INSTALL_MARKER in src/main/platform-utils.main.ts.
 */
const fs = require("fs");
const path = require("path");

const { JSDOM } = require("jsdom");

const MSI_INSTALL_MARKER = "msi-install";
const WIX_NAMESPACE = "http://wixtoolset.org/schemas/v4/wxs";
const XML_DECLARATION = '<?xml version="1.0" encoding="UTF-8"?>\n';

// CalVer years from 2000 up to 2255 map onto MSI's 8-bit major field.
const CENTURY = 2000;
const MSI_MAX_MAJOR = 255;
const MSI_MAX_MINOR = 255;
const MSI_MAX_BUILD = 65535;

function parse(window, project, projectPath) {
  const document = new window.DOMParser().parseFromString(project, "application/xml");
  const parseError = document.querySelector("parsererror");
  if (parseError) {
    throw new Error(`${projectPath} is not well-formed XML: ${parseError.textContent}`);
  }
  return document;
}

function wixElement(document, localName, projectPath, id) {
  const element = Array.from(document.getElementsByTagNameNS(WIX_NAMESPACE, localName)).find(
    (candidate) => id == null || candidate.getAttribute("Id") === id,
  );
  if (!element) {
    const label = id == null ? `<${localName}>` : `<${localName} Id="${id}">`;
    throw new Error(`No ${label} in ${projectPath}`);
  }
  return element;
}

/**
 * Maps a CalVer version as electron-builder writes it (2026.11.1.0) to the MSI form (26.11.1).
 */
function toMsiVersion(calVer) {
  const match = /^(\d+)\.(\d+)\.(\d+)(?:\.\d+)?$/.exec(calVer);
  if (!match) {
    throw new Error(`Unexpected product version '${calVer}' in the WiX project`);
  }
  const [year, minor, build] = match.slice(1).map((part) => parseInt(part, 10));
  const major = year - CENTURY;
  if (major < 0 || major > MSI_MAX_MAJOR || minor > MSI_MAX_MINOR || build > MSI_MAX_BUILD) {
    throw new Error(`Product version '${calVer}' has no valid MSI form`);
  }
  return `${major}.${minor}.${build}`;
}

function rewriteVersion(document, projectPath) {
  const product = wixElement(document, "Product", projectPath);
  const calVer = product.getAttribute("Version");
  const msiVersion = toMsiVersion(calVer);
  product.setAttribute("Version", msiVersion);
  console.log(`[*] MSI ProductVersion ${calVer} -> ${msiVersion}`);
}

function addInstallMarker(document, projectPath) {
  // light runs in the project's directory, so the marker's Source resolves there.
  fs.writeFileSync(
    path.join(path.dirname(projectPath), MSI_INSTALL_MARKER),
    "Installed by the Bitwarden MSI. The app disables its auto-updater when this file is present.\n",
  );

  const component = document.createElementNS(WIX_NAMESPACE, "Component");
  component.setAttribute("Id", "msiInstallMarker");
  component.setAttribute("Guid", "*");
  const file = document.createElementNS(WIX_NAMESPACE, "File");
  file.setAttribute("Id", "msiInstallMarkerFile");
  file.setAttribute("Name", MSI_INSTALL_MARKER);
  file.setAttribute("Source", MSI_INSTALL_MARKER);
  file.setAttribute("ReadOnly", "yes");
  file.setAttribute("KeyPath", "yes");
  component.appendChild(file);

  wixElement(document, "ComponentGroup", projectPath, "ProductComponents").appendChild(component);
}

exports.toMsiVersion = toMsiVersion;

exports.default = function (projectPath) {
  const { window } = new JSDOM();
  const document = parse(window, fs.readFileSync(projectPath, "utf8"), projectPath);
  rewriteVersion(document, projectPath);
  addInstallMarker(document, projectPath);
  fs.writeFileSync(
    projectPath,
    XML_DECLARATION + new window.XMLSerializer().serializeToString(document) + "\n",
  );
  console.log(`[*] Rewrote ${projectPath} for compiling`);
};
