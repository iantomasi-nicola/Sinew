import { writeFileSync } from "node:fs";
import { buildCss } from "./generate.ts";

writeFileSync(new URL("../tokens.css", import.meta.url), buildCss());
