# Command Hub v2

A fast, browser-accessible (desktop + phone) multi-project, multi-machine, multi-account agent development environment that replaces buried CLI windows while keeping token spend disciplined.

## Architecture
- **Thin Hub (`src\hub\`)**: Node.js HTTP/SSE server + SQLite store (`node:sqlite`), config-driven model routing (`config\model-routing.json`), live MTD / 30-day token & dollar spend tracker (`/api/spend/summary` for Stream Deck), 60%/70% context protection guard, and GitHub issue integration.
- **Local Machine Runner (`src\runner\`)**: Wraps native `@github/copilot-sdk` sessions in isolated Git worktrees with confirmed process-tree cleanup and autonomous `Build -> Review -> Ship` orchestration.
- **Fluent 2 Web UI (`src\ui\`)**: Hub ↔ Project drill-down canvas with flowing splines, 5-step Issue Rings (`Plan -> Build -> Verify -> Review -> Ship`), view-locked non-blocking Coordinator chat, central Needs-you permission inbox, unified diff viewer, and `Ctrl+K` / `?` shortcuts.

## Quick Start
```powershell
npm install
npm test
npm start
```

See `docs\01-architecture-and-plan.md` for the full architecture and phased roadmap.
