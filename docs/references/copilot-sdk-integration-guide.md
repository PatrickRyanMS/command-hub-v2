# How Babylon 2D Editor integrates the Copilot SDK (reference for the command hub)

> Written 2026-12-04 from the Babylon 2D Editor source (`apps/editor/main/agent/sdk/`). Babylon's agent pane answers reliably; use this to compare against the command hub's integration.

## 1. Summary

The Electron main process owns the Copilot SDK client, its spawned runtime, sessions, tool handlers, and turn lifecycle. `SdkAgentHost` adapts that SDK session to the editor's agent-host contract; tool calls cross an existing bridge to the editor rather than receiving direct access to the renderer or document. The renderer does not receive SDK handles: it receives editor agent events through the typed preload boundary, where events are validated before crossing into the renderer. The migration plan describes that main/preload/renderer boundary; the SDK client and host files implement the main-process side.

The design emphasizes explicit configuration and narrow authority. Sessions disable ambient skills, instructions, hooks, MCP servers, plugins, and memory; custom editor tools are allowlisted and checked against a runtime-reported inventory before the host reports ready. A single active user turn is tracked at a time, and stale generations and late tool calls are rejected.

## 2. Runtime and client startup

### Resolving the runtime executable

`runtime-path.ts` resolves the child-process executable, not an in-process FFI library. It resolves the matching `@microsoft/copilot-sdk-<platform>-<arch>` package relative to the main bundle, then checks for `prebuilds/<platform>-<arch>/copilot-runtime.exe` on Windows or `copilot-runtime` elsewhere. Supported platform/architecture combinations are Windows, macOS, and Linux on x64 or arm64. An invalid runtime path returns `null`.

`COPILOT_CLI_PATH` is considered only when the caller allows an override, which is intended for development. If an override is set but is not an absolute path to a file, resolution fails instead of silently choosing another executable. The migration plan says packaged builds use the bundled runtime to avoid protocol incompatibility with an older CLI.

### Client and home/config directories

`sdk-client.ts` constructs a `CopilotClient` in `mode: "empty"` and supplies a spawned-stdio `RuntimeConnection`. The connection receives the explicit runtime path, a scrubbed environment (`sanitizedCopilotEnvironment()`), an inert working directory, and a Copilot base directory. `copilotBaseDirectory()` uses `COPILOT_HOME` only when it is absolute; otherwise it selects `~/.copilot`. The client also sets `github.useLoggedInUser: true`.

```ts
const client = new CopilotClient({
  mode: "empty",
  runtime: RuntimeConnection.forSpawnedStdio({
    path,
    workingDirectory: directory,
    env: sanitizedCopilotEnvironment(),
    baseDirectory: copilotBaseDirectory(process.env.COPILOT_HOME, homedir()),
  }),
  github: { useLoggedInUser: true },
});
```

The host creates a temporary directory per runtime/session using `mkdtemp(join(tmpdir(), "babylon-agent-"))`. That directory is the SDK working directory and is removed when the host stops. Session-specific config and SDK spill-output folders are nested within it. This separates the agent's inert working directory from the user's Copilot home, which is used for authentication.

`start()` starts the client and bounds startup work by `STARTUP_MS` (60 seconds). The host checks auth before creating the authoring session. During stop, it revokes the current generation before awaiting cleanup, gives pending tool calls and `client.stop()` bounded deadlines, and calls `forceStop()` if stop reports errors or times out. Runtime stop and force-stop each have a five-second (`STOP_MS`) deadline; temporary-directory removal is also bounded. If cleanup cannot be confirmed, diagnostics record uncertainty rather than letting teardown wait indefinitely. The SDK seam exposes `start()`, `stop()`, and `forceStop()`.

## 3. Authentication

The host calls `client.getAuthStatus()` after starting the runtime. If `isAuthenticated` is false, it emits an auth-required failure and leaves that exact started runtime parked rather than immediately destroying it. `signInPort()` exposes login operations only while that same runtime is parked and has no authoring session. The port checks the host generation and client identity before and after each operation, so a stopped or superseded runtime cannot continue the flow.

