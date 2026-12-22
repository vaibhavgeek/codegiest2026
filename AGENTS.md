# AMAgent coding handoffs

For a task that will use AMAgent, follow the project workflow in [CLAUDE.md](./CLAUDE.md).
Before editing a UI, capture the original local preview with `amagent.capture_ui`.
For AMAgent-delegated changes set `ui: true` at task start. Preserve the original
capture ID when handing off completed work, and report both screenshot statuses.
Use only test data. Keep credentials, private reasoning and raw logs out of reports.
