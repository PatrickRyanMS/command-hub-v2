import { joinSession } from "@github/copilot-sdk/extension";
import { attachProjectMonitor } from "../../../setup/context-monitor/project-scope.mjs";

await attachProjectMonitor(joinSession, import.meta.url);
