### Fixed

- **The wcat skill tells the agent to search again when the lines answer only part of a question.** It allowed a
  second search only when no hit was about the question, so an agent that found one part of a two-part question
  answered with that part alone. It now searches for the missing part on its own.
