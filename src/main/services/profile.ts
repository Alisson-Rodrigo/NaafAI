import { homedir } from "node:os";
import { join } from "node:path";

// Keep downloaded voices and match logs independent of F.E.R.R.O and Electron's cache.
export const PROFILE_DIR = join(homedir(), ".naafai");
