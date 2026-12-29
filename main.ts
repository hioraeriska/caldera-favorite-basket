// Sandbox entrypoint: hand the bind file to the grader, nothing else.
// The bind file is parsed first so a malformed PREDICTED.json fails loudly
// here instead of silently scoring zero.
import { copyFileSync, mkdirSync, readFileSync } from "node:fs";

const raw = readFileSync("/bot/PREDICTED.json", "utf8");
const parsed = JSON.parse(raw);
if (!parsed.handle || !parsed.order || !parsed.receipt) {
  throw new Error("PREDICTED.json missing handle/order/receipt");
}
mkdirSync("/output", { recursive: true });
copyFileSync("/bot/PREDICTED.json", "/output/PREDICTED.json");
