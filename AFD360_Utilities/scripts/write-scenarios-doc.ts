import { writeFileSync } from "node:fs";
import { scenariosMarkdown } from "../shared/memoryDemo.ts";

writeFileSync(new URL("../docs/context-pack-scenarios.md", import.meta.url), scenariosMarkdown());
