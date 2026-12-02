// Renders the HTML pages here to the README images. Run from anywhere: node docs/images/src/render.ts
import { spawnSync } from "node:child_process"
import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"

const CHROME = process.env.CHROME ?? "/usr/bin/google-chrome"
const PAGES = [
  { source: "banner.html", output: "../social-preview.png", size: "1280,640" },
  { source: "search.html", output: "../search-notes.png", size: "1280,420" },
]

for (const { source, output, size } of PAGES) {
  // A throwaway profile, so the render never opens the owner's Chrome profile.
  const profile = mkdtempSync(join(tmpdir(), "banner-chrome-"))
  const result = spawnSync(
    CHROME,
    [
      "--headless",
      "--disable-gpu",
      "--hide-scrollbars",
      "--force-device-scale-factor=1",
      `--window-size=${size}`,
      `--user-data-dir=${profile}`,
      `--screenshot=${fileURLToPath(new URL(output, import.meta.url))}`,
      pathToFileURL(fileURLToPath(new URL(source, import.meta.url))).href,
    ],
    { stdio: "inherit" },
  )
  if (result.status !== 0) process.exitCode = result.status ?? 1
}