`sdk-client.ts` implements the SDK's experimental, session-scoped device-code login API. Since login operations are exposed on a session RPC, it creates a temporary sign-in session with no tools, config discovery, permissions, skills, hooks, MCP servers, plugins, memory, or telemetry. It invokes `session.rpc.accounts.login.begin({ kind: "githubDotCom", method: "device-code" })`, validates the returned flow ID, and reduces the returned step to a small credential-free union. It supports `advance` and `cancel`; an unrecognized step is represented as `other`, not passed through as arbitrary data.

A runtime step indicating `needs-plaintext-consent` does not itself grant consent. The client calls `advance` with `{ flowId, input: "allow" }` only when the host explicitly passes `"allow"`; the sign-in port exposes that operation as `grantPlaintextConsent()`. Ordinary `advance()` does not supply the consent input. This is a deliberate boundary because the runtime's plaintext fallback is not accepted implicitly.

The temporary login session is disconnected before the authoring session is created. If creating it fails, the cached creation promise is cleared so a later attempt can retry. If the user is signed out, `signInSessionAuthenticated()` can report whether the temporary session's GitHub auth status became authenticated; it returns `null` if there is no such session. The runtime stop remains a cleanup backstop.

The migration plan notes that the SDK login interface is experimental; it should not be assumed that the signed-out flow works in all runtime versions without testing. In the implementation, auth is checked explicitly and login is exposed through a parked runtime, rather than inferred from errors encountered while prompting.

## 4. Session creation

The host passes the following configuration to the SDK client's `createSession()`:

- The temporary `directory`, used as the session working directory.
- The user-selected `model` and `reasoningEffort`, if present.
- The `onPermissionRequest` callback, which applies the host's permission policy.
- `imageGeneration: true`.
- The authoring tool definitions, each named with the `editor_` prefix, with descriptions, input schemas, and a handler that calls back into `SdkAgentHost.callTool()`.

`sdk-client.ts` translates that host configuration into explicit SDK options. It appends `AUTHORING_SERVER_INSTRUCTIONS` to the SDK system message rather than replacing the SDK's message. The instructions establish editor-specific workflow guidance; the choice of append preserves the SDK-provided base message. Session configuration is isolated in `session-config`, and config discovery is disabled so ambient project configuration cannot inject unexpected instructions or tools.

All authoring sessions explicitly disable skills, custom instructions, hooks, MCP servers, plugins, memory, infinite sessions, embedding retrieval, and GitHub telemetry. They enable event streaming and set `includeSubAgentStreamingEvents: false`. Tool definitions are created with `defineTool()` and `skipPermission: true`; they are still subject to the host's own call-time authorization and turn checks. `availableTools` is an explicit allowlist: each editor tool is `custom:<name>`, and the built-in image tool is included as `builtin:image_generation` only when image generation is enabled. Image generation uses `saveToDisk: false`.

The `largeOutput` configuration is enabled with a 20,480-byte threshold and an output directory under the temporary session directory. The host rejects textual tool results above 16 KiB, so ordinary editor results should not trigger a spill file that the agent cannot read. The SDK spill directory is session-local and removed with the temporary directory.

A condensed excerpt of the actual configuration shape:

```ts
const session = await client.createSession({
  workingDirectory: config.directory,
  systemMessage: { mode: "append", content: AUTHORING_SERVER_INSTRUCTIONS },
  configDirectory: join(config.directory, "session-config"),
  enableConfigDiscovery: false,
  tools: {
    largeOutput: { enabled: true, maxSizeBytes: 20480, outputDirectory: largeOutputDirectory },
    definitions: config.tools.map(tool => defineTool(tool.name, {
      description: tool.description, parameters: tool.parameters,
      skipPermission: true, handler: (args, invocation) => tool.handler(args, invocation),
    })),
    availableTools: [
      ...config.tools.map(tool => `custom:${tool.name}`),
      ...(config.imageGeneration ? ["builtin:image_generation"] : []),
    ],
    ...(config.imageGeneration ? { imageGeneration: { enabled: true, saveToDisk: false } } : {}),
  },
  permissions: { onRequest: request => config.onPermissionRequest(request) },
  events: { streaming: true, includeSubAgentStreamingEvents: false },
  // Skills, instructions, hooks, MCP, plugins, memory, infinite sessions,
  // embedding retrieval, and telemetry are explicitly disabled.
});
```

