# Web Showcase, Rapid Prototyping Arcade & Browser Targets (`web/`)

This directory holds the canonical static template for the zero-build **Rapid Prototyping Arcade**, synced by `./scripts/publish-proto.sh` to the public hosting repository `henriknyman/gamedev-proto` (`https://henriknyman.github.io/gamedev-proto/`), and is reserved for browser-facing artifacts such as project landing pages, documentation portals, and optional WebAssembly builds.

## Workspace Policy

- `web` is intentionally excluded from the primary native Cargo workspace (`exclude = ["web"]`) so desktop and mobile builds remain fast and free of browser-specific toolchain requirements.
- Shared gameplay logic lives in `games/*` and depends only on `engine` so future browser targets can reuse the same deterministic simulation layer.

## Public `henriknyman/gamedev-proto` Hosting Layout

The source repository `henriknyman/gamedev` stays 100% private. The static site (`index.html`, `styles.css`, `app.js`, `prototypes.json`, `.nojekyll`, `README.md`) requires no build step, bundler, or external CDN and is published to public `henriknyman/gamedev-proto`:

- **`main` branch (GitHub Pages):** `./scripts/publish-proto.sh` syncs `dev/web/` into the local site checkout (`${WORKSPACE_ROOT}/web`, or `${TARGET_WT}/.tmp/gamedev-proto-site` on standalone clones), regenerates `prototypes.json` via `proto_arcade.py build-catalog --repo henriknyman/gamedev-proto`, and pushes `main` for branch-based GitHub Pages (`source: main /`) at `https://henriknyman.github.io/gamedev-proto/`.
- **Clean orphan `releases` branch:** Holds only `README.md` and `SHA256SUMS.txt` so GitHub Releases (`https://github.com/henriknyman/gamedev-proto/releases`) never expose source code or website HTML in auto-generated source archives.
- **Hybrid Loading:** `app.js` loads `./prototypes.json` first (immune to GitHub API rate limits) and then performs a best-effort background refresh against `https://api.github.com/repos/<repo>/releases?per_page=100`, keeping the static catalog intact if rate-limited or offline.
- **Security & Privacy:** Dynamic text is rendered strictly via `document.createElement` and `textContent`, commit SHAs render as plain text badges without linking to private `henriknyman/gamedev`, and all release and `.zip` download URLs are restricted to `https://github.com/` and `https://objects.githubusercontent.com/`.

## `prototypes.json` Schema (`schema_version: 1`)

```json
{
  "schema_version": 1,
  "repo": "henriknyman/gamedev-proto",
  "generated_at_utc": "2026-11-29T12:00:00Z",
  "prototypes": [
    {
      "tag": "proto-grapple-core-loop",
      "game": "grapple",
      "title": "Grapple",
      "slug": "core-loop",
      "branch": "proto/grapple/core-loop",
      "commit_sha": "0123456789abcdef",
      "updated_at_utc": "2026-11-29T12:00:00Z",
      "vision_summary": "Short plain-text summary from GAME_VISION.md.",
      "release_url": "https://github.com/henriknyman/gamedev-proto/releases/tag/proto-grapple-core-loop",
      "windows_zip": {
        "name": "grapple-windows-x64.zip",
        "url": "https://github.com/henriknyman/gamedev-proto/releases/download/proto-grapple-core-loop/grapple-windows-x64.zip",
        "size_bytes": 12345678
      },
      "macos_zip": {
        "name": "grapple-macos-arm64.zip",
        "url": "https://github.com/henriknyman/gamedev-proto/releases/download/proto-grapple-core-loop/grapple-macos-arm64.zip",
        "size_bytes": 11234567
      }
    }
  ]
}
```
