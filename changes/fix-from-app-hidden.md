### Security

- **`--from-app` is hidden from help, `commands --json`, the command pages and the skills.** It is WireCat Desktop's
  word that you clicked, and an agent that reads about it could pass it in a terminal. It still works in a terminal,
  and Desktop is unchanged. MCP tools never take it, and every MCP run is the agent's whatever it passes: you decided
  that an agent in a terminal runs with your rights by your choice, and that MCP is the boundary. On cli-core 3.12.10,
  which hides it on the shared owner settings (`models ai`, `models speech`, `models chats`, `models local-only`,
  `models picture-reading`, `notifications`, `recordings`) too.