The `SdkSessionConfig` interface is the narrow host-to-client seam; it does not accept arbitrary SDK options. This keeps SDK-specific configuration in `sdk-client.ts` while the host supplies only the directory, optional model choice, tools, image-generation flag, and permission policy.

## 5. Tool inventory verification

After session creation, `SdkSessionLike.getTools()` first calls `session.rpc.tools.initializeAndValidate()`, then calls `session.rpc.tools.getCurrentMetadata()` and returns the tool names reported by the runtime. This is a runtime readback, not a reflection of the local configuration.

The host compares that inventory to the sorted expected `editor_` tool names. It rejects missing, extra, or duplicate editor tools; it also rejects multiple copies of the image-generation tool. The image tool itself is optional, because the host can report reference-generation availability separately. An unexpected inventory produces a policy-violation startup failure rather than allowing a session with uncertain tool authority to accept prompts.

This check is useful when comparing integrations because a configured tool list is not proof that the runtime initialized the same list. The host verifies the runtime's view before transitioning to ready.

## 6. Sending prompts and turn lifecycle

`prompt()` validates that text is nonempty and no longer than 16 KiB, rejects concurrent turns, recycles the session after cancellation when needed, connects if necessary, and reads back the current model before sending. It creates a turn record containing a UUID, abort controller, tool-call tracking, and a 15-minute (`PROMPT_MS`) timeout.

The host may prepend a host-generated editor note when the active document changes, or when reference-image routing requires it. These notes do not change the user-text size limit. Images are sent as SDK blob attachments; the host adds image coordinate-space context to the prompt.

Sending is deliberately not treated as waiting for the answer. The host calls `session.send(...)`, attaches an error handler to the returned promise, and returns `{ turnId }` to the caller. It emits answer text and completion through events. An integration that `await`s `send()` expecting that promise to contain the completed answer would be using the wrong lifecycle assumption for this host.

The host handles these SDK events:

- `assistant.message_delta`: emits incremental text as `message-delta`.
- `assistant.message`: emits the complete message only if that message ID did not already produce streamed deltas. This covers responses where no deltas were streamed without duplicating streamed content.
- `session.idle`: the authoritative turn-end signal. The host waits for pending tool calls to drain (bounded by `DRAIN_MS`, 20 seconds), emits a fallback reply if needed, then emits `turn-complete`.
- `assistant.usage`: records the answering model when there is no explicit user model selection. It also maps `finishReason: "length"` to `max_tokens`, and `finishReason: "content_filter"` or `contentFilterTriggered: true` to `refusal`.
- `session.completion_receipt`: `stopReason: "agent_stop_block_limit"` is mapped to `max_turn_requests`.
- `tool.execution_start`: tracks tool activity and performs extra checks for image generation.
- `session.binary_asset`: accepts validated image assets for the image-generation flow, subject to type, MIME, identifier, and size checks.

The host caps emitted answer text at `MAX_REPLY` (256 KiB). If the turn reaches idle with no text, no editor-tool calls, and no resolved reference-image flow, it emits: "The agent stopped without a reply. Try again or rephrase." It then emits a completion event. A turn ending due to cancellation is marked `cancelled`; an aborted turn without a clean reference-image end is marked `unknown`.

The prompt timer fails the turn after 15 minutes. A timeout stops the runtime. `cancel()` aborts the turn, but the host does not announce completion merely because it issued the abort: it waits for `session.idle`. If cancellation cannot be confirmed within the startup deadline, it reports failure and stops the runtime. After cancellation, the session is recycled before the next prompt because the SDK events do not provide enough turn correlation to safely attribute every late event to a later prompt.

The host increments a generation when starting or stopping a runtime. Event handlers, login operations, and tool handlers capture the generation and ignore or reject work after it changes. This prevents events or retained handlers from a stopped session from changing current state. Events carrying an `agentId` are also ignored: sub-agent events are not included in the user-facing turn stream. The session config separately disables sub-agent streaming events, and the event filter is a further guard.

## 7. Tools

The tool catalog comes from `AUTHORING_TOOL_DEFINITIONS` in `core/authoring/tool-definitions.ts`. The SDK handler passes a tool invocation to `callTool()`, which checks the current generation, active turn, ending/aborted state, tool definition, and tool bridge before forwarding the call. A call outside an active authorized turn receives a failure result. Tool execution is tracked as pending work so turn completion can drain it.

