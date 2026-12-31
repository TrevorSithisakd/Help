import { readdirSync, statSync } from "node:fs";
import { join } from "node:path";

export const files = (dir: string): string[] => readdirSync(dir).flatMap((f) => (statSync(join(dir, f)).isDirectory() ? files(join(dir, f)) : [join(dir, f)]));
