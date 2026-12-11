import * as JSZip from "jszip";

import { ImportType } from "../models/import-options";

/** A few formats' exports aren't plain text — extracts the real payload, per format. */
export async function readImportFileContents(format: ImportType, file: File): Promise<string> {
  const name = file.name.toLowerCase();
  if (format === "1password1pux" && name.endsWith(".1pux")) {
    return extractZipContent(file, "export.data");
  }
  if (
    format === "protonpass" &&
    (file.type === "application/zip" ||
      file.type === "application/x-zip-compressed" ||
      name.endsWith(".zip"))
  ) {
    return extractZipContent(file, "Proton Pass/data.json");
  }

  if (format === "devolutionscsv" && name.endsWith(".zip")) {
    return extractZipCsv(file);
  }

  const text = await readFileAsText(file);
  if (format === "lastpasscsv" && (file.type === "text/html" || name.endsWith(".html"))) {
    return extractLastPassHtmlContent(text);
  }
  return text;
}

function readFileAsText(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.readAsText(file, "utf-8");
    reader.onload = (evt) => {
      resolve((evt.target as any).result);
    };
    reader.onerror = () => {
      reject(reader.error ?? new Error("FileReader error reading file"));
    };
  });
}

function extractLastPassHtmlContent(html: string): string {
  const doc = new DOMParser().parseFromString(html, "text/html");
  const pre = doc.querySelector("pre");
  if (pre == null) {
    throw new Error("LastPass html export has no <pre> content");
  }
  return pre.textContent;
}

/** Devolutions Password Manager wraps its CSV export in a zip; the CSV is the only entry. */
async function extractZipCsv(zipFile: File): Promise<string> {
  const zip = await new JSZip().loadAsync(zipFile);
  const entry = zip.file(/\.csv$/i)[0];
  if (entry == null) {
    throw new Error("Zip contains no .csv file");
  }
  return entry.async("string");
}

async function extractZipContent(zipFile: File, contentFilePath: string): Promise<string> {
  const zip = await new JSZip().loadAsync(zipFile);
  const entry = zip.file(contentFilePath);
  if (entry == null) {
    throw new Error(`Zip entry not found: ${contentFilePath}`);
  }
  return entry.async("string");
}
