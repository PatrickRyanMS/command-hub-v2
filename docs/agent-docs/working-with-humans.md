# Working With Humans: Status, Test Requests, Feedback and Triage

A useful agent workflow makes it easy for people to understand what changed, decide what needs their attention, and see what happens to their feedback. The goal is not to maximize updates or requests. It is to give humans clear, accurate information and keep work moving without asking them to repeat checks that automation can do.

## 1. Report outcomes in plain language

Write status updates for someone who has not read the issue, code, pull request, or earlier updates. Lead with the **user-visible outcome**: what someone can now do, what problem is fixed, or what decision was made. Explain technical mechanisms only when they help the reader understand the result.

Titles should be **context-free**: a coworker familiar with the project should understand the change without knowing an issue number or internal implementation term. Put references to issues, pull requests, or commits after the explanation; do not make those references the explanation.

For example, “Moving a path inside a compound shape now preserves holes” tells a reader more than “Compound constituent handling shipped.” If a title or opening sentence needs background from a ticket or code review, rewrite it.

In our experience, a status entry can be technically accurate and still be difficult to use in a weekly summary. Mechanism-first language makes the reader do the work of translating an implementation into its value. Put the outcome first, then add concise supporting detail.

## 2. Keep a dated, timestamped event log

Record meaningful milestones, investigations, and decisions as **individual status events**, not as a weekly narrative that must be reconstructed later. Give each event a date and time, and list the newest event first. This lets a person or reporting process gather a week’s work by selecting entries within the relevant date range.

Assign each event a **stable unique ID**. If posting fails or the result is uncertain, retry using the same ID so the retry does not create a duplicate. This is idempotent posting: the same event identity represents the same intended update.

Do not silently edit or erase an event after it has been posted. If a fact needs correction, add a new event that explains the correction and points to the earlier entry where useful. This preserves an honest history of what was reported and when.

Keep the log factual and stage-aware. “Designed,” “implemented,” “reviewed,” “merged,” and “available to test” describe different states; choose the verb that matches the evidence. Include concise validation details where they help explain confidence, but do not let test output replace the user-visible result.

## 3. Use a clarity pass without delegating fact-checking

A separate **clarity editor** can review a draft for jargon, missing context, and outcome-first wording. This role should be tool-less: it needs only the supplied draft, not access to files, issues, or the repository. Its job is to improve readability while preserving the claims.

The coordinator remains responsible for technical correctness and publication. Compare the edited version with the source facts before posting. A clarity edit is a suggestion, not an authority to change what happened.

In our experience, a clarity pass once changed “stopped steering toward” into “discouraged.” The replacement sounded smoother but changed the meaning. That is exactly why the coordinator must check the final wording against the facts, especially when an edit alters the strength, cause, or implication of a claim.

## 4. Ask humans to test a specific journey

A human test request should be **action-first** and self-contained. Tell the person:

- **What to do:** give a short, ordered journey, usually a few steps.
- **Where to do it:** name the screen, pane, tab, or visible control.
- **What result to look for:** describe the visible expected outcome after each important action.
- **How to report back:** say what feedback is useful and where to leave it.

Start with the person’s goal, not a list of implementation assertions. Supply any file or example needed, explain what it demonstrates, and identify known limitations. For an unfamiliar or visually dense interface, include a current screenshot with the relevant area identified; if one is unavailable, say so and provide precise landmarks rather than making the tester search.

Keep the human-testing queue **small and manageable**. Group related steps into one recognizable end-to-end workflow when that is easier to evaluate than several narrow requests. Ask about comprehension, control placement, missing feedback, and whether the outcome meets the user’s need. Leave internal identifiers, source invariants, and automated edge-case matrices to automated tests.

Do not ask a person to retry a reported failure before an automated test can reproduce it in the relevant real environment. First establish a test that demonstrates the failure, apply the fix, and confirm the test passes. If the failure cannot yet be reproduced, say so plainly; do not present a speculative fix as verified.

Automation, implementation completion, and merge do not equal human acceptance. Keep an acceptance request open until the human confirms the workflow. When confirmation arrives, record that evidence and close the request promptly if the workflow permits. If further verification is needed, ask directly for the next action and what to look for instead of leaving the person to infer that a request is waiting.

## 5. Turn feedback into tracked work

Treat every piece of feedback as something to **acknowledge and disposition**. Read it, determine whether it identifies a problem or improvement, and link it to the appropriate existing work or create a new tracked item. Reply to the person with a concise acknowledgement that says what will happen, where the work is tracked, or why no change is needed.

