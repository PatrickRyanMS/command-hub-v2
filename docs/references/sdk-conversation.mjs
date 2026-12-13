/**
 * Optional SDK transport. Native file tools are view/glob/grep and apply_patch (Add/Update only);
 * delete/move, standalone directory mutations, shell, URL and terminal
 * are deliberately not exposed. Unsupported patch operations throw
 * sdk_patch_operation_unverified; other native filesystem mutations throw
 * sdk_filesystem_operation_unverified. Explicit context tiers are sent through
 * SessionConfig.contextTier and read back with model.getCurrent; missing/mismatched
 * long-context confirmation throws sdk_context_tier_unverified.
 * Native reservations retain ACP's native_reservation_transport_unverified refusal;
 * reserved workers use the existing brokered-mcp-v1 host operations instead.
 * No resume or OS sandbox is claimed. The Hub spawns and tracks the installed SDK
 * runtime and connects with forUri; only host-runner's owned-tree terminator proves
 * hierarchy exit, never client.stop(). The pinned 1.0.28 win32-x64 runtime binds
 * 127.0.0.1 only: the operator's 2026-12-01 probe-sdk-runtime-bind.mjs run observed
 * only an IPv4 loopback LISTENING address by PID; external probes timed out like
 * the loopback-only control listener.
 * Client-only test injection retains the legacy unobservable-child report.
 * Known unavailable Gemini models throw sdk_model_unavailable before launch;
 * other model/effort read-back failures fence, never substitute or fall back to ACP.
 *
 * HTTP MCP is scoped with exact server tools, source-qualified mcp: names, the
 * existing random-bearer loopback server and host authority on each operation.
 * The exact enabled server/tool sets are verified; reported descriptor fields
 * must match and unavailable fields are recorded, not guessed. Each successful or
 * content-bearing MCP completion requires a single-use authenticated receipt matching
 * the admitting turn's generation, tool name and argument digest. Explicit error-only failures with an
 * owned start are ordinary mcp_transport_failure observations; ambiguous shapes fence.
 * No emulation/fallback is used.
 */
import { lstatSync, mkdirSync, mkdtempSync, realpathSync } from "node:fs";
import { AsyncLocalStorage } from "node:async_hooks";
import { randomBytes, randomUUID } from "node:crypto";
import { spawn } from "node:child_process";
import { join, resolve } from "node:path";
import { MODEL } from "../../experiments/acp/live-probe.mjs";
import { createWorkspaceAccess, assertNativeWorkspace, NATIVE_READ_TOOLS } from "../orchestration/workspace-access.mjs";
import { contextBudgetReading, createContextBudget, openContextBudgetStore } from "../orchestration/context-budget.mjs";
import { createWorkspaceOperations } from "./workspace-operations.mjs";
import { composeProjectOperations, openProjectToolServer, projectToolArgumentDigest } from "./project-tools.mjs";
import { createHubIssueSessionTools } from "../orchestration/hub-tools.mjs";
import { validateConversationOptions } from "./conversation-options.mjs";
import { createSdkFilesystem, createSdkToolPolicy, sdkRefusal } from "./sdk-filesystem.mjs";
import { loadSdkRuntime } from "./sdk-loader.mjs";
import { observeSdkRuntime } from "./agent-runtime-versions.mjs";
import { terminateOwnedProcess, trackOwnedProcess } from "../host-runner/executor.mjs";

const ENV_KEYS = new Set(["PATH", "PATHEXT", "SYSTEMROOT", "WINDIR", "COMSPEC", "HOME", "USERPROFILE",
  "APPDATA", "LOCALAPPDATA", "TEMP", "TMP", "PROGRAMDATA", "PROGRAMFILES", "GH_CONFIG_DIR"]);
const errorText = error => String(error?.message ?? error).slice(0, 500);
const CONTEXT_TIMESTAMP_SKEW_MS = 1000;
function contentFreeMcpFailure(data, hostDenial = null) {
  const object = value => value !== null && typeof value === "object" && !Array.isArray(value);
  const keysOnly = (value, names) => object(value) && Object.keys(value).every(key => names.includes(key));
  const carriesContent = (value, seen = new Set()) => {
    if (value === null || typeof value !== "object" || seen.has(value)) return false;
    seen.add(value);
    return Object.entries(value).some(([key, item]) =>
      ["result", "content", "contents", "structuredContent", "fileEdits"].includes(key) ||
      carriesContent(item, seen));
  };
  if (!object(data) || data.success !== false || carriesContent(data) || !object(data.error) ||
      typeof data.error.message !== "string" ||
      !data.error.message.trim() || data.error.message.length > 4096 ||
      Object.hasOwn(data.error, "code") && (typeof data.error.code !== "string" ||
        !data.error.code.trim() || data.error.code.length > 128)) return false;
  for (const key of ["model", "interactionId", "parentToolCallId", "turnId"])
    if (Object.hasOwn(data, key) && (typeof data[key] !== "string" || !data[key] || data[key].length > 200)) return false;
  for (const key of ["isUserRequested", "rte", "sandboxed"])
    if (Object.hasOwn(data, key) && typeof data[key] !== "boolean") return false;
  if(hostDenial&&(data.error.code!=="denied"||
    data.error.message!==`Denied by preToolUse hook: ${hostDenial.reason}`))return false;
  if (Object.hasOwn(data, "toolTelemetry")) {
    const telemetry = data.toolTelemetry;
    if(hostDenial)return object(telemetry)&&Object.keys(telemetry).length===0;
    if (!keysOnly(telemetry, ["properties", "metrics"]) ||
        !keysOnly(telemetry.properties, ["failure_category", "failure_stage"]) ||
        telemetry.properties.failure_category !== "transport_failure" ||
        Object.hasOwn(telemetry.properties, "failure_stage") && telemetry.properties.failure_stage !== "invoke") return false;
    if (Object.hasOwn(telemetry, "metrics") &&
        (!keysOnly(telemetry.metrics, ["context_token_limit", "context_current_tokens", "large_output_threshold_bytes"]) ||
          Object.values(telemetry.metrics).some(value => typeof value !== "number" || !Number.isFinite(value) || value < 0))) return false;
  }
  return true;
}
function reportedMcpFields(server, expected) {
  const verifiedFields = ["name", "enabled"], unavailableFields = [];
  function headers(value) {
    if (!value || typeof value !== "object" || Array.isArray(value) ||
        Object.entries(value).some(([name, item]) => !name || typeof item !== "string"))
      throw new Error("Malformed MCP headers read-back.");
    return JSON.stringify(Object.entries(value).sort(([left], [right]) => left < right ? -1 : left > right ? 1 : 0));
  }
  for (const field of ["type", "url", "headers"]) {
    if (!Object.hasOwn(server, field)) { unavailableFields.push(field); continue; }
    if (field === "headers" ? headers(server[field]) !== headers(expected[field]) : server[field] !== expected[field])
      throw new Error("Reported MCP descriptor differs from the supplied server.");
    verifiedFields.push(field);
  }
  return { name: server.name, verifiedFields, unavailableFields };
}
function directory(path) {
  mkdirSync(path, { recursive: true, mode: 0o700 });
  const stat = lstatSync(path);
  if (!stat.isDirectory() || stat.isSymbolicLink() || realpathSync(path).toLowerCase() !== resolve(path).toLowerCase())
    throw sdkRefusal("runtime storage must be a physical directory");
}
async function bounded(promise, milliseconds, message, code = null) {
  let timer;
  try { return await Promise.race([promise, new Promise((_, reject) => {
    timer = setTimeout(() => reject(Object.assign(new Error(message), code ? { code } : {})), milliseconds);
  })]); } finally { clearTimeout(timer); }
}
function installedSdkRuntime(root) {
  // Mirror runtimeArtifacts.getRuntimePlatform/ensureRuntimeBundle's installed
  // @github/copilot-sdk-<platform> branch, without PATH, caches or downloads.
  const platform = process.platform === "linux"
    ? `${process.report?.getReport()?.header?.glibcVersionRuntime === undefined ? "linuxmusl" : "linux"}-${process.arch}`
    : `${process.platform}-${process.arch}`;
  if (!["win32", "darwin", "linux"].includes(process.platform) || !["x64", "arm64"].includes(process.arch))
    throw sdkRefusal("unsupported installed SDK runtime platform", "sdk_runtime_unavailable");
  const parts = ["runtimes", "copilot-sdk", "node_modules", "@github", `copilot-sdk-${platform}`, "prebuilds", platform];
  let base = root;
  for (const part of parts) {
    base = join(base, part);
    const stat = lstatSync(base);
    if (!stat.isDirectory() || stat.isSymbolicLink() || realpathSync(base).toLowerCase() !== resolve(base).toLowerCase())
      throw sdkRefusal("installed SDK runtime directories must be physical", "sdk_runtime_unavailable");
  }
  const executable = join(base, process.platform === "win32" ? "copilot-runtime.exe" : "copilot-runtime");
  for (const file of [executable, join(base, "runtime.node")]) {
    const stat = lstatSync(file);
    if (!stat.isFile() || stat.isSymbolicLink() || stat.nlink !== 1 || stat.size === 0)
      throw sdkRefusal("installed SDK runtime files are unavailable", "sdk_runtime_unavailable");
  }
  return executable;
}
async function listeningPort(child, failed, timeoutMs) {
  let stdout = "";
  let onData, onEnd;
  try {
    return await bounded(Promise.race([failed, new Promise((resolvePort, reject) => {
      const parse = streamEnded => {
        const match = stdout.match(streamEnded
          ? /listening on port (\d+)(?:\r?\n)?$/i
          : /listening on port (\d+)\r?\n/i);
        if (!match) return;
        const port = Number(match[1]);
        if (!Number.isSafeInteger(port) || port < 1 || port > 65535)
          reject(new Error("SDK runtime announced an invalid port."));
        else resolvePort(port);
      };
      onData = chunk => {
        stdout = (stdout + chunk.toString()).slice(-8192);
        parse(false);
      };
      onEnd = () => parse(true);
      child.stdout.on("data", onData);
      child.stdout.once("end", onEnd);
    })]), timeoutMs, "SDK runtime startup timed out.", "sdk_runtime_startup_timeout");
  } finally {
    if (onData) child.stdout.off("data", onData);
    if (onEnd) child.stdout.off("end", onEnd);
    // Continue draining without retaining runtime output.
    child.stdout?.resume();
  }
}
export function sdkContextReading(sessionId, data, observedAt = Date.now()) {
  return { sessionId, observedAt, contextInfo:
    Number.isSafeInteger(data?.currentTokens) && data.currentTokens >= 0 &&
    Number.isSafeInteger(data?.tokenLimit) && data.tokenLimit > 0
      ? { totalTokens: data.currentTokens, limit: data.tokenLimit } : null };
}

