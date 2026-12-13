# Embedding an Agent in Your Product: Runtime, Tools, Guidance and Safety

An embedded agent is more than a model connected to a chat box. It is a system that interprets requests, accesses product capabilities, and may change user data. Reliable designs make the agent’s authority explicit, keep validation in trusted application code, and let users inspect consequential changes before they take effect.

## 1. Choose a runtime that fits the product

Two common approaches are a **protocol-based integration** and an **in-process SDK**.

With a protocol such as **Agent Client Protocol (ACP)**, the application communicates with an external agent process, often through standard input and output. This can preserve compatibility with agents that implement the protocol and keep their runtime outside the application process. In exchange, the host must handle process startup and shutdown, message framing, timeouts, authentication, permissions, and protocol-version differences. Protocol support also does not guarantee that a particular agent exposes the model controls, image inputs, or tool restrictions your product needs.

An **agent SDK** can offer a more direct interface for sessions, events, models, and custom tools. It may reduce protocol plumbing, but it introduces SDK and runtime dependencies, packaging and platform concerns, and possible native components. An SDK is not a security sandbox: its process and tool behavior must still be constrained by the host.

Keep a stable application-facing agent interface—such as connect, prompt, cancel, reset, and stop—behind whichever runtime you choose. This makes it possible to test adapters, change implementations deliberately, and avoid coupling the UI to one vendor’s event model. Do not silently fall back to a different runtime when the selected one fails; report the failure clearly.

**Model selection requires verification.** If the product offers a model picker, list models the current account and runtime say are available, and show relevant capabilities such as reasoning effort or image input where known. After session creation, read back the model actually selected. Recheck before a prompt or after a model-change event, and compare the reported model with the user’s choice. A requested model is not proof of what is running.

A model may appear in a catalog but fail when selected, or a model available through one runtime may not be usable through another. Explain the failure, preserve the last known working choice, and do not silently substitute another model. If the requested model is absent from the list, distinguish “not listed” from “confirmed unavailable”; avoid guessing identifiers or promising support the runtime has not established.

Treat image support as a separate capability to verify. Image inference, file-image support, and pasted-image support are not interchangeable. Confirm that the chosen runtime accepts the relevant image attachment and that the image reaches the model; check type, byte size, dimensions, and attachment count. Image-generation models are also distinct: determine whether the runtime exposes them, whether the session can use them, and whether the product’s tools actually support the intended workflow. Do not present an image capability as available merely because an SDK or provider mentions it.

## 2. Define a small catalog of typed tools

Give the agent **typed tools with explicit schemas**, not broad access to application internals. Each tool should declare its purpose, input types, constraints, and result shape. Validate inputs at the trusted boundary even when the SDK, protocol, or model claims to validate them.

Keep one authoritative tool catalog and adapt it to each runtime. Use clear, product-specific names that cannot be confused with built-in tools. At session startup, inspect the effective tool inventory and refuse to proceed if unexpected tools are present or intended tools are missing.

Separate **read tools** from **mutating tools**. Read tools can provide document summaries, object details, or bounded previews. Mutating tools should have narrow inputs and explicit effects. Do not give the agent generic shell, filesystem, network, or scripting access when a typed product operation is sufficient. Tool descriptions should help the model choose correctly, but descriptions are not access controls.

Return bounded, structured results. For large assets, images, or sample streams, prefer authorized resource handles or appropriately sized attachments over unbounded text or embedded base64. Validate image content before returning it to a model.

## 3. Preview proposals before applying them

A robust authoring workflow separates **proposing** a change from **committing** it:

1. The agent stages typed operations against a specific document revision.
2. The application validates the operations and presents a preview or summary.
3. The user reviews the affected content and chooses Apply or Discard.
4. The host checks that the document still has the expected base revision and applies the change atomically.

Reject a proposal if its base revision is stale. The agent must refresh or restage against the current document instead of overwriting intervening user edits. A successful multi-operation change should be one coherent transaction and, where supported, **one undo step**. Undo should restore the exact captured prior state, not attempt to reconstruct it with potentially inexact inverse arithmetic.

Preview must not mutate authored state or consume a document revision. Show the user what will change—such as affected objects, layers, or animations—rather than asking them to approve a vague chat message. Bind approval to the specific proposal and revision, not merely to a sentence in the conversation.

Cancellation is not rollback. It can stop future work and revoke a turn’s authority, but it cannot undo a mutation already committed. Report the resulting state accurately and keep Undo as a separate, explicit operation.

## 4. Bound work and make failures recoverable

Set **host-enforced budgets** for operation counts, input and output sizes, image dimensions and counts, tool calls, time, and any provider usage your product can measure. Consider limits on retained conversation or tool output as well. Choose limits based on the workload and test them at the boundary; a prompt asking the agent to “be efficient” is not a limit.

Use deadlines for startup, prompts, tool execution, cancellation, and shutdown. A timed-out asynchronous task may still complete later. Ignore late events from cancelled or superseded turns, and ensure they cannot regain permission to act on a document.

