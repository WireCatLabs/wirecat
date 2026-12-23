### Fixed

- **A link an agent makes is recorded as the agent's, not yours.** `wcat tasks link`, `wcat tasks unlink` and
  `wcat projects meetings link` wrote every change in your name. An agent still links by itself; the task's history and
  the new `author` field of `wcat projects meetings list` name the agent.