function assistantTurnEvent(event) {
  return ["assistant.message", "assistant.message_delta", "assistant.message_start", "assistant.turn_end"].includes(event.type);
}
function turnSessionErrorEvent(event) {
  return event.type === "abort" || event.type === "session.error";
}
const toolUseReasons = ["tool_use", "tool_calls"];
const normalizedReason = value => typeof value === "string" ? value.toLowerCase() : value;
function pinnedModelMatches(reported, pinned) {
  if (reported === pinned) return true;
  if (typeof reported !== "string" || typeof pinned !== "string" || !reported.startsWith(pinned)) return false;
  return /^(?:-\d{4}-\d{2}-\d{2}|-\d{8}|@\d{4}-\d{2}-\d{2}|@\d{8})$/
    .test(reported.slice(pinned.length));
}
const evidenceFlags = new Set(["failed", "refusal", "length", "max_tokens", "truncated", "incomplete",
  "outputLimitExceeded", "output_limit", "error", "aborted", "cancelled", "stopReason", "finishReason",
  "tool_use_unfinished", "empty", "overflow", "result", "messageId", "content", "ordering", "unknown"]);
const evidenceEventTypes = new Set(["assistant.message", "assistant.message_delta", "assistant.message_start",
  "assistant.turn_end", "tool.execution_start", "abort", "session.error"]);
function safeEvidenceFlag(flag) {
  return typeof flag === "string" && evidenceFlags.has(flag) ? flag : "unknown";
}
function safeEvidenceEventType(type) {
  return typeof type === "string" && evidenceEventTypes.has(type) ? type : "unknown";
}
function turnFailureIndicator(value, allowIntermediateToolUse = false) {
  if (!value || typeof value !== "object") return null;
  for (const [indicator, flag] of [
    ["failed", "failed"], ["refusal", "refusal"], ["length", "length"], ["max_tokens", "max_tokens"],
    ["truncated", "truncated"], ["incomplete", "incomplete"], ["outputLimitExceeded", "outputLimitExceeded"],
    ["outputLimit", "output_limit"], ["output_limit", "output_limit"], ["overflow", "overflow"],
    ["error", "error"], ["aborted", "aborted"], ["cancelled", "cancelled"]
  ])
    if (value[indicator]) return flag;
  const stopReason = normalizedReason(value.stopReason), finishReason = normalizedReason(value.finishReason);
  if (stopReason && !["stop", "end_turn"].includes(stopReason) &&
      !(allowIntermediateToolUse && toolUseReasons.includes(stopReason))) return "stopReason";
  if (finishReason && !["stop", "end_turn"].includes(finishReason) &&
      !(allowIntermediateToolUse && toolUseReasons.includes(finishReason))) return "finishReason";
  return null;
}
function eventFailureIndicator(event) {
  if (turnSessionErrorEvent(event)) return event.type === "abort" ? "aborted" : "error";
  if (!assistantTurnEvent(event)) return null;
  if (event.failureFlag) return safeEvidenceFlag(event.failureFlag);
  return turnFailureIndicator(event, true) ?? turnFailureIndicator(event.data, true);
}
function refusalEvidence(event, flag) {
  return { source: "event", eventType: safeEvidenceEventType(event?.type), flag: safeEvidenceFlag(flag) };
}
function refusal(result, flag, research, eventType = null) {
  return {
    stopReason: "refusal",
    ...(research ? { reason: "incomplete" } : {}),
    refusalEvidence: { source: eventType == null ? "result" : "event",
      eventType: eventType == null ? null : safeEvidenceEventType(eventType), flag: safeEvidenceFlag(flag) }
  };
}
export function acceptSdkTurn(result, records, { maxReportBytes = null, overflow = false } = {}) {
  const research = maxReportBytes != null;
  if (overflow) return { ...refusal(result, "overflow", research), refusalEvidence:
    { source: "turn", eventType: null, flag: "overflow" } };
  if (!result) return refusal(result, "result", research);
  const resultFlag = turnFailureIndicator(result) ?? turnFailureIndicator(result.data);
  if (resultFlag) return refusal(result, resultFlag, research);
  const id = result.data?.messageId ?? result.messageId;
  if (id != null && (typeof id !== "string" || !id ||
      result.data?.messageId != null && result.messageId != null && result.data.messageId !== result.messageId))
    return refusal(result, "messageId", research);
  let index = -1;
  for (let i = 0; i < records.length; i++) {
    const event = records[i], data = event.data ?? {};
    const flag = eventFailureIndicator(event);
    if (flag) return refusal(result, flag, research, event.type);
    if (event.type === "assistant.message" && (id == null || data.messageId === id)) index = i;
  }
  if (index < 0) return { ...refusal(result, "incomplete", research), refusalEvidence:
    { source: "turn", eventType: null, flag: "incomplete" } };
  const finalEvent = records[index], message = finalEvent.data ?? {};
  let finalSegmentStart = 0;
  for (let i = 0; i < records.length; i++)
    if (records[i].type === "tool.execution_start") finalSegmentStart = i + 1;
  const toolUseEvent = records.slice(finalSegmentStart).find(event =>
    assistantTurnEvent(event) &&
    (toolUseReasons.includes(normalizedReason(event.stopReason)) ||
     toolUseReasons.includes(normalizedReason(event.finishReason)) ||
     toolUseReasons.includes(normalizedReason(event.data?.stopReason)) ||
     toolUseReasons.includes(normalizedReason(event.data?.finishReason))));
  if (toolUseEvent) return refusal(result, "tool_use_unfinished", research, toolUseEvent.type);
  if (typeof message.content !== "string")
    return refusal(result, "content", research, records[index].type);
  if (message.messageId != null && records.slice(0, index).some(event =>
    event.type === "assistant.message" && event.data?.messageId === message.messageId))
    return refusal(result, "ordering", research, records[index].type);
  for (const event of records.slice(index + 1)) {
    if (event.type === "tool.execution_start" ||
        ["assistant.message_start", "assistant.message_delta", "assistant.message"].includes(event.type))
      return refusal(result, "ordering", research, event.type);
  }
  const bytes = Buffer.byteLength(message.content, "utf8");
  if (!bytes) return {
    ...refusal(result, "empty", research, "assistant.message"),
    ...(research ? { reason: "empty" } : {})
  };
  if (maxReportBytes != null && bytes > maxReportBytes) return {
    ...refusal(result, "output_limit", research, "assistant.message"),
    reason: "output_limit"
  };
  return { stopReason: "end_turn", ...(research ? { finalMessage: message.content } : {}) };
}

export function acceptSdkResearchReport(result, records, overflow = false) {
  return acceptSdkTurn(result, records, { maxReportBytes: 8192, overflow });
}

function compactTurnEvent(event) {
  if (!assistantTurnEvent(event) && !turnSessionErrorEvent(event) &&
      event.type !== "tool.execution_start") return null;
  const data = event.data ?? {};
  const failureFlag = eventFailureIndicator(event);
  if (turnSessionErrorEvent(event)) return { type: event.type, failed: true, failureFlag };
  if (event.type === "tool.execution_start")
    return { type: event.type, data: { toolCallId: data.toolCallId, messageId: data.messageId } };
  if (event.type === "assistant.message_start" || event.type === "assistant.message_delta")
    return { type: event.type, ...(failureFlag ? { failed: true, failureFlag } : {}),
      ...(toolUseReasons.includes(normalizedReason(event.stopReason)) ? { stopReason: normalizedReason(event.stopReason) } : {}),
      ...(toolUseReasons.includes(normalizedReason(event.finishReason)) ? { finishReason: normalizedReason(event.finishReason) } : {}),
      data: Object.fromEntries(
        ["messageId","stopReason","finishReason"]
          .filter(key => Object.hasOwn(data,key)).map(key => [key,data[key]])) };
  if (event.type === "assistant.message") return {
    type: event.type, ...(failureFlag ? { failed: true, failureFlag } : {}),
    ...(toolUseReasons.includes(normalizedReason(event.stopReason)) ? { stopReason: normalizedReason(event.stopReason) } : {}),
    ...(toolUseReasons.includes(normalizedReason(event.finishReason)) ? { finishReason: normalizedReason(event.finishReason) } : {}),
    data: Object.fromEntries(
    ["messageId","content","stopReason","finishReason"]
      .filter(key => Object.hasOwn(data,key)).map(key => [key,data[key]])) };
  return {
    type: event.type, ...(failureFlag ? { failed: true, failureFlag } : {}),
    ...(toolUseReasons.includes(normalizedReason(event.stopReason)) ? { stopReason: normalizedReason(event.stopReason) } : {}),
    ...(toolUseReasons.includes(normalizedReason(event.finishReason)) ? { finishReason: normalizedReason(event.finishReason) } : {}),
    data: Object.fromEntries(
      ["stopReason","finishReason"].filter(key => Object.hasOwn(data,key)).map(key => [key,data[key]]))
  };
}