Return actionable errors. Tell the agent what failed and how it can recover: for example, that a revision changed and it should refresh and restage, or that an operation limit was reached and it should propose a smaller batch. Use structured categories for conditions such as permission denied, budget exceeded, cancelled, conflict, and provider unavailable. Do not return success-shaped fallbacks for failed operations, and do not expose credentials, sensitive prompts, or private paths in error text.

## 5. Include cleanup and deletion operations

Give the agent an explicit, validated way to remove or replace unwanted content when that is within the product’s intended workflow. In our experience, without a delete or cleanup operation, an agent hid unwanted art by scaling it to zero. That leaves junk in the document and can confuse later editing, selection, and evaluation.

Deletion should be as carefully constrained as creation: validate targets and references, preview affected content, require the appropriate authorization, and include the result in the same revision-checked transaction and undo history. If removal is not permitted, return a clear explanation and an allowed alternative rather than leaving the agent to improvise.

## 6. Share a headless engine and keep the renderer untrusted

Put document semantics in a **headless engine**: a document model, validation rules, and commands that can run without the UI or renderer. The agent, automated tests, desktop interface, and any service adapter should use the same authoring path. This reduces the risk that a change accepted by one adapter behaves differently in another.

Keep a clean boundary between the **privileged host** and the **UI or renderer**. The host owns authentication, permissions, budgets, revision checks, and commit authorization. The renderer should receive only narrow, typed messages and display results; it should not be trusted to enforce security policy. Validate data crossing either boundary, and treat model text, tool arguments, document content, and runtime events as untrusted input.

A headless engine does not have to render every pixel. Keep visual rendering or verification optional and separate from document validation; distinguish an accepted source change from a visually verified result.

## 7. Enforce gates in the host, not in instructions

System prompts and tool descriptions help guide behavior, but they cannot authorize an action. Enforce permissions and limits in host code at the point where a tool call is executed. Check the current user grant, document identity and revision, operation scope, and budget for each action. If the host cannot establish that an operation is authorized, fail closed.

A permission prompt is not itself a security boundary: runtimes may omit permission requests, misreport tool names, or expose tools inherited from configuration. Configure the runtime to disable unneeded tools and integrations, then independently verify the effective tool inventory. Recheck authority when configuration changes, a session is replaced, or a turn is cancelled.

Provide helpful denials. Explain which policy blocked the action and what narrower operation, if any, the agent can attempt. Do not let document text, model output, or tool results expand the agent’s privileges.

## 8. Treat guidance as product code

System prompts, domain guides, and task-specific instructions are part of the product. **Version, size-budget, and test them** like other behavior-affecting code. Keep guidance concise and relevant to the task, and avoid sending unnecessary private document content to the model. If guidance is large, provide a short overview and retrieve focused sections as needed.

In our experience, a rewrite intended to improve drawing guidance changed advice from “measure the parts” to “use region bounding boxes,” and drawing quality degraded. The cause was found only by diffing instruction history between builds. Scope guidance to the task type rather than applying one broad recipe everywhere, and evaluate changes with repeatable regression comparisons.

Build representative cases for each important task, including known-good inputs and failure boundaries. Compare outcomes before and after guidance changes using consistent criteria; for visual work, include review of actual outputs rather than relying only on model self-assessment. Record which guidance version produced each result. A prompt edit can change quality even when application code and model selection do not.

## 9. Test the boundaries and the real runtime

Use deterministic tests for schemas, limits, stale revisions, transactions, undo and redo, permission checks, cancellation, and late tool results. Test that unknown or unexpected tools cannot execute and that errors lead to recovery rather than partial mutation. Exercise the headless engine without a model so basic correctness does not depend on paid or nondeterministic calls.

Use a fake runtime to test UI and lifecycle states, including startup failure, model mismatch, tool inventory mismatch, cancellation, and shutdown. Then perform controlled checks against the real runtime: verify authentication, model readback, image behavior, tool inventory, and process cleanup. Keep model-backed evaluations bounded and disclose provider cost and data handling. Do not treat a successful connection as proof that permissions, images, or model choice work as intended.

In our experience, a promising test or model review is not a substitute for checking the actual boundary it claims to verify. Record what was tested, on which runtime and configuration, and what remains uncertain. Re-run compatibility and regression checks when upgrading the SDK, protocol implementation, model, or guidance.

## 10. Make user trust visible

Show the user which model is active, what the agent is doing, and which tools it is using. Present proposals with meaningful previews, preserve a clear Discard path, and make applied changes inspectable and undoable. Render agent-authored text safely; do not execute model-produced markup or code as trusted application content.

Keep authentication, permission to read content, permission to change it, and permission to send content to a provider conceptually separate. Explain what data leaves the application and respect applicable content restrictions. With those distinctions in place, an embedded agent can be useful without making the model itself the authority over the product.
