### Changed — may break callers

- **An agent's `wcat tasks close` on a task from a message needs `--certainty <0..1>`**, as in tg, max and wa.
  Without it the close is refused (`task.certainty-required`), and so is an agent's
  `tasks update --status done|dismissed` on such a task. Tasks in a project close as before.

### Fixed

- **An agent no longer closes your message tasks in your name.** `wcat tasks close` recorded every close as yours and
  ignored `task_agent_close` and `task_agent_close_min`. Now the close is the agent's; below your threshold, or with
  agent closes off, the task stays open and waits in `wcat review`. See [Close a task](../docs/tasks.md#close-a-task).
- **Your `wcat tasks close` without `--as` confirms the close an agent suggested**, as dismissed when it said so.
- **The fields an agent sets on a task it adds from a message are recorded as the agent's**, not yours.
