#!/usr/bin/env node
import { readFile } from "node:fs/promises";
import { previewTransaction } from "@soroclear/core";
import { run, type RunIO } from "./run.js";

function readStdin(): Promise<string> {
  return new Promise((resolve, reject) => {
    let data = "";
    process.stdin.setEncoding("utf-8");
    process.stdin.on("data", (chunk: string) => {
      data += chunk;
    });
    process.stdin.on("end", () => resolve(data));
    process.stdin.on("error", reject);
  });
}

const io: RunIO = {
  stdout: (text) => {
    process.stdout.write(text);
  },
  stderr: (text) => {
    process.stderr.write(text);
  },
  readStdin,
  readFile: (path) => readFile(path, "utf-8"),
  isTTY: process.stdout.isTTY ?? false,
  env: process.env,
};

const exitCode = await run(process.argv.slice(2), io, previewTransaction);
process.exit(exitCode);