Mutations are allowed only within the active turn and through the editor bridge. The host uses `isAgentMutationTool()` to apply mutation-specific rules, including withholding mutations while the user is expected to choose whether to use a generated reference image. Cancellation signals are passed to the bridge. If a mutation is interrupted, the result tells the agent that the outcome is unconfirmed and advises re-reading the document before retrying; it does not claim that the mutation definitely did or did not happen.

`AGENT_TOOL_RESULT_MAX_BYTES` is 16 KiB. `toolResult()` JSON-serializes the text result and checks its UTF-8 byte length. Oversized results are rejected with a `budget-exceeded` failure and guidance to request a smaller page, narrower region, or guide section. They are not spilled to a temporary file: the agent cannot reliably open such a file, and the intended interface is a bounded tool reply. The SDK spill threshold is configured higher, at 20,480 bytes, as a second boundary.

Images are separated from JSON text. `splitToolImages()` extracts validated images, and the host returns them in `binaryResultsForLlm` with `type: "image"` and MIME type. This lets images reach the model as binary tool results rather than being embedded in large textual JSON. Invalid image output is rejected. Incoming binary image assets and generated image results are also bounded and validated by the host before being exposed to the editor's image flow.

## 8. Permissions

Editor custom tools use `skipPermission: true`, but that is not a blanket grant to arbitrary runtime actions. The session's `permissions.onRequest` delegates to the host's `onPermissionRequest()`. The policy rejects by default.

The narrow approval exception is the built-in `image_generation` tool during a live, eligible image-generation call. The host may approve that exact custom-tool request once, and may approve a URL request only when its URL and any redirect satisfy the HTTPS provider-host policy. It rejects managed-approval requests, sandbox bypass requests, sandbox path grants, requests outside the current turn, and requests that do not match the tracked image call. Other custom tools and permission kinds remain rejected.

The handler logs a safe discriminator for recognized request kinds (for example `shell`, `read`, `write`, `mcp`, `memory`, or `hook`) and classifies unknown kinds as `unknown`. It does not echo paths, commands, URLs, arguments, or tool-call IDs into the permission diagnostic. This makes unexpected permission needs diagnosable without widening the policy.

## 9. Models

`listModels()` calls the client's model list API and validates model IDs and reasoning-effort identifiers before mapping them to the editor's model-list shape. Each result includes an ID, a display name (falling back to the ID), supported reasoning efforts, and the default effort. The host distinguishes an explicit user choice from the account default.

`setModel()` is accepted only when the host is not busy and the requested model is in the list. It validates the requested reasoning effort against that model's supported efforts. If a session exists, it calls `session.setModel(id, options)` and then records the choice. At startup and before each prompt, `readModel()` calls `getCurrentModel()` and validates the readback. If an explicit selection differs from the runtime's reported model or effort, the host fails rather than silently substituting.

For an account-default session, `getCurrentModel()` can omit `modelId` until a prompt is sent. The host accepts that only when the user has not selected a model. After a response, `assistant.usage` carries the answering model and reasoning effort; `noteAnsweringModel()` updates the editor's model event from that usage record, again only when there is no explicit selection.

**Pending, not yet merged:** a feature branch (`issue/1047-identify-default-model`) adds a default-model probe (`probeDefaultModel()` / `noteAnsweringModel()`) that is not yet on main. The probe creates a separate, tool-less session, sends a tiny request, and reads the model and effort from `assistant.usage`; it does not put the probe conversation in the authoring session. The probe's failure is diagnostic-only and leaves the picker unnamed. Do not treat this behavior as already merged.

## 10. Diagnostics and logging

The host's diagnostics are optional, best-effort, and must not affect lifecycle or cleanup. They include startup failure step and error code, runtime-path length rather than the path itself, inventory size and image-tool availability, permission-request categories, selected image-generation outcomes, timeout/drain/cleanup uncertainty, and model-probe failure code. Image diagnostics record safe metadata such as result shape, counts, and approved MIME categories, not image bytes or provider text.