Link work back to the exact feedback so the reason for the change is not lost. Before creating a new item, check for duplicates or existing work; a relevant existing task can be linked instead. Positive feedback and comments that require no action can still be acknowledged without inventing work.

Do not imply that feedback has been addressed merely because it was read, acknowledged, or converted into a task. Report the actual state: for example, “tracked for follow-up” is not “fixed.” After a change is available, update the related test request as appropriate and leave human acceptance to the person who was asked to test.

In shared-account or multi-agent systems, do not assume an author name alone proves who wrote a comment. Use the record’s provenance and version information where available, and distinguish agent acknowledgements from new human feedback. Re-review edited comments: an edit may change what needs action.

## 6. Triage every issue consistently

Every issue should have three core classifications: **type**, **priority**, and **lane**. Type says what kind of work it is; priority communicates urgency or value; lane identifies the subsystem or team that should own it. Add cross-cutting concerns such as security or a dependency blocker when relevant, and give a short rationale so others can understand the decision.

A practical type set distinguishes:

- **Bug:** behavior is broken, incorrect, crashing, or causing data loss.
- **Feature:** a new capability is needed.
- **Enhancement:** an existing, working capability should improve.
- **Hardening:** validation, resilience, or maintainability should improve even though the current behavior is not necessarily broken.

**Bugs are P0 or P1 only.** P0 means a rare, catastrophic, drop-everything problem, such as data loss or a crash on startup. P1 covers other genuine bugs. If something seems to be a bug but its impact does not justify P1, reconsider the classification: it may be an enhancement or hardening task rather than a lower-priority bug. Do not relabel a feature as a bug merely to make it seem urgent.

For non-bug work, use the project’s priority scale according to value and urgency. A clearly stated emergency may justify elevating non-bug work without changing its type. Work blocked on a dependency should identify what it is waiting for and remain out of the active sequence until unblocked.

A useful default sequence is: unblock or address P0 and P1 bugs first; then handle security work that is not itself a bug; then consider remaining work by priority. A lane should reflect the subsystem responsible for most of the work. For a cross-cutting change, select one dominant owner and cross-reference the other affected areas rather than giving the issue several competing owners.

Triage is not just labeling. Record why the classification fits, note dependencies and overlaps, and ensure the item is visible to the team that will do the work. Preserve existing classifications unless there is a concrete reason to change them.

## 7. Use honest review and delivery vocabulary

Words such as **clean**, **approved**, **merged**, **released**, and **accepted** are not interchangeable. A reviewer’s “clean” verdict means that reviewer reported no findings in the reviewed scope; it does not mean the change was merged or that a human accepted it. A merged change is not necessarily deployed or tested by a person.

State the exact condition that holds and what remains. For example: “Review is clean; the change is not merged yet,” or “Merged and automated checks pass; human acceptance is still pending.” Review findings should be checked against the requirements and evidence, not accepted or dismissed solely because a reviewer made them.

In our experience, accurate distinctions prevent humans from having to ask what “done” means. Report evidence and gaps together: what changed, what checks establish, and what is not yet verified.

## 8. Keep model and run context with agent results

Record the **agent build or version, model, and reasoning effort** alongside each agent result. Keep enough context to compare results later and understand whether differences may reflect a changed model or configuration rather than changed instructions or code.

Treat these details as supporting metadata, not as the status headline. They do not prove that a result is correct, and they should not replace a clear summary of the outcome and its evidence. Compare quality only across records with sufficiently clear run context; do not infer a trend from missing or inconsistent metadata.

## 9. Push back when the request misses the goal

An issue’s literal wording is not always the best description of the outcome people need. Before implementation or testing, clarify the intended user goal and the behavior that would satisfy it. If following the wording literally would produce the wrong or confusing result, explain the mismatch and propose a better acceptance criterion.

Record the agreed outcome so implementation, review, and human testing all target the same thing. Do not quietly reinterpret a request and present the result as if it matched the original wording. When a human decision is genuinely required, state the specific choice and its consequence; otherwise, continue with the best-supported interpretation and make it visible.

## 10. Inspect visual work before recommending it

For interface and visual changes, automated tests and screenshots are useful evidence, but an agent should personally inspect the actual output before recommending it. Check that the relevant workflow is visible and understandable, and that screenshots still match the current interface. If the agent cannot inspect the output, say so rather than claiming the design looks right.

Human evaluation remains important for questions that depend on taste, comprehension, or real-world workflow. Use automation to catch repeatable failures and reduce unnecessary human effort—not to claim that a person has accepted an experience they have not seen.
