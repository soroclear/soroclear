import { copyFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const packageRoot = dirname(dirname(fileURLToPath(import.meta.url)));

copyFileSync(
  join(packageRoot, "src", "styles.css"),
  join(packageRoot, "dist", "styles.css"),
);