`agent-log.ts` provides file logging under `Babylon2DEditor-preferences/agent-log.txt` within an absolute local-app-data directory. It timestamps lines and rotates the current log when it exceeds 256 KiB. Invalid paths and I/O errors are ignored so diagnostics cannot alter agent behavior.

`describeAgentFailure()` redacts the home directory, common GitHub token formats, bearer/token strings, credentials embedded in URL user-info, and values associated with credential-like keys such as `access_token`, `password`, `secret`, and `authorization`. It flattens line breaks and limits output to 2,000 characters. The host additionally sanitizes failure text by removing URL and filesystem-path-shaped content and long token-like strings, then limits the diagnostic message. Runtime paths are represented by their length in failure diagnostics, not logged directly.

## 11. Why an agent might not answer: command hub checklist

Start with lifecycle and observable events; then check configuration, tools, and policy. These are checks suggested by this implementation, not claims about the command hub. **Inference** marks a possible diagnostic implication rather than a verified cause in another integration.

1. **Are you waiting for the turn-end event rather than treating `send()` as the answer?** Here, `send()` is issued and its rejection is handled, while the host returns a turn ID and consumes message events. The answer is delivered via deltas or the final message; `session.idle` ends the turn. **Inference:** a client that awaits `send()` as though it returns the completed answer may miss the event-driven response or wait incorrectly.

2. **Do you handle `assistant.message` as well as `assistant.message_delta`?** Babylon emits the final message when there were no deltas for that message ID. **Inference:** a consumer that listens only for deltas could display nothing for a non-streamed response.

3. **Is streaming explicitly enabled, and are you filtering sub-agent events intentionally?** This session enables `events.streaming` and disables `includeSubAgentStreamingEvents`; the host ignores any event with `agentId`. **Inference:** absent streaming may explain missing deltas, but should not by itself prove there was no final `assistant.message`. Conversely, filtering all events that carry an `agentId` can hide sub-agent output if the application expects it; accepting all such events can mix sub-agent text into the user-facing answer. Decide which behavior is intended and verify the event shape.

4. **Did the runtime actually install the tools you configured?** Babylon calls `initializeAndValidate()` and reads `getCurrentMetadata()` before accepting a prompt. It fails startup on an unexpected custom-tool inventory. Check the runtime-reported names and prefixes, not only your local definitions. **Inference:** a configured/runtime inventory mismatch can cause tool-dependent requests to fail or take a different path.

5. **Is the system instruction appended or replacing the base message?** Babylon deliberately uses `systemMessage: { mode: "append", ... }` for its authoring guidance. **Inference:** replacing the system message in another integration could remove SDK/runtime guidance; appending conflicting instructions can also produce unwanted behavior. Inspect the final effective instructions rather than assuming either mode is always correct.

6. **Could config discovery be loading instructions or tools you did not intend?** Babylon sets `enableConfigDiscovery: false` and explicitly disables ambient skills, instructions, hooks, MCP, and plugins. **Inference:** discovered configuration may conflict with an app's own policy or tool routing. Confirm whether discovery is intended, and inspect what it contributes.

7. **Does a permission handler reject a tool the task needs?** Babylon rejects by default and narrowly approves image generation. That is deliberate for its editor tools and permissions, not necessarily suitable for every integration. **Inference:** if your required tool triggers a permission request and your policy rejects it, the tool cannot complete; look for permission events and rejection outcomes before assuming the model produced no answer.

8. **Are tool outputs within the SDK/result budget?** Babylon rejects text results above 16 KiB rather than handing the model a spill-file reference it cannot open. **Inference:** a large result may become an explicit tool failure, after which the model might fail to recover. Check tool-result sizes and the actual failure returned to the model.

9. **Are you looking at stale events from a prior session or turn?** Babylon uses generations, revokes authority on stop, and recycles the session after cancellation because late SDK events are not safely correlated to a new turn. **Inference:** without equivalent invalidation, old output could be mistaken for current output, or a defensive filter could discard current output if its correlation state is wrong.

10. **Is authentication parked rather than ready?** Babylon checks `getAuthStatus()` before session creation. Signed-out startup parks the runtime for the device-code login flow; it does not proceed to an authoring prompt. Inspect host state and auth status, and confirm the login session reached completion. Do not infer authentication from an attempted prompt.

