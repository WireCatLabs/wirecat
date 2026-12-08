### Changed

- **Local embedding runs faster, and EmbeddingGemma can run on the GPU.** cli-core 3.17.2 runs EmbeddingGemma's texts
  of one token count together, with the same vectors (1.2-1.7x on a busy CPU). It also adds `embeddinggemma-gpu`:
  EmbeddingGemma as an 8-bit GGUF file that llama.cpp runs on the GPU through Vulkan or Metal, and on the CPU where no
  GPU answers. On a Radeon 890M it embeds about 40 chunks a second against 8 on 6 CPU threads, and its vectors are
  closer to the full model. It is opt-in for now: `wcat models download embeddinggemma-gpu`, then
  `wcat models set embeddinggemma-gpu`; a store is searched by meaning again once the syncs have embedded it.
