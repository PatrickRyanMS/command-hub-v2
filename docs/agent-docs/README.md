# Agent Harness Philosophy Guides

These guides are portable, project-neutral explanations of how we run AI agents for software development and how we embed an agent inside a product. They distill Patrick Ryan's experience running a multi-agent workspace to build a 2D animation editor (as of December 2026). They are written for people and agents setting up their own harness and workflow. Adapt the principles; do not copy our specific scripts, names or thresholds without checking that they fit your project.

## Suggested reading order

1. **[Designing a Safe Agent Harness](safe-agent-harness.md)**: the coordinator/worker split, reviewed commands and isolated working areas. Start here; the other guides assume this structure.
2. **[Security Boundaries for Autonomous Agents](security-boundaries.md)**: dependencies, credentials, external APIs and where human approval is required.
3. **[Managing Agent Context](context-management.md)**: conversation-length monitoring, restart notes and delegating output-heavy work.
4. **[Model Routing Philosophy](model-routing-philosophy.md)**: which model writes, which reviews, and how to avoid same-family review bias while controlling cost.
5. **[Multi-Agent Development Workflow](multi-agent-workflow.md)**: from issue to merge, with lanes, local validation, independent review and escalation.
6. **[Working With Humans](working-with-humans.md)**: status reporting, test requests, feedback and triage.
7. **[Embedding an Agent in Your Product](embedding-an-agent.md)**: runtime choice, typed tools, preview and apply, budgets and guidance treated as product code.

Guides 1–6 cover the development harness. Guide 7 stands on its own and is useful for anyone putting an agent inside an application.

Each guide is self-contained. Examples and "In our experience" notes come from one real project, but no project files are required to apply them.