11. **Does the selected model match the runtime's actual model?** Babylon reads the current model before prompting and fails on a mismatch for an explicit choice. With account default, it may learn the answering model from `assistant.usage`. **Inference:** model eligibility differences or mismatched reasoning effort can make a requested model unavailable or prevent a request from succeeding; compare selection, readback, and usage data.

12. **Did the response end in a limit or content filter?** Babylon maps `finishReason: "length"` to `max_tokens`, content-filter indications to `refusal`, and the completion receipt's block limit to `max_turn_requests`. **Inference:** these are distinct from an absent answer; surface the stop reason so a truncated or filtered response is not mistaken for a transport silence.

13. **Does the turn reach `session.idle`?** Babylon considers idle the turn completion point and drains pending tools for up to 20 seconds. A 15-minute prompt timeout fails and stops the runtime. **Inference:** if an integration waits only for a different event, or has no timeout/watchdog, it may wait forever or report completion too early.

14. **Are tool calls permitted only while a valid turn is active?** Babylon rejects stale, ending, aborted, or otherwise unauthorized tool calls. This protects the editor, but an integration that ends a turn early may also invalidate a still-needed tool call. **Inference:** compare tool start/completion events and host turn state before blaming the model.

15. **Do you have an explicit empty-response fallback?** Babylon emits a user-visible fallback when idle arrives without text or editor-tool activity. **Inference:** without such a fallback, an empty response can look identical to a hung request even when the SDK has finished.

## 12. Minimal reference snippet

**Simplified sketch, not a drop-in implementation.** It illustrates the main integration shape only; it omits Babylon's validation, permissions, auth flow, model checks, image handling, timeouts, generation guards, tool bridge, and cleanup.

```ts
const client = new CopilotClient({
  mode: "empty",
  runtime: RuntimeConnection.forSpawnedStdio({
    path: runtimePath,
    workingDirectory: tempDirectory,
    env: sanitizedCopilotEnvironment(),
    baseDirectory: copilotBaseDirectory(process.env.COPILOT_HOME, homedir()),
  }),
  github: { useLoggedInUser: true },
});

await client.start();
if (!(await client.getAuthStatus()).isAuthenticated) {
  // Park runtime and complete the explicit sign-in flow before authoring.
  throw new Error("Authentication required");
}

const session = await client.createSession({
  workingDirectory: tempDirectory,
  systemMessage: { mode: "append", content: AUTHORING_SERVER_INSTRUCTIONS },
  configDirectory: join(tempDirectory, "session-config"),
  enableConfigDiscovery: false,
  tools: {
    definitions: editorTools.map(tool => defineTool(tool.name, {
      description: tool.description,
      parameters: tool.parameters,
      skipPermission: true,
      handler: tool.handler,
    })),
    availableTools: editorTools.map(tool => `custom:${tool.name}`),
  },
  permissions: { onRequest: request => policy(request) },
  skills: { enabled: false, directories: [] },
  instructions: { skipCustomInstructions: true, directories: [], onDemandDiscovery: false },
  hooks: { directories: [], enableRepositoryHooks: false },
  mcp: { servers: {} },
  plugins: { directories: [] },
  state: { memory: { enabled: false }, infiniteSessions: { enabled: false }, skipEmbeddingRetrieval: true },
  github: { telemetryEnabled: false },
  events: { streaming: true, includeSubAgentStreamingEvents: false },
});

await session.rpc.tools.initializeAndValidate();
const inventory = await session.rpc.tools.getCurrentMetadata();
// Compare inventory to the expected allowlist before accepting prompts.

session.on(event => {
  if (event.agentId) return;
  if (event.type === "assistant.message_delta") showDelta(event.data);
  else if (event.type === "assistant.message") showFinalIfNotAlreadyStreamed(event.data);
  else if (event.type === "session.idle") finishTurn(event.data);
});

const sending = session.send(prompt);
void sending.catch(reportSendFailure); // Do not mistake send() for the completed answer.
```

**Source files (Babylon 2D Editor repo):** `apps/editor/main/agent/sdk/sdk-client.ts`, `sdk-agent-host.ts`, `runtime-path.ts`, and `agent-log.ts`; `core/authoring/tool-definitions.ts`; `docs/agent-sdk-migration-plan.md`.
