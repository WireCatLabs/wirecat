# wcat design

- **Category:** other: the program over every WireCat tool's store; it connects to no service of its own

The working rules are in [CLAUDE.md](../../CLAUDE.md), and the commands are in [commands.md](../commands.md).

## Decisions

- **An agent links by itself, under its own name (owner, 23.12.2026, NEED-3040).** `tasks link`, `tasks unlink` and
  `projects meetings link` run by an agent change the link at once, as they do for the owner. The task's history and the
  meeting link's `author` name the agent, so the owner can see and undo it. Closing a task found in a message is
  different: below the owner's threshold it waits in `wcat review`.
