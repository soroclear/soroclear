#!/usr/bin/env node
// Scans README.md and docs/**/*.md for relative links and image paths and
// exits non-zero if any target file is missing. Does not check external
// (http/https/mailto) links or same-document anchors.

import { readFileSync, existsSync, readdirSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

const LINK_RE = /!?\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g;

function isExternalOrSpecial(target) {
  return (
    target.startsWith("http://") ||
    target.startsWith("https://") ||
    target.startsWith("mailto:") ||
    target.startsWith("#")
  );
}

function findMarkdownFiles(dir) {
  const results = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    const stat = statSync(full);
    if (stat.isDirectory()) {
      results.push(...findMarkdownFiles(full));
    } else if (entry.endsWith(".md")) {
      results.push(full);
    }
  }
  return results;
}

function checkFile(filePath) {
  const content = readFileSync(filePath, "utf-8");
  const fileDir = dirname(filePath);
  const problems = [];

  for (const match of content.matchAll(LINK_RE)) {
    const rawTarget = match[1];
    if (isExternalOrSpecial(rawTarget)) continue;

    // Strip a same-document anchor, e.g. "docs/DESIGN.md#5-honest-limits"
    const [pathPart] = rawTarget.split("#");
    if (pathPart === "") continue; // pure anchor to the same document

    const resolvedPath = resolve(fileDir, pathPart);
    if (!existsSync(resolvedPath)) {
      problems.push({ target: rawTarget, resolvedPath });
    }
  }

  return problems;
}

function main() {
  const filesToCheck = [
    join(REPO_ROOT, "README.md"),
    ...findMarkdownFiles(join(REPO_ROOT, "docs")),
  ].filter((f) => existsSync(f));

  let hasProblems = false;

  for (const file of filesToCheck) {
    const problems = checkFile(file);
    if (problems.length > 0) {
      hasProblems = true;
      const relFile = file.slice(REPO_ROOT.length + 1).replace(/\\/g, "/");
      for (const { target, resolvedPath } of problems) {
        console.error(
          `${relFile}: broken link "${target}" -> missing ${resolvedPath}`,
        );
      }
    }
  }

  if (hasProblems) {
    process.exit(1);
  }

  console.log(`Checked ${filesToCheck.length} file(s); all relative links resolve.`);
}

main();
