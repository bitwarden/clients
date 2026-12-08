/* eslint no-console:0 */
import fs from "fs";
import path from "path";

import ts from "typescript";

type Messages = {
  [id: string]: {
    message: string;
  };
};

type DuplicateMessageId = {
  id: string;
  line: number;
  firstId: string;
  firstLine: number;
};

/**
 * Message ids of these files are also checked case-insensitively. Browser extension locale files
 * look message names up case-insensitively, so ids that only differ by case collide and one
 * message silently overwrites the other.
 */
const caseInsensitiveLocaleFiles = new Set([
  path.join("apps", "browser", "src", "_locales", "en", "messages.json"),
]);

function findLocaleFiles(dir: string): string[] {
  return fs
    .readdirSync(dir, { encoding: null, recursive: true })
    .filter((file) => path.basename(file) === "messages.json")
    .filter((file) => path.dirname(file).endsWith("en"))
    .map((file) => path.join(dir, file));
}

function findAllLocaleFiles(rootDir: string): string[] {
  return [
    ...findLocaleFiles(path.join(rootDir, "apps", "browser", "src")),
    ...findLocaleFiles(path.join(rootDir, "apps", "cli", "src")),
    ...findLocaleFiles(path.join(rootDir, "apps", "desktop", "src")),
    ...findLocaleFiles(path.join(rootDir, "apps", "web", "src")),
  ].map((file) => path.relative(rootDir, file));
}

function readFileContent(file: string): string {
  const content = fs.readFileSync(file, { encoding: "utf-8" });
  // Strip BOM
  return content.replace(/^\uFEFF/, "");
}

function readMessagesJson(file: string): Messages {
  const content = readFileContent(file);
  try {
    return JSON.parse(content);
  } catch (e: unknown) {
    console.error(`ERROR: Invalid JSON file ${file}`, e);
    throw e;
  }
}

/**
 * Finds top-level message ids that are defined more than once in a messages.json file.
 *
 * `JSON.parse` silently keeps only the last value of a repeated key, so the file is parsed into
 * a syntax tree instead, which keeps every key together with its line number.
 */
function findDuplicateMessageIds(content: string, ignoreCase: boolean): DuplicateMessageId[] {
  const sourceFile = ts.parseJsonText("messages.json", content);
  const root = sourceFile.statements[0]?.expression;
  if (root == null || !ts.isObjectLiteralExpression(root)) {
    return [];
  }

  const duplicates: DuplicateMessageId[] = [];
  const seen = new Map<string, { id: string; line: number }>();

  for (const property of root.properties) {
    if (!ts.isPropertyAssignment(property) || !ts.isStringLiteral(property.name)) {
      continue;
    }

    const id = property.name.text;
    const line =
      sourceFile.getLineAndCharacterOfPosition(property.name.getStart(sourceFile)).line + 1;
    const normalizedId = ignoreCase ? id.toLowerCase() : id;

    const first = seen.get(normalizedId);
    if (first == null) {
      seen.set(normalizedId, { id, line });
    } else {
      duplicates.push({ id, line, firstId: first.id, firstLine: first.line });
    }
  }

  return duplicates;
}

function reportDuplicateMessageIds(file: string, duplicates: DuplicateMessageId[]) {
  for (const duplicate of duplicates) {
    const reason =
      duplicate.id === duplicate.firstId
        ? `is already defined on line ${duplicate.firstLine}`
        : `only differs by case from "${duplicate.firstId}" on line ${duplicate.firstLine}`;
    console.error(`ERROR: ${file}:${duplicate.line}: message id "${duplicate.id}" ${reason}`);
  }
}

function compareMessagesJson(beforeFile: string, afterFile: string): boolean {
  try {
    console.log("Comparing locale files:", beforeFile, afterFile);

    const messagesBeforeJson = readMessagesJson(beforeFile);
    const messagesAfterJson = readMessagesJson(afterFile);

    const messagesIdMapBefore = toMessageIdMap(messagesBeforeJson);
    const messagesIdMapAfter = toMessageIdMap(messagesAfterJson);

    let changed = false;

    for (const [id, message] of messagesIdMapAfter.entries()) {
      if (!messagesIdMapBefore.has(id)) {
        console.log("New message:", id);
        continue;
      }

      if (messagesIdMapBefore.get(id) !== message) {
        console.error("ERROR: Message changed:", id);
        changed = true;
      }
    }

    return changed;
  } catch (e: unknown) {
    console.error(`ERROR: Unable to compare files ${beforeFile} and ${afterFile}`, e);
    throw e;
  }
}

function toMessageIdMap(messagesJson: Messages): Map<string, string> {
  return Object.entries(messagesJson).reduce((map, [id, value]) => {
    map.set(id, value.message);
    return map;
  }, new Map<string, string>());
}

const rootDir = path.join(__dirname, "..", "..");
const baseBranchRootDir = path.join(rootDir, "base");

const files = findAllLocaleFiles(rootDir);

console.log("Detected valid English locale files:", files);

let changedFiles = false;
let duplicateIds = false;

for (const file of files) {
  const duplicates = findDuplicateMessageIds(
    readFileContent(path.join(rootDir, file)),
    caseInsensitiveLocaleFiles.has(file),
  );
  if (duplicates.length > 0) {
    reportDuplicateMessageIds(file, duplicates);
    duplicateIds = true;
  }

  const baseBranchFile = path.join(baseBranchRootDir, file);
  if (!fs.existsSync(baseBranchFile)) {
    console.error("ERROR: File not found in base branch:", file);
    continue;
  }

  const changed = compareMessagesJson(baseBranchFile, path.join(rootDir, file));
  changedFiles ||= changed;
}

if (duplicateIds) {
  console.error(
    "ERROR: Duplicate message ids in locale files. " +
      "Every message id in a messages.json locale file must be unique. " +
      "Remove the repeated message id, or if it is a different message, give it its own id.",
  );
}

if (changedFiles) {
  console.error(
    "ERROR: Incompatible Crowdin locale files. " +
      "All messages in messages.json locale files needs to be immutable and cannot be updated. " +
      "If a message needs to be changed, create a new message id and update your code to use it instead.",
  );
}

if (duplicateIds || changedFiles) {
  process.exit(1);
}