// The second argument is only for deterministic tests; production always uses the verified loader.
export async function openSdkConversation(options, { createClient = null, loadSdk = loadSdkRuntime, createBudget = createContextBudget,
  cancelTimeoutMs = 5000, toolCloseTimeoutMs = 10000, executeGitHub,
  spawnRuntime = null, terminateRuntime = terminateOwnedProcess, runtimeStartupTimeoutMs = 30000 } = {}) {
  if (!Number.isSafeInteger(cancelTimeoutMs) || cancelTimeoutMs < 1 || cancelTimeoutMs > 30000 ||
      !Number.isSafeInteger(toolCloseTimeoutMs) || toolCloseTimeoutMs < 1 || toolCloseTimeoutMs > 10000)
    throw sdkRefusal("cancellation and tool cleanup require bounded deadlines");
  if (!Number.isSafeInteger(runtimeStartupTimeoutMs) || runtimeStartupTimeoutMs < 1 || runtimeStartupTimeoutMs > 30000)
    throw sdkRefusal("runtime startup requires a bounded deadline");
  const { root, dataDirectory, onText:baseText, onTool:baseTool, onConfiguration, onActivity:baseActivity, onContext,
    onThinking:baseThinking, onIntent:baseIntent, onUsage:baseUsage,
    onPermission, onGuard, onFilesystem, onEvent, onMcpInvocation,
    model = MODEL, purpose = "implementation", effort, contextTier = "default",
    nativeWorkspace = null, conversationMode = "restricted", projectOperations = null, workspaceTransport = "native",
    workspaceFootprint = null, contextContinuation: suppliedContinuation = null, contextMonitoring: suppliedMonitoring = null,
    coordinatorLifecycle = null, inspectToolInventory = false,
    hubIssueSession = null, admitSend } = options;
  if(coordinatorLifecycle&&(suppliedContinuation||suppliedMonitoring||
      Object.keys(coordinatorLifecycle).sort().join(",")!=="contextContinuation,contextMonitoring,pressureGate"||
      coordinatorLifecycle.contextContinuation?.profile!=="project_coordinator"))
    throw sdkRefusal("Coordinator lifecycle offer must bind only one SDK owner.","sdk_context_gate_unavailable");
  const contextContinuation=coordinatorLifecycle?.contextContinuation??suppliedContinuation;
  const contextMonitoring=coordinatorLifecycle?.contextMonitoring??suppliedMonitoring;
  const coordinatorMonitoring=contextContinuation?.profile==="project_coordinator";
  if(contextMonitoring&&(purpose==="coordinator"||hubIssueSession?.role==="project_coordinator")&&!coordinatorMonitoring)
    throw sdkRefusal("Coordinator monitoring requires the project coordinator continuation profile.","sdk_context_gate_unavailable");
  if(coordinatorMonitoring&&!coordinatorLifecycle?.pressureGate)
    throw sdkRefusal("Coordinator monitoring requires the host-owned pressure gate.","sdk_context_gate_unavailable");
  const pressureGate=coordinatorMonitoring?coordinatorLifecycle.pressureGate:null;
  const validGateIdentity=identity=>identity&&
    ["projectId","agentId","ownerId"].every(key=>typeof identity[key]==="string"&&identity[key].trim())&&
    Number.isSafeInteger(identity.generation)&&identity.generation>=0;
  if(pressureGate&&(!validGateIdentity(pressureGate.identity)||!validGateIdentity(contextMonitoring)||
      ["projectId","agentId","ownerId","generation"].some(key=>pressureGate.identity[key]!==contextMonitoring[key])))
    throw sdkRefusal("Pressure gate belongs to another owner.","sdk_context_gate_unavailable");
  const promptScope=new AsyncLocalStorage();
  const invocationScope=new AsyncLocalStorage();
  let ownedTurn=null;
  const defaults={onText:baseText,onTool:baseTool,onActivity:baseActivity,onThinking:baseThinking,onIntent:baseIntent,onUsage:baseUsage};
  function notify(name,...args){
    const turn=promptScope.getStore();
    if(turn?.lease){
      if(turn.retired||turn!==ownedTurn||closing||ended)return;
      turn.lease.assertAuthority();
      const pending=turn.lease.handlers[name]?.(...args);
      if(pending?.then)turn.notifications.push(Promise.resolve(pending));
      return pending;
    }
    return defaults[name]?.(...args);
  }
  const onText=(...args)=>notify("onText",...args),onTool=(...args)=>notify("onTool",...args),
    onActivity=(...args)=>notify("onActivity",...args),onThinking=(...args)=>notify("onThinking",...args),
    onIntent=(...args)=>notify("onIntent",...args),onUsage=(...args)=>notify("onUsage",...args);
  const research = nativeWorkspace?.role === "research";
  const { brokered } = validateConversationOptions({ model, purpose,
    effort: effort === undefined ? "high" : effort, contextTier, nativeWorkspace, conversationMode,
    projectOperations: research ? null : projectOperations, workspaceTransport, contextContinuation, contextMonitoring,
    inspectToolInventory, hubIssueSession: research ? null : hubIssueSession, transport:"sdk" });
  pressureGate?.setFenceHandler(stopPressuredGeneration);
  if (["gemini-3.7-flash", "gemini-3.8-flash", "gemini-4-argon"].includes(model))
    throw sdkRefusal("the pinned SDK does not serve retired Gemini models", "sdk_model_unavailable");
  const sdk = createClient && !spawnRuntime ? null : await loadSdk(root);
  const scope = nativeWorkspace && !brokered ? createWorkspaceAccess({ ...nativeWorkspace, onActivity }) : null;
  if (scope && conversationMode !== "plain") assertNativeWorkspace(scope.root);
  if (brokered) assertNativeWorkspace(nativeWorkspace.root);
  const base = join(dataDirectory, "live"); directory(base);
  const logDirectory = mkdtempSync(join(base, "sdk-session-")), stateRoot = join(logDirectory, "state");
  directory(stateRoot);
  const home = join(dataDirectory, "sdk-home"); directory(home);
  let releaseContext;
  const contextReady = new Promise(resolve => { releaseContext = resolve; });
  let contextReading = null, contextBudget = null, contextSamples = contextReady, contextNotifications = Promise.resolve(), contextRetired = false;
  const monitoringIdentity = contextMonitoring ? Object.freeze({ ...contextMonitoring }) : null;
  let usageBinding = null, contextPeak = null, contextState = null, contextStopped = false;
  let contextStarting = true, startupContextFailure = null;
  const contextFailures = [];
  let mcpPending = 0, mcpChecks = Promise.resolve();
  const contextMonitor = contextMonitoring ? { async beforeOrdinaryWork() {
    for(;;){
      const samples=contextSamples;
      await samples;
      if (!contextBudget) throw new Error("The owned runtime's context monitor is not ready.");
      const status=await contextBudget.beforeOrdinaryWork();
      pressureGate?.reconcileStatus(status);
      if(coordinatorMonitoring&&samples!==contextSamples)continue;
      if(coordinatorMonitoring){
        let allowed=true;
        try{pressureGate.assertOrdinary();}catch{allowed=false;}
        contextState={...status,allowed,reason:allowed?status.reason:`Coordinator pressure gate is ${pressureGate.state}.`};
        return contextState;
      }
      return status;
    }
  } } : null;
  function assertCoordinatorOrdinary() {
    if(!coordinatorMonitoring)return;
    pressureGate.assertOrdinary();
    contextContinuation.beforeOrdinaryWork();
    pressureGate.assertOrdinary();
  }
  async function beforeCoordinatorOrdinary() {
    if(!coordinatorMonitoring)return;
    await contextMonitor.beforeOrdinaryWork();
    assertCoordinatorOrdinary();
  }
  async function readBudgetContext(){
    if(!coordinatorMonitoring||typeof session?.rpc.metadata?.contextInfo!=="function")
      return contextReading&&structuredClone(contextReading);
    const owner=usageBinding;
    let result;
    try{result=await session.rpc.metadata.contextInfo({promptTokenLimit:0,outputTokenLimit:0});}
    catch(error){pressureGate.markUnknown();throw error;}
    if(contextRetired||closing||ended||usageBinding!==owner||session.sessionId!==owner.sessionId)
      throw sdkRefusal("Context metadata belongs to a retired runtime.","sdk_context_metadata_unavailable");
    const info=result?.contextInfo;
    if(!pinnedModelMatches(info?.modelName,model)){pressureGate.markUnknown();throw sdkRefusal("Context metadata is unavailable or tokenized for another model.","sdk_context_metadata_unavailable");}
    let reading;
    try{reading=contextBudgetReading(info);}catch(error){pressureGate.markUnknown();throw error;}
    const observed={sessionId:owner.sessionId,observedAt:Date.now(),timestampValid:true,
      source:"sdk-session-metadata-context-info",contextInfo:{totalTokens:info.totalTokens,limit:info.limit}};
    pressureGate?.observe(observed);
    contextReading=observed;
    if(reading.stopped){contextStopped=true;contextPeak=observed;}
    return structuredClone(observed);
  }
  const lifecycleOperations=coordinatorMonitoring?{
    tools:contextContinuation.tools,
    call(name,args){
      if(!canUse())throw sdkRefusal("Lifecycle tools need an active owned turn.");
      assertLifecycle(name);
      return contextContinuation.call(name,args);
    },
    close(){},deactivate(){},activate(){},
  }:null;
  function assertLifecycle(name){
    if(ownedTurn?.recoveryOnly&&contextContinuation.isRecoveryOnly?.()&&
      ["context_handoff_read","context_handoff_acknowledge"].includes(name)){
      pressureGate.assertOrdinary();
      return;
    }
    pressureGate.assertCheckpoint(ownedTurn?.checkpointCapability,name);
  }
  const workspaceOperations = brokered ? createWorkspaceOperations({ workspace: nativeWorkspace, onActivity, guidanceRoot: root,
    footprint: workspaceFootprint, contextContinuation, contextMonitor }) : research ? null : projectOperations;
  const issueSession=hubIssueSession&&{...hubIssueSession,assertAuthority(){
    const turn=promptScope.getStore();
    if(turn?.lease){
      turn.lease.assertAuthority();
      pressureGate?.assertOrdinary();
      return turn.lease.hubIssueSession?.assertAuthority();
    }
    if(ownedTurn?.sent)pressureGate?.assertOrdinary();
    return hubIssueSession.assertAuthority();
  }};
  const issueTools = createHubIssueSessionTools({ session: research ? null : issueSession, execute: executeGitHub,
    canUse: () => canUse() && !metadataTurn && ownedTurn?.confirmed === false,
    async beforeOrdinaryWork() {
      await beforeCoordinatorOrdinary();
      if (contextMonitor) {
        const status = await contextMonitor.beforeOrdinaryWork();
        if (!status.allowed) throw new Error(status.reason);
      }
      contextContinuation?.beforeOrdinaryWork();
    } });
  const operations = composeProjectOperations(workspaceOperations, issueTools.operations,lifecycleOperations);
  const authenticatedInvocations = [];
  let lastInvocationId = 0, turnInvocationFloor = 0, nextTurnGeneration = 0, mcpVerification = null;
  const attributedOperations=operations&&{...operations,call(name,args,context){
    const turn=ownedTurn;
    if(!turn?.lease&&!coordinatorMonitoring)return operations.call(name,args,context);
    const digest=projectToolArgumentDigest(args??{}),toolName=`command_hub-${name}`,toolCallId=context?.toolCallId;
    const specific=toolCallId?toolCalls.get(toolCallId):null;
    const tool=specific&&!specific.hostDenial&&!specific.operationAttributed&&specific.sourceTurn===turn&&
      specific.argumentDigest===digest&&specific.name===toolName? specific:
      !toolCallId?[...toolCalls.values()].find(item=>!item.hostDenial&&!item.operationAttributed&&item.sourceTurn===turn&&
        item.argumentDigest===digest&&item.name===toolName):null;
    if(turn?.lease&&(!tool||turn.confirmed||turn.retired))throw new Error("Tool request has no current source-correlated SDK start.");
    if(tool)tool.operationAttributed=true;
    return promptScope.run(turn,()=>{
      turn?.lease?.assertAuthority();
      const lifecycle=lifecycleOperations?.tools.some(tool=>tool.name===name);
      let issued=false,settled=false,operationId=null;
      return Promise.resolve().then(async()=>{
        if(!lifecycle)await beforeCoordinatorOrdinary();
        if(!lifecycle&&coordinatorMonitoring){
          const id=tool?(tool.operationId??=randomUUID()):randomUUID();
          const prior=contextContinuation.lookupEffect?.(id);
          if(prior){
            if(!prior.settled)throw new Error("This operation is already in flight or uncertain; no silent retry.");
            assertCoordinatorOrdinary();settled=true;return prior.result;
          }
          operationId=contextContinuation.beginEffect?.({operationId:id,name,argumentDigest:digest});
        }
        if(!lifecycle)assertCoordinatorOrdinary();
        else assertLifecycle(name);
        issued=true;
        return operations.call(name,args,context);
      }).then(async result=>{
        turn?.lease?.assertAuthority();
        if(lifecycle)assertLifecycle(name);
        if(!lifecycle&&coordinatorMonitoring){
          // An issued effect is retained for reconciliation even when its result crosses the cutoff.
          if(operationId)contextContinuation.settleEffect(operationId,result);
          settled=true;
          assertCoordinatorOrdinary();
        }
        return result;
      }).catch(error=>{
        if(operationId){
          if(!issued||error.name==="ZodError")contextContinuation.settleEffect(operationId,{notIssued:true,error:String(error.message).slice(0,2000)});
          else if(!settled)contextContinuation.uncertainEffect?.(operationId,error.message);
        }
        throw error;
      });
    });
  }};
  const toolServer = operations ? await openProjectToolServer({ root, operations:attributedOperations, onActivity,
    maxRequestBodySize: brokered ? 256 * 1024 : 64 * 1024,
    getInvocationTurn: () => active && !closing && ownedTurn && !ownedTurn.retired ? ownedTurn.invocationGeneration : null,
    onInvocation(invocation) {
      lastInvocationId = Math.max(lastInvocationId, invocation.id);
      const observed = { ...invocation, observedAt: Date.now() };
      if (active && !closing && ownedTurn && !ownedTurn.retired &&
          invocation.turnGeneration === ownedTurn.invocationGeneration) {
        if (authenticatedInvocations.length >= 1024) {
          fence("mcp_unverified_tool_result", "MCP invocation receipt capacity exceeded; session permanently fenced.");
          return;
        }
        authenticatedInvocations.push(observed);
      }
      onMcpInvocation?.(structuredClone(observed));
    } }) : null;
  const toolNames = toolServer?.toolNames ?? [];
  const mcpServers = toolServer ? { command_hub: { type: "http", url: toolServer.descriptor.url,
    headers: Object.fromEntries(toolServer.descriptor.headers.map(header => [header.name, header.value])),
    tools: operations.tools.map(tool => tool.name), timeout: 30000 } } : {};
  const expectedMcpServers = structuredClone(mcpServers);
  const availableTools = [
    ...(scope ? [...NATIVE_READ_TOOLS.filter(name => scope.role !== "project_coordinator" || name === "view").map(name => `builtin:${name === "grep" ? "rg" : name}`),
      ...(["coding", "testing", "direct"].includes(scope.role) ? ["builtin:apply_patch"] : [])] : []),
    ...toolNames.map(name => `mcp:${name}`),
  ];
  const expectedTools = availableTools.map(name => name.slice(name.indexOf(":") + 1)).sort();
  const cwd = scope?.root ?? logDirectory;
  let active = false, prompting = false, metadataTurn = false, closing = null, ended = false, session = null, client = null;
  let runtimeChild = null, runtimeFailed = null;
  let modelFence = null, failure = null, boundary = false, cancelled = false;
  let runtimeObservation = { runtimeVersion: null, observed: false };
  let pinRevision = 0, readPinRevision = -1, interruptPrompt = null, cancelling = null;
  let streamedMessages = new Set(), streamedThinking = new Set(), completedMessages = new Set(), completedThinking = new Set(), inventory = null;
  const toolCalls = new Map();
  let orderedEvents=Promise.resolve();
  const eventOrigins=new Map(),retiredMessages=new Set(),retiredTools=new Set();
  function sourceTurn(event,turn){
    if(turn.terminalQueued)return null;
    if(eventOrigins.has(event.id))return eventOrigins.get(event.id)===turn?turn:null;
    const data=event.data??{};
    if(retiredMessages.has(data.messageId)||retiredTools.has(data.toolCallId))return null;
    const parent=eventOrigins.get(event.parentId);
    if(event.type==="user.message"&&data.content!==turn.sentText)return null;
    if(parent&&parent!==turn&&event.type!=="user.message")return null;
    if(eventOrigins.size>=200000)throw new Error("SDK source lineage capacity reached; explicit rotation is required.");
    // 1.0.105 has linear persisted parents and ephemeral completion events, not a complete prompt tree.
    // SDK session.sendWithCompletion drains its exact completionEventId through synchronous _dispatchEvent.
    // Our ordered queue below additionally drains async host observers before permitting another prompt.
    if(typeof event.id==="string"&&event.id)eventOrigins.set(event.id,turn);
    if(event.type==="session.idle")turn.terminalQueued=true;
    return turn;
  }
  const canUse = () => active && !cancelled && !closing && !failure && !modelFence && mcpPending === 0;
  const canUseHost = () => canUse() && (!metadataTurn || brokered);
  function deactivate() { active = false; scope?.deactivate(); operations?.deactivate(); }
  const lifecycleToolNames=lifecycleOperations?.tools.map(tool=>`command_hub-${tool.name}`)??[];
  const policy = createSdkToolPolicy({ scope, stateRoot, toolNames, canUse, canUseHost,
    assertOrdinaryWork:assertCoordinatorOrdinary,lifecycleToolNames,
    assertLifecycleWork:name=>assertLifecycle(name.replace(/^command_hub-/,"")) });
  function reportDenial(value) {
    const recoverable = ["private_path", "protected_write", "readonly_role", "metadata_readonly", "write_ownership", "coordinator_read_budget",
      "ENOENT", "EISDIR", "ENOTDIR", "EACCES"].includes(value.code);
    onTool?.({ ...value, denied: true, recoverable });
  }
  function recordContextFailure(stage, error) {
    let message = "Unprintable callback error.";
    try { message = errorText(error); } catch {}
    try { if (contextFailures.length < 8) contextFailures.push({ stage, message }); } catch {}
  }
  function fence(code, message, detail = {}, abortRuntime = true, turnRefusal = null) {
    pressureGate?.requireReconciliation(message);
    const error = Object.assign(new Error(message), { code });
    if (code === "model_changed_unrequested") modelFence ??= error;
    failure ??= error; deactivate();
    interruptPrompt?.(modelFence ?? failure, turnRefusal);
    if (abortRuntime) void bounded(Promise.resolve().then(() => session?.abort()), cancelTimeoutMs,
      "SDK fence abort timed out.").catch(() => {});
    try {
      Promise.resolve(onConfiguration?.({ model, effort, modelConfirmed: false, effortConfirmed: false,
        fenced: true, code, ...runtimeObservation, ...detail }))
        .catch(error => recordContextFailure("onConfiguration", error));
    } catch (error) { recordContextFailure("onConfiguration", error); }
    return modelFence ?? failure;
  }
  async function verifyPinned() {
    if (modelFence || failure) throw modelFence ?? failure;
    const revision = pinRevision;
    let current;
    try {
      current = await session.rpc.model.getCurrent();
      if (!current || typeof current !== "object" || Array.isArray(current) ||
          typeof current.modelId !== "string" || !/^[a-z0-9][a-z0-9._@-]{0,255}$/i.test(current.modelId) ||
          Object.hasOwn(current, "reasoningEffort") &&
          (typeof current.reasoningEffort !== "string" || !/^[a-z][a-z0-9_-]{0,31}$/i.test(current.reasoningEffort)))
        throw new Error("Missing or malformed model/effort read-back.");
    } catch {
      throw fence("model_readback_unavailable", "Pinned model/effort read-back is unavailable; session permanently fenced.",
        { source: "model.getCurrent" });
    }
    const effortAdvertised = Object.hasOwn(current, "reasoningEffort");
    if (!pinnedModelMatches(current.modelId, model) ||
        effort !== undefined && (!effortAdvertised || current.reasoningEffort !== effort))
      throw fence("model_changed_unrequested", "Pinned model/effort changed without a Hub request; session fenced, no fallback.",
        { effectiveModel: current.modelId ?? null, effectiveEffort: effortAdvertised ? current.reasoningEffort : null });
    if (contextTier === "long_context" && current.contextTier !== contextTier ||
        current.contextTier && current.contextTier !== contextTier)
      throw sdkRefusal("the explicitly requested context tier was not confirmed", "sdk_context_tier_unverified");
    if (modelFence || failure) throw modelFence ?? failure;
    readPinRevision = revision;
    return { model, effort, effectiveModel: current.modelId,
      effectiveEffort: effortAdvertised ? current.reasoningEffort : null,
      modelConfirmed: true, effortAdvertised, effortConfirmed: effortAdvertised };
  }
  async function verifyInventory() {
    if (modelFence || failure) throw modelFence ?? failure;
    try {
      await session.rpc.tools.initializeAndValidate();
      const metadata = await session.rpc.tools.getCurrentMetadata();
      if (!Array.isArray(metadata?.tools)) throw new Error("Runtime tool inventory is unavailable.");
      const names = metadata.tools.map(tool => tool.name).sort();
      if (JSON.stringify(names) !== JSON.stringify(expectedTools)) throw new Error("Runtime tool inventory differs from the exact profile.");
      inventory = { sessionId: session.sessionId, tools: names, verified: true, transport: "sdk" };
    } catch {
      throw fence("sdk_tool_inventory_mismatch", "The runtime's exact tool inventory could not be verified; session permanently fenced.",
        { source: "session.tools" });
    }
  }
  function checkMcpServer(server) {
    return server.name === "command_hub" && Boolean(toolServer);
  }
  async function verifyMcpConfiguration() {
    if (modelFence || failure) throw modelFence ?? failure;
    try {
      const servers = (await session.rpc.mcp.listConfigured())?.servers;
      if (!Array.isArray(servers) || servers.some(server => !server || typeof server.name !== "string" ||
          server.enabled !== true) || JSON.stringify(servers.map(server => server.name).sort()) !==
          JSON.stringify(Object.keys(expectedMcpServers).sort()))
        throw sdkRefusal("MCP configuration differs from the exact Hub server", "sdk_mcp_configuration_mismatch");
      mcpVerification = { servers: servers.map(server => reportedMcpFields(server, expectedMcpServers[server.name])),
        toolNames: [...toolNames], proofByUse: "authenticated-invocation-receipts" };
    } catch {
      throw fence("sdk_mcp_configuration_mismatch",
        "MCP configuration: server set or reported HTTP descriptor differs from the exact supplied servers; session permanently fenced.");
    }
  }
  function recheckMcp() {
    // createSession can emit lifecycle events before returning its session handle;
    // startup performs the same authoritative check before granting any tools.
    if (!session) return;
    // Lifecycle payloads can omit server identities; the configuration RPC is authoritative.
    // Keep tool privileges suspended until that exact-session check settles.
    mcpPending++;
    mcpChecks = mcpChecks.then(verifyMcpConfiguration).catch(() => {}).finally(() => { mcpPending--; });
  }
  function contextFailed(error, isCurrent = () => true, ingestion = false) {
    try {
      if (contextRetired || closing || ended || !isCurrent()) return;
      pressureGate?.markUnknown();
      pressureGate?.requireReconciliation(errorText(error));
      if (ingestion) recordContextFailure(contextStarting ? "startup-ingestion" : "context-ingestion", error);
      if (contextStarting && ingestion) {
        startupContextFailure ??= "SDK startup usage ingestion failed.";
        contextStopped = true;
        try { contextBudget?.requireReconciliation?.(); }
        catch (failure) { recordContextFailure("startup-reconciliation", failure); }
        return;
      }
      const refusal = fence("sdk_context_monitor_failed", "SDK context usage notification failed; session permanently fenced.",
        { source: "sdk-session-usage-info" });
      refusal.cause ??= error;
    } catch (failure) { recordContextFailure("context-fence", failure); }
  }
  async function drainContextSamples() {
    let pending;
    do { pending = contextSamples; await pending; } while (pending !== contextSamples);
  }
  function stopPressuredGeneration(){
    if(pressureGate?.state!=="hard-stopped"||!ownedTurn?.sent||ownedTurn.checkpointCapability||ownedTurn.pressureAbort)return;
    ownedTurn.pressureAbort=true;
    ownedTurn.pressureShutdown=bounded(session.abort(),cancelTimeoutMs,
      "Coordinator cutoff interruption was not confirmed.","coordinator_context_interruption_failed");
    ownedTurn.pressureShutdown.catch(error=>contextFailed(error,()=>!contextRetired));
  }
  function usageEvent(event) {
    let isCurrent = () => !contextRetired;
    try {
      if (event.agentId != null || contextRetired) return;
      const owner = usageBinding;
      const claims = name => [
        ...(Object.hasOwn(event, name) ? [event[name]] : []),
        ...(event.data != null && Object.hasOwn(event.data, name) ? [event.data[name]] : []),
      ];
      const claimedSessions = claims("sessionId"), claimedGenerations = claims("generation");
      isCurrent = () => !contextRetired && usageBinding !== null && (!owner || owner === usageBinding) &&
        session.sessionId === usageBinding.sessionId &&
        claimedSessions.every(value => value === usageBinding.sessionId) &&
        claimedGenerations.every(value => value === usageBinding.generation);
      if (owner && !isCurrent()) return;
      // Pinned usage events have no turn ID. The owned session/generation is the safe scope:
      // any same-session cutoff latches, even from an older turn; only retirement rejects it.
      const sample = { ...sdkContextReading(owner?.sessionId ?? null, event.data, NaN), timestampValid: false };
      const receivedAt = Date.now();
      let callbackEvent = null, callbackFailure = null;
      const ingest = async () => {
        if (!isCurrent()) return;
        const observed = { ...sample, sessionId: usageBinding.sessionId, source: "sdk-session-usage-info" };
        pressureGate?.observe(observed);
        let status = contextBudget ? await contextBudget.ingest(observed, { isCurrent }) : null;
        if (!isCurrent()) return;
        contextReading = observed;
        if(coordinatorMonitoring&&status?.errorKind==="telemetry"&&typeof session.rpc.metadata?.contextInfo==="function"){
          // An advisory event can lack usable timestamp/capacity metadata. Suspend admission and
          // obtain one independent, owned RPC observation before escalating; never clear the stop latch.
          status=await contextBudget.beforeOrdinaryWork();
          if(!isCurrent())return;
        }
        contextState = status;
        if(coordinatorMonitoring&&status?.stopped&&ownedTurn?.sent&&!ownedTurn.checkpointCapability&&!ownedTurn.pressureAbort){
          ownedTurn.pressureAbort=true;
          ownedTurn.pressureShutdown=bounded(Promise.resolve().then(()=>session.abort()),cancelTimeoutMs,
            "Coordinator cutoff interruption was not confirmed.","coordinator_context_interruption_failed");
          ownedTurn.pressureShutdown.catch(error=>contextFailed(error,isCurrent));
        }
        if (contextStarting && status?.errorKind === "storage") startupContextFailure ??= status.error;
        const counters = observed.contextInfo, peak = contextPeak?.contextInfo;
        const cutoff = counters !== null && contextBudgetReading(counters).stopped;
        if (cutoff && observed.timestampValid && (!peak ||
            BigInt(counters.totalTokens) * BigInt(peak.limit) > BigInt(peak.totalTokens) * BigInt(counters.limit)))
          contextPeak = observed;
        contextStopped ||= status?.stopped === true || (coordinatorMonitoring?pressureGate?.state === "hard-stopped":cutoff);
        contextNotifications = contextNotifications.then(async () => {
          await drainContextSamples();
          if (!isCurrent() || failure || modelFence) return;
          if (callbackFailure !== null) throw callbackFailure;
          await onEvent?.(callbackEvent);
          await drainContextSamples();
          if (!isCurrent() || failure || modelFence) return;
          await onContext?.({ ...structuredClone(contextPeak ?? contextReading), cutoff: contextStopped,
            status: structuredClone(contextState) });
        }).catch(error => contextFailed(error, isCurrent));
      };
      contextSamples = contextSamples.then(ingest, error => {
        recordContextFailure("context-chain", error);
        return ingest();
      }).catch(error => contextFailed(error, isCurrent, true));
      // Queue counters before inspecting timestamp metadata or cloning observer data.
      let timestamp = null;
      try {
        const supplied = event.timestamp;
        if (typeof supplied === "string") {
          timestamp = supplied;
          sample.observedAt = Date.parse(supplied);
          sample.timestampValid = Number.isSafeInteger(sample.observedAt) && sample.observedAt >= 0 &&
            sample.observedAt <= receivedAt + CONTEXT_TIMESTAMP_SKEW_MS;
        }
      } catch { /* Timestamp failures leave the queued counters intact and permanently unobserved. */ }
      Object.freeze(sample.contextInfo); Object.freeze(sample);
      if(usageBinding)pressureGate?.observe(sample);
      stopPressuredGeneration();
      try {
        if (onEvent) callbackEvent = structuredClone({ ...Object.fromEntries(Object.keys(event)
          .filter(key => key !== "timestamp").map(key => [key, event[key]])), timestamp });
      } catch (error) { callbackFailure = error; }
    } catch (error) {
      pressureGate?.requireReconciliation(error.message);
      const fail = () => contextFailed(error, isCurrent, true);
      contextSamples = contextSamples.then(fail, fail);
    }
  }
  function assertStartupContext(status = null) {
    if (status?.errorKind === "storage") startupContextFailure ??= status.error;
    if (startupContextFailure === null) return;
    contextStopped = true;
    try { contextBudget?.requireReconciliation?.(); }
    catch (error) { recordContextFailure("startup-reconciliation", error); }
    throw Object.assign(fence("sdk_context_startup_stopped",
      "Startup context storage or telemetry failed. This generation remains stopped; reconcile before reopening.",
      { source: "sdk-session-usage-info", stopped: true }), { stopped: true, preserveSnapshot: true });
  }
  function eventHandler(event) {
    if(contextRetired||closing||ended)return;
    if(event.type==="session.usage_info"){
      try{
        const origin=eventOrigins.get(event.parentId);
        if(origin&&typeof event.id==="string"&&eventOrigins.size<200000)eventOrigins.set(event.id,origin);
      }catch{ /* Telemetry ingestion must not depend on optional lineage metadata. */ }
    }
    if(typeof event.type==="string"&&(event.type.startsWith("assistant.")||event.type.startsWith("tool.execution_"))){
      const data=event.data??{},origin=eventOrigins.get(event.id)??eventOrigins.get(event.parentId);
      if(origin?.retired||retiredMessages.has(data.messageId)||retiredTools.has(data.toolCallId))return;
    }
    const turn=ownedTurn;
    if(turn?.lease&&event.type!=="session.usage_info"){
      let origin,retained;
      try{retained=structuredClone(event);origin=sourceTurn(retained,turn);}
      catch(error){fence("sdk_attribution_failed",error.message);return;}
      if(!origin)return;
      // Known retired identities are rejected; gaps/ephemeral events use the SDK's ordered completion barrier.
      orderedEvents=orderedEvents.then(async()=>{
        if(origin.retired||origin!==ownedTurn||closing||ended)return;
        await promptScope.run(origin,async()=>{
          await onEvent?.(structuredClone(retained));
          if(origin.retired||origin!==ownedTurn||closing||ended)return;
          origin.lease.assertAuthority();
          handleEvent(retained,true);
          await Promise.all(origin.notifications.splice(0));
          if(retained.type==="session.idle"){
            if(toolCalls.size)throw new Error("SDK idle preceded an owned tool completion; attribution is unconfirmed.");
            origin.complete();
          }
        });
      }).catch(error=>fence("sdk_attribution_failed",error.message));
      return;
    }
    try { handleEvent(event); }
    catch (error) {
      const fail = () => contextFailed(error, () => !contextRetired, true);
      contextSamples = contextSamples.then(fail, fail);
    }
  }
  function handleEvent(event,observed=false) {
    if (event.agentId != null || contextRetired || closing || ended) return;
    const data = event.data ?? {};
    if(typeof data.messageId==="string")ownedTurn?.messageIds?.add(data.messageId);
    let turnRecord = null;
    if (active && ownedTurn && !ownedTurn.retired && !ownedTurn.turnOverflow) {
      try {
        turnRecord = compactTurnEvent(event);
        if (turnRecord && ownedTurn.turnEvents.length >= 100000) {
          ownedTurn.turnOverflow = true; ownedTurn.turnEvents = [];
        } else if (turnRecord) ownedTurn.turnEvents.push(turnRecord);
      } catch {
        ownedTurn.turnOverflow = true; ownedTurn.turnEvents = [];
      }
    }
    if (event.type === "session.usage_info") { usageEvent(event); return; }
    if (event.type === "session.model_change" && pinnedModelMatches(data.newModel, model)) pinRevision++;
    if (event.type === "session.model_deselected" ||
        event.type === "session.model_change" && !pinnedModelMatches(data.newModel, model) ||
        ["assistant.turn_start", "assistant.turn_end"].includes(event.type) && data.model &&
          !pinnedModelMatches(data.model, model))
      fence("model_changed_unrequested", "Runtime changed the explicit pinned model without a Hub request.",
        { source: event.type, effectiveModel: data.newModel ?? data.model ?? null });
    if (event.type === "session.mcp_servers_loaded" && data.servers?.some(server => server.name && server.status &&
      !["disabled", "stopped", "not_configured"].includes(server.status) && !checkMcpServer(server)) ||
        event.type === "session.mcp_server_status_changed" && data.serverName &&
        data.status && !["disabled", "stopped", "not_configured"].includes(data.status) && !checkMcpServer({ name: data.serverName }))
      fence("mcp_server_unrequested", "An MCP server was activated outside the exact Hub configuration.");
    else if (["session.mcp_servers_loaded", "session.mcp_server_status_changed"].includes(event.type)) recheckMcp();
    if (event.type === "session.error" && !failure && !closing && !ended) {
      const flag = turnRecord ? eventFailureIndicator(turnRecord) : "error";
      const turnRefusal = active ? {
        stopReason: "refusal",
        ...(research ? { reason: "incomplete" } : {}),
        refusalEvidence: refusalEvidence(turnRecord ?? event, flag ?? "error")
      } : null;
      fence("sdk_session_failed", data.message ?? "SDK session failed.", {}, true,
        turnRefusal);
    }
    if (event.type === "abort") {
      const pressureAbort=ownedTurn?.pressureAbort&&!ownedTurn.cancelRequested&&!cancelling;
      if(!pressureAbort){
        cancelled = true;
        if (ownedTurn && !failure) ownedTurn.cancelRequested = true;
      }
      deactivate();
    }
    if (["session.idle", "abort"].includes(event.type) && ownedTurn) {
      ownedTurn.confirmed = true; ownedTurn.awaitingEnd = false;
      if(!ownedTurn.lease)ownedTurn.complete();
      clearTimeout(ownedTurn.endTimer);
      if (ownedTurn.cancelRequested && !failure && !closing && !ended) interruptPrompt?.(null);
      if (!prompting) ownedTurn = null;
    }
    if ((modelFence || failure || cancelled || closing || ended) &&
        (event.type.startsWith("assistant.") || event.type.startsWith("tool.execution_"))) return;
    let invocation = null, transportFailure = false, hostDenied = false;
    if (event.type === "tool.execution_complete") {
      const tool = typeof data.toolCallId === "string" && data.toolCallId ? toolCalls.get(data.toolCallId) : null;
      if (!tool) {
        fence(toolServer ? "mcp_unverified_tool_result" : "sdk_tool_inventory_mismatch",
          "Tool completion has no preceding owned start; session permanently fenced.");
        return;
      }
      if (toolServer && toolNames.includes(tool.name)) {
        if(tool.hostDenial){
          if(!active||closing||!contentFreeMcpFailure(data,tool.hostDenial)){
            fence("mcp_unverified_tool_result","MCP completion contradicts the source-correlated host denial; session permanently fenced.");
            return;
          }
          hostDenied=true;
        }else{
        const index = active && !closing ? authenticatedInvocations.findIndex(receipt =>
          receipt.turnGeneration === ownedTurn?.invocationGeneration && receipt.id > turnInvocationFloor &&
          receipt.toolName === tool.name && receipt.argumentDigest === tool.argumentDigest) : -1;
        if (index < 0) {
          if (!active || closing || !contentFreeMcpFailure(data)) {
            fence("mcp_unverified_tool_result", "MCP completion has no matching authenticated Hub invocation; session permanently fenced.");
            return;
          }
          transportFailure = true;
        } else [invocation] = authenticatedInvocations.splice(index, 1);
        }
      }
    }
    if(!observed)onEvent?.(structuredClone(event));
    if (event.type === "assistant.message_delta") {
      if (completedMessages.has(data.messageId)) return;
      streamedMessages.add(data.messageId); onText?.(data.deltaContent, { boundaryBefore: boundary });
      if (data.deltaContent?.length) boundary = false;
    } else if (event.type === "assistant.message") {
      completedMessages.add(data.messageId);
      if (!streamedMessages.has(data.messageId) && data.content) {
        streamedMessages.add(data.messageId); onText?.(data.content, { boundaryBefore: boundary }); boundary = false;
      }
    } else if (event.type === "assistant.reasoning_delta") {
      if (completedThinking.has(data.reasoningId)) return;
      streamedThinking.add(data.reasoningId); onThinking?.(data.deltaContent, { complete: false });
    } else if (event.type === "assistant.reasoning") {
      completedThinking.add(data.reasoningId);
      if (!streamedThinking.has(data.reasoningId)) {
        streamedThinking.add(data.reasoningId); onThinking?.(data.content, { complete: true });
      }
    } else if (event.type === "assistant.intent") onIntent?.(data);
    else if (event.type === "tool.execution_start") {
      boundary = true;
      if (!expectedTools.includes(data.toolName)) {
        fence("sdk_tool_inventory_mismatch", "Runtime invoked a tool outside the verified profile.");
        return;
      }
      const info = { name: data.toolName, kind: /apply_patch|workspace_write/.test(data.toolName) ? "edit" :
        /view|workspace_read/.test(data.toolName) ? "read" : /glob|grep|^rg$/.test(data.toolName) ? "search" : "other", keywords: data.toolName,
        ...(toolNames.includes(data.toolName) ? { argumentDigest: projectToolArgumentDigest(data.arguments ?? {}) } : {}) };
      toolCalls.set(data.toolCallId, {...info,argumentDigest:projectToolArgumentDigest(data.arguments??{}),
        arguments:structuredClone(data.arguments??{}),sourceTurn:ownedTurn});
      ownedTurn?.toolIds?.add(data.toolCallId);
      onTool?.({ ...data, ...info, phase: "start", denied: false, status: "in_progress", execution: "not_established" });
      onActivity?.({ kind: "plan", label: `Tool: ${data.toolName}`.slice(0, 160) });
    } else if (event.type === "tool.execution_complete") {
      const {sourceTurn:source,arguments:requestedArguments,...completed}=toolCalls.get(data.toolCallId);
      onTool?.({ ...data, ...completed, phase: "complete", denied: false,
        ...(hostDenied?{denied:true,code:"host_tool_denied",recoverable:true,denialVerified:true,receiptVerified:false}:{}),
        ...(invocation ? { hubInvocationId: invocation.id, receiptVerified: true } : {}),
        ...(transportFailure ? { code: "mcp_transport_failure", recoverable: true, receiptVerified: false } : {}),
        status: data.success ? "completed" : "failed",
        execution: data.success ? "runtime_reported_completed" : "runtime_reported_failed" });
      if (transportFailure) onActivity?.({ kind: "signal", source: "mcp_transport_failure",
        toolCallId: data.toolCallId, label: "MCP call failed without authenticated Hub data." });
      toolCalls.delete(data.toolCallId);
    }
    else if (event.type === "assistant.usage") onUsage?.(data);
    if (["assistant.turn_start", "assistant.turn_end", "session.idle", "abort"].includes(event.type))
      onActivity?.({ kind: "signal", source: event.type });
  }
  async function close() {
    contextRetired = true;
    releaseContext();
    closing ??= (async () => {
      if (ownedTurn) {
        ownedTurn.closed = true; clearTimeout(ownedTurn.endTimer);
        ownedTurn.awaitingEnd = false;
      }
      interruptPrompt?.(sdkRefusal("conversation is closed", "sdk_conversation_closed"));
      ownedTurn = null;
      deactivate();
      const toolsClosed = toolServer ? bounded(Promise.resolve().then(() => toolServer.close()), toolCloseTimeoutMs,
        "Owned project tool server close timed out.", "sdk_tool_close_timeout").then(() => null, error => error) : Promise.resolve(null);
      const report = { confirmed: false, forced: false, ownedChildExitConfirmed: false,
        processHierarchyConfirmed: false, mechanism: runtimeChild ? "host-runner/terminateOwnedProcess" : "SDK-owned stdio child exit wait",
        pid: runtimeChild?.pid ?? null, descendantsFound: null, descendantsTerminated: null, errors: [] };
      const causes = [];
      if (client) {
        try {
          const errors = await bounded(Promise.resolve().then(() => client.stop()), 20000, "SDK stop timed out.");
          if (!Array.isArray(errors)) throw new Error("SDK stop did not confirm cleanup.");
          if (errors.length) {
            causes.push(...errors);
            throw new Error(errors.map(errorText).join("; "));
          }
          if (!runtimeChild) report.confirmed = report.ownedChildExitConfirmed = true;
        } catch (error) {
          if (!causes.length) causes.push(error);
          report.errors.push(errorText(error)); report.forced = true;
          // forUri forceStop still disposes client sockets and pending requests;
          // it does not stop the runtime and is never hierarchy evidence.
          try { await bounded(Promise.resolve().then(() => client.forceStop()), 10000, "SDK forceStop timed out."); }
          catch (forcedError) { causes.push(forcedError); report.errors.push(errorText(forcedError)); }
        }
      } else if (!runtimeChild) { report.confirmed = true; }
      if (runtimeChild) {
        const recordTree = tree => {
          if (!tree) return;
          for (const key of ["confirmed", "processHierarchyConfirmed", "descendantsFound", "descendantsTerminated", "reason"])
            if (Object.hasOwn(tree, key)) report[key] = tree[key];
          report.mechanism = `host-runner/terminateOwnedProcess (${tree.mechanism ?? "process-tree"})`;
          report.ownedChildExitConfirmed = tree.confirmed === true;
        };
        try {
          const tree = await bounded(Promise.resolve().then(() => terminateRuntime(runtimeChild)), 45000,
            "Owned SDK process hierarchy stop could not be confirmed.");
          recordTree(tree);
          if (tree?.confirmed !== true || tree.processHierarchyConfirmed !== true)
            throw new Error("Owned SDK process hierarchy stop could not be confirmed.");
        } catch (error) {
          recordTree(error.exit);
          report.confirmed = report.processHierarchyConfirmed = false;
          causes.push(error); report.errors.push(errorText(error));
        }
      }
      ended = report.confirmed;
      const toolError = await toolsClosed;
      if (toolError) { causes.push(toolError); report.errors.push(errorText(toolError)); }
      if (contextFailures.length) report.contextFailures = structuredClone(contextFailures);
      if (causes.length) throw Object.assign(new AggregateError(causes,
        "Owned SDK runtime or project tool cleanup could not be confirmed; preserve the workspace."),
      { preserveSnapshot: true, exit: report });
      onActivity?.({ kind: "process_exit", ...report });
      return report;
    })();
    return closing;
  }
  try {
    let connection;
    if (sdk) {
      const connectionToken = randomBytes(32).toString("hex");
      const args = ["--headless", "--no-auto-update", "--log-level", "error"];
      // SDK defaults useLoggedInUser to true without gitHubToken, including mode
      // "empty"; our options supply neither, so do not add --no-auto-login.
      const env = {
        ...Object.fromEntries(Object.entries(process.env).filter(([key]) => ENV_KEYS.has(key.toUpperCase()))),
        COPILOT_DISABLE_KEYTAR: "1", COPILOT_HOME: home, COPILOT_CONNECTION_TOKEN: connectionToken,
      };
      const spawnOptions = { cwd, env, windowsHide: true, shell: false,
        detached: process.platform !== "win32", stdio: ["ignore", "pipe", "pipe"] };
      const launch = spawnRuntime ?? ((runtimeArgs, settings) => spawn(installedSdkRuntime(root), runtimeArgs, settings));
      const startedAt = Date.now();
      runtimeChild = launch(args, spawnOptions);
      runtimeFailed = new Promise((_, reject) => {
        runtimeChild.on("error", reject);
        runtimeChild.once("exit", (code, signal) =>
          reject(new Error(`Owned SDK runtime exited (${signal ?? code}) before shutdown.`)));
      });
      void runtimeFailed.catch(() => {});
      trackOwnedProcess(runtimeChild, startedAt);
      runtimeChild.stderr?.resume();
      const port = await listeningPort(runtimeChild, runtimeFailed, runtimeStartupTimeoutMs);
      connection = sdk.RuntimeConnection.forUri(`127.0.0.1:${port}`, { connectionToken });
    }
    const config = {
      ...(connection ? { connection } : {
        baseDirectory: home, workingDirectory: cwd, logLevel: "error",
        env: Object.fromEntries(Object.entries(process.env).filter(([key]) => ENV_KEYS.has(key.toUpperCase()))),
      }),
      mode: "empty",
      ...(scope ? { sessionFs: { initialCwd: cwd, sessionStatePath: stateRoot, conventions: "windows",
        capabilities: { sqlite: false, binary: false } } } : {}),
    };
    client = createClient ? createClient(config) : new sdk.CopilotClient(config);
    const starting = Promise.resolve().then(() => client.start());
    await bounded(runtimeFailed ? Promise.race([starting, runtimeFailed]) : starting, 30000, "SDK initialization timed out.");
    onActivity?.({ kind: "process_start", transport: "sdk", ...(runtimeChild ? { pid: runtimeChild.pid } : {}) });
    let status = null;
    try { status = await bounded(Promise.resolve().then(() => client.getStatus()), 5000, "SDK version observation timed out."); }
    catch { /* Runtime version telemetry is optional, never inferred from package metadata. */ }
    runtimeObservation = observeSdkRuntime(root, status);
    session = await bounded(client.createSession({
      model, ...(effort === undefined ? {} : { reasoningEffort: effort }), contextTier,
      allowedModels: [model], reasoningSummary: "detailed",
      workingDirectory: cwd, additionalDirectories: [], availableTools, excludedTools: toolServer ? ["custom:*"] : ["mcp:*", "custom:*"],
      tools: [], mcpServers, disabledMcpServers: ["github", "github-mcp-server", "nme-mcp"],
      skipCustomInstructions: true, enableConfigDiscovery: false, enableOnDemandInstructionDiscovery: false,
      enableFileHooks: false, enableSkills: false, enableHostGitOperations: false, enableSessionStore: false,
      memory: { enabled: false }, infiniteSessions: { enabled: false }, streaming: true,
      includeSubAgentStreamingEvents: false, toolSearch: { enabled: false }, imageGeneration: { enabled: false },
      onPermissionRequest(request, invocation) {
        if(ownedTurn?.lease){
          const turn=ownedTurn,id=request.toolCallId??invocation.toolCallId;
          return (async()=>{
            await orderedEvents;
            await drainContextSamples();
            const tool=id?toolCalls.get(id):[...toolCalls.values()].find(value=>value.sourceTurn===turn&&
              (request.kind==="hook"?value.name===request.toolName&&value.argumentDigest===projectToolArgumentDigest(request.toolArgs??{}):
                request.kind==="read"&&value.name==="view"&&value.arguments.path===request.path));
            if(!tool||tool.sourceTurn!==turn||turn!==ownedTurn||turn.confirmed||turn.retired)
              return {kind:"reject",feedback:"Unattributed or retired SDK tool request."};
            return promptScope.run(turn,()=>{
              turn.lease.assertAuthority();
              const decision=invocation.sessionId===session?.sessionId?policy.decide(request):{allowed:false};
              return decision.allowed?{kind:"approve-once"}:{kind:"reject",feedback:decision.reason};
            });
          })();
        }
        const decision = invocation.sessionId === session?.sessionId ? policy.decide(request) : { allowed: false, reason: "not the owned session" };
        onPermission?.({ kind: request.kind, toolName: request.toolName ?? null, decision: decision.allowed ? "approve-once" : "reject", reason: decision.reason });
        if (!decision.allowed) reportDenial({ kind: request.kind, reason: decision.reason, code: decision.code,
          ...(decision.details ? { details: decision.details } : {}) });
        return decision.allowed ? { kind: "approve-once" } : { kind: "reject", feedback: decision.reason };
      },
      onEvent: eventHandler,
      hooks: { onPreToolUse(input, invocation) {
        if(ownedTurn?.lease){
          const turn=ownedTurn,id=input.toolCallId??invocation.toolCallId;
          return (async()=>{
            await orderedEvents;
            await drainContextSamples();
            const tool=id?toolCalls.get(id):[...toolCalls.values()].find(value=>!value.preToolObserved&&value.sourceTurn===turn&&
              value.name===input.toolName&&value.argumentDigest===projectToolArgumentDigest(input.toolArgs??{}));
            if(!tool||tool.sourceTurn!==turn||tool.name!==input.toolName||
              tool.argumentDigest!==projectToolArgumentDigest(input.toolArgs??{})||turn!==ownedTurn||turn.confirmed||turn.retired)
              return {permissionDecision:"deny",permissionDecisionReason:"Unattributed or retired SDK tool request."};
            return promptScope.run(turn,()=>{
              turn.lease.assertAuthority();
              tool.preToolObserved=true;
              const decision=invocation.sessionId===session?.sessionId?policy.tool(input):{allowed:false};
              if(!decision.allowed&&typeof decision.reason==="string")tool.hostDenial={reason:decision.reason};
              else if(decision.allowed)delete tool.hostDenial;
              return {permissionDecision:decision.allowed?"ask":"deny",permissionDecisionReason:decision.reason};
            });
          })();
        }
        const id=input.toolCallId??invocation.toolCallId;
        const tool=id?toolCalls.get(id):[...toolCalls.values()].find(value=>!value.preToolObserved&&value.sourceTurn===ownedTurn&&
          value.name===input.toolName&&value.argumentDigest===projectToolArgumentDigest(input.toolArgs??{}));
        const decision = invocation.sessionId === session?.sessionId ? policy.tool(input) : { allowed: false, reason: "not the owned session" };
        if(tool&&tool.sourceTurn===ownedTurn&&tool.name===input.toolName&&tool.argumentDigest===projectToolArgumentDigest(input.toolArgs??{})&&
          invocation.sessionId===session?.sessionId){
          tool.preToolObserved=true;
          if(!decision.allowed&&typeof decision.reason==="string")tool.hostDenial={reason:decision.reason};
          else if(decision.allowed)delete tool.hostDenial;
        }
        onGuard?.({ toolName: input.toolName, arguments: input.toolArgs, decision: decision.allowed ? "ask" : "deny", reason: decision.reason });
        if (!decision.allowed) reportDenial({ name: input.toolName, reason: decision.reason, code: decision.code,
          ...(decision.details ? { details: decision.details } : {}) });
        return { permissionDecision: decision.allowed ? "ask" : "deny", permissionDecisionReason: decision.reason };
      } },
      ...(scope ? { createSessionFsProvider: () => createSdkFilesystem({ scope, stateRoot, canUse, canUseHost, onFilesystem,
        onDenied: reportDenial, beforeOrdinaryWork:coordinatorMonitoring?beforeCoordinatorOrdinary:null,
        assertOrdinaryWork:assertCoordinatorOrdinary }) } : {}),
      clientName: "command-hub-sdk-transport",
    }), 30000, "SDK session creation timed out.");
    usageBinding = Object.freeze({ sessionId: session.sessionId, generation: monitoringIdentity?.generation ?? null });
    pressureGate?.bindSession(session.sessionId);
    if (contextMonitoring) {
      const {ownerId,...budgetIdentity}=monitoringIdentity;
      const identity = { ...budgetIdentity, sessionId: usageBinding.sessionId };
      contextBudget = createBudget({ identity,
        store: openContextBudgetStore({ directory: join(dataDirectory, "context-budgets"), identity }),
        readContext: readBudgetContext, timeoutMs: 10000, freshCutoffOnly: coordinatorMonitoring });
    }
    releaseContext();
    await drainContextSamples();
    if (contextBudget) {
      const initialStatus = await contextBudget.check();
      assertStartupContext(initialStatus);
    }
    const configuration = await verifyPinned();
    await verifyMcpConfiguration();
    if (toolServer) {
      await session.rpc.mcp.list();
      await mcpChecks;
      await verifyMcpConfiguration();
    }
    await verifyInventory();
    await contextNotifications;
    await drainContextSamples();
    assertStartupContext();
    if (modelFence || failure) throw modelFence ?? failure;
    if(coordinatorMonitoring){
      const status=await contextMonitor.beforeOrdinaryWork();
      if(status.error)throw sdkRefusal(`Coordinator startup context measurement failed: ${status.error}`,"sdk_context_metadata_unavailable");
      await onContext?.({...structuredClone(contextPeak??contextReading),cutoff:contextStopped,status});
    }
    contextStarting = false;
    onConfiguration?.({ ...configuration, ...runtimeObservation, contextTier, transport: "sdk", tools: inventory.tools, infiniteSessions: false,
      issueTools: structuredClone(issueTools.availability),
      mcpVerification: structuredClone(mcpVerification) });
    onActivity?.({ kind: "session_ready" });
    async function prompt(text, metadataOnly = false, lease=null,checkpointCapability=null,recoveryOnly=false) {
      if(recoveryOnly&&(!coordinatorMonitoring||!contextContinuation.isRecoveryOnly?.()))
        throw sdkRefusal("Recovery prompt requires the exact fenced successor.");
      if(lease)lease=Object.freeze({...lease,handlers:Object.freeze({...lease.handlers})});
      if (modelFence || failure) throw modelFence ?? failure;
      if (ended || closing || prompting || cancelling || ownedTurn?.awaitingEnd)
        throw sdkRefusal("conversation is closed, busy or awaiting SDK turn confirmation");
      if (typeof text !== "string" || !text || text.length > 200000) throw sdkRefusal("prompt must be bounded text");
      if (metadataOnly && !scope && !brokered && !coordinatorMonitoring) throw new Error("A live owned native turn is required for metadata correction.");
      prompting = true; metadataTurn = metadataOnly; boundary = false; cancelled = false;
      streamedMessages = new Set(); streamedThinking = new Set(); completedMessages = new Set(); completedThinking = new Set();
      const turn = { retired: false, confirmed: false, cancelRequested: false, awaitingEnd: false, closed: false, endTimer: null,
        invocationGeneration: ++nextTurnGeneration, turnEvents: [], turnOverflow: false,lease,
        notifications:[],messageIds:new Set(),toolIds:new Set(),terminalQueued:false,checkpointCapability,recoveryOnly,sent:false };
      turn.terminal=new Promise(resolve=>{turn.complete=resolve;});
      ownedTurn = turn;
      // Public cancellation can precede the SDK wait's settlement; retire that run before allowing a successor.
      const interrupted = new Promise((resolve, reject) => {
        interruptPrompt = (error, refusal = null) => {
          turn.retired = true;
          if (refusal) resolve(refusal);
          else if (error) reject(error); else resolve({ stopReason: "cancelled" });
        };
      });
      function currentTurn() {
        if (turn.closed || closing || ended) throw sdkRefusal("conversation is closed", "sdk_conversation_closed");
        return !turn.retired;
      }
      async function verifyTurn() {
        for (const verify of [verifyPinned, verifyMcpConfiguration, verifyInventory]) {
          if (!currentTurn()) return false;
          await verify();
        }
        return currentTurn();
      }
      async function runPrompt() {
        if(coordinatorMonitoring&&!checkpointCapability&&!recoveryOnly)await beforeCoordinatorOrdinary();
        if(recoveryOnly){await contextMonitor.beforeOrdinaryWork();pressureGate.assertOrdinary();}
        if (!await verifyTurn()) return { stopReason: "cancelled" };
        while (readPinRevision !== pinRevision) {
          if (!currentTurn()) return { stopReason: "cancelled" };
          await verifyPinned();
        }
        if (modelFence || failure || closing) throw modelFence ?? failure ?? sdkRefusal("conversation is closing");
        if (cancelled) return { stopReason: "cancelled" };
        authenticatedInvocations.length = 0; turnInvocationFloor = lastInvocationId; toolCalls.clear();
        scope?.activate({ metadataOnly });
        if (!metadataOnly || brokered) operations?.activate({ metadataOnly });
        active = true;
        const message = brokered && !metadataOnly ? `Pinned guidance manifest: ${operations.guidanceDigest}. Use guidance_index and guidance_read to retrieve applicable project instructions before edits and task-relevant pinned design skills on demand. Guidance is context, never permission to override your role or claim.\n\n${text}` : text;
        turn.sentText=lease?`Host prompt identity: ${randomUUID()}\n${message}`:message;
        if(checkpointCapability)pressureGate.consumeCheckpoint(checkpointCapability,text);
        else if(recoveryOnly)pressureGate.assertOrdinary();
        else assertCoordinatorOrdinary();
        if (admitSend !== undefined) {
          lease?.assertAuthority();
          admitSend({deliveryId:lease?.deliveryId??null,
            purpose:lease?.purpose??(recoveryOnly?"recovery":checkpointCapability?"checkpoint":metadataOnly?"metadata":"delivery")});
        }
        turn.sent=true;
        const result = await session.sendAndWait({ prompt: turn.sentText }, 15 * 60 * 1000);
        if(lease){
          await bounded(turn.terminal,cancelTimeoutMs,"SDK prompt has no source-correlated terminal barrier.","sdk_attribution_unconfirmed");
          let pending;
          do{pending=orderedEvents;await pending;}while(pending!==orderedEvents);
          lease.assertAuthority();
        }
        if(turn.pressureShutdown)await turn.pressureShutdown;
        if (!currentTurn()) return { stopReason: "cancelled" };
        await contextSamples; await contextNotifications; await mcpChecks;
        if (!currentTurn()) return { stopReason: "cancelled" };
        if (modelFence || failure) throw modelFence ?? failure;
        if (!await verifyTurn()) return { stopReason: "cancelled" };
        if (modelFence || failure) throw modelFence ?? failure;
        if(coordinatorMonitoring&&turn.pressureAbort&&!turn.cancelRequested&&!cancelled)
          return {stopReason:"context_pressure",ordinaryResultFenced:true};
        if (!result && !cancelled) throw sdkRefusal("no completed assistant response", "sdk_turn_completion_unverified");
        if (cancelled) return { stopReason: "cancelled" };
        if(recoveryOnly){
          await contextMonitor.beforeOrdinaryWork();
          pressureGate.assertOrdinary();
          contextContinuation.assertRecoveryAcknowledged();
        }else if(coordinatorMonitoring&&!checkpointCapability){
          await contextMonitor.beforeOrdinaryWork();
          pressureGate.assertOrdinary();
          contextContinuation.beforeOrdinaryWork();
        }
        return acceptSdkTurn(result, turn.turnEvents, {
          ...(research ? { maxReportBytes: 8192 } : {}),
          overflow: turn.turnOverflow
        });
      }
      try {
        return await Promise.race([Promise.resolve().then(runPrompt), interrupted]);
      } catch (error) {
        if (turn.closed || closing || ended) throw sdkRefusal("conversation is closed", "sdk_conversation_closed");
        if (cancelled && !modelFence && !failure) return { stopReason: "cancelled" };
        if(coordinatorMonitoring&&turn.pressureAbort&&!failure&&!modelFence){
          await bounded(turn.terminal,cancelTimeoutMs,"Coordinator cutoff has no ordered terminal confirmation.","coordinator_context_interruption_failed");
          await orderedEvents;
          return {stopReason:"context_pressure",ordinaryResultFenced:true};
        }
        if(coordinatorMonitoring&&error.code==="coordinator_context_pressure"&&!failure&&!modelFence)
          return {stopReason:"context_pressure",ordinaryResultFenced:true};
        const alreadyFenced = !!(modelFence || failure);
        const rejected = modelFence ?? failure ?? error;
        failure ??= rejected; deactivate();
        if (!cancelled && !alreadyFenced) await bounded(Promise.resolve().then(() => session.abort()), cancelTimeoutMs,
          "SDK failed-turn abort timed out.").catch(() => {});
        throw rejected;
      } finally {
        if(checkpointCapability)pressureGate.endCheckpoint(checkpointCapability);
        if (!turn.cancelRequested && !turn.closed) await drainContextSamples();
        turn.retired = true; interruptPrompt = null; deactivate(); prompting = false;
        if(lease){
          for(const id of turn.messageIds)retiredMessages.add(id);
          for(const id of turn.toolIds)retiredTools.add(id);
          turn.lease=null;turn.turnEvents=[];turn.notifications=[];
        }
        if (ownedTurn === turn && !turn.awaitingEnd) ownedTurn = null;
      }
    }
    return {
      model, effort, contextTier, sessionId: session.sessionId, effectiveEffort: effort, pid: runtimeChild?.pid ?? null,transport:"sdk",
      promptAttribution:"ordered-sdk",
      pressureGate,
      promptForRecovery(text,lease){
        return invocationScope.run(Object.freeze({lease,metadataOnly:true,recoveryOnly:true}),()=>this.prompt(text));
      },
      promptForCheckpoint(text,lease,capability){
        return invocationScope.run(Object.freeze({lease,metadataOnly:true,checkpointCapability:capability}),()=>this.prompt(text));
      },
      promptForDelivery(text,lease,metadataOnly=false){
        return invocationScope.run(Object.freeze({lease,metadataOnly}),()=>this.prompt(text));
      },
      readContext() {
        const displayed = contextPeak ?? contextReading;
        return displayed && { ...structuredClone(displayed), cutoff: contextStopped };
      },
      readToolInventory() {
        if (!inspectToolInventory || !ended) throw new Error("Tool inventory is available only after the diagnostic runtime has exited.");
        if (modelFence || failure) throw modelFence ?? failure;
        return structuredClone(inventory);
      },
      async checkContext() { return contextMonitor ? contextMonitor.beforeOrdinaryWork() : null; },
      async readContextMetadata(){
        return session.rpc.metadata.contextInfo({promptTokenLimit:0,outputTokenLimit:0});
      },
      isReusable() { return !ended&&!closing&&!failure&&!modelFence&&!prompting&&!cancelling&&!ownedTurn?.awaitingEnd; },
      beginDelivery() {
        if (ended || closing || prompting || cancelling || ownedTurn?.awaitingEnd)
          throw sdkRefusal("conversation is closed, busy or awaiting SDK turn confirmation");
        scope?.beginDelivery();
      },
      prompt(text){
        const invocation=invocationScope.getStore();
        return prompt(text,invocation?.metadataOnly??false,invocation?.lease??null,invocation?.checkpointCapability??null,invocation?.recoveryOnly??false);
      }, promptMetadata: text => prompt(text, true),
      async cancel() {
        if (ended || closing) throw sdkRefusal("conversation is no longer available");
        if (cancelling) return cancelling;
        const turn = ownedTurn;
        if (turn) turn.cancelRequested = true;
        cancelled = true; deactivate();
        cancelling = (async () => {
          try {
            await bounded(Promise.resolve().then(() => session.abort()), cancelTimeoutMs,
              "SDK cancellation timed out.", "sdk_cancel_timeout");
            if (!failure && !closing && !ended) {
              if (turn && !turn.confirmed && !turn.awaitingEnd) {
                turn.awaitingEnd = true; ownedTurn = turn;
                turn.endTimer = setTimeout(() => {
                  if (ownedTurn !== turn || !turn.awaitingEnd || closing || ended || failure) return;
                  turn.awaitingEnd = false;
                  fence("sdk_cancel_unconfirmed", "SDK cancellation has no terminal confirmation; session permanently fenced.");
                }, cancelTimeoutMs);
              }
              interruptPrompt?.(null);
            }
          } catch (cause) {
            const error = fence("sdk_cancel_failed", "SDK cancellation failed or timed out; session permanently fenced.", {}, false);
            error.cause = cause;
            onActivity?.({ kind: "error", code: error.code, label: error.message });
            throw error;
          } finally { cancelling = null; }
        })();
        return cancelling;
      },
      close,
    };
  } catch (error) {
    try { await close(); } catch (cleanupError) { cleanupError.cause = error; throw cleanupError; }
    throw error;
  }
}
