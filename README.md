<div align="center">

# agy.studio
### *Visual Theme, Liquid Glass & Custom Wallpaper Studio for Antigravity 2.0*

[![Node.js](https://img.shields.io/badge/node-18%2B-18181b?style=for-the-badge&logo=node.js&logoColor=white)](https://nodejs.org/)
[![Dependencies](https://img.shields.io/badge/dependencies-0-18181b?style=for-the-badge)](package.json)
[![Platform](https://img.shields.io/badge/platform-Windows%2011-18181b?style=for-the-badge)](README.md)
[![License: MIT](https://img.shields.io/badge/license-MIT-18181b?style=for-the-badge)](LICENSE)

**English** · [Русский](README.ru.md)

</div>

---

**agy.studio** is a zero-dependency visual theme studio and live CSS engine for the **Antigravity 2.0** desktop app. Recolor the entire UI, dial in per-element glassmorphism (sidebar, composer, model picker popovers, topbar), upload custom wallpapers or animated GIFs, load custom `.ttf / .otf / .woff2` fonts, and see every edit **hot-reload live inside Antigravity without restarting**.

## Features

- **1-Click Patch & Live Hot-Reload** — Pure-JS `app.asar` patcher with SHA-256 integrity recalculation, automatic `app.asar.original.bak` backup, 1-click patch + auto-restart, and 1-click restore. Once patched, every slider/color/wallpaper edit updates Antigravity instantly via `~/.antigravity-theme/theme.css`.
- **6 Physical Glass Materials** — *Frosted Vault*, *Liquid Glass*, *Clear Crystal*, *Tinted Acrylic*, *Neon Rim*, and *Matte Frost*, plus optional Film Grain and 24px Dot Grid.
- **Per-Surface Granular Controls** — Independent opacity, blur, and border sliders for the **Model Picker & Popovers**, **Sidebar**, **Composer**, **Topbar**, and **Code Blocks**.
- **Custom Wallpapers & Mesh Gradients** — Drag-and-drop PNG, JPG, WebP, or animated GIF wallpapers with blur, brightness, darken overlay, vignette, and fit controls.
- **System & Custom Fonts** — Automatically scans installed Windows fonts and lets you upload your own `.ttf`, `.otf`, `.woff2`, or `.woff` files (embedded via `@font-face` data URIs for UI and code independently).
- **Zero-Freeze Performance Engine** — Silently applies GPU rasterization, Zero-Copy, Direct3D 11 ANGLE, GPU layer isolation (`contain: layout style`), off-screen chat virtualization (`content-visibility: auto`), and zero-DOM-thrashing layout tagging so Antigravity stays buttery smooth at 160+ FPS.
- **Zero External Dependencies** — Built purely on Node.js standard library. Clone and run in under 1 second.

## Quick Start

Requires **Node.js 18+** (Windows 10/11).

```bash
git clone https://github.com/an1zy/agy-studio.git
cd agy-studio
npm start
```

Or simply double-click **`start.bat`** — it launches `agy.studio` silently in app window mode with no leftover console window.

### Apply in 1 Click

1. Pick a preset (or customize colors, glass style, wallpaper, and fonts) with the 1:1 live preview.
2. Click **«Установить патч»** in the top bar — if Antigravity is running, `agy.studio` automatically stages the patch, creates `app.asar.original.bak`, and restarts Antigravity cleanly.
3. Done. From that point on, every tweak in `agy.studio` applies **instantly on the fly**.

### CLI Commands

```bash
npm start            # Launch studio window
npm run serve        # Run studio server on http://127.0.0.1:47921
npm run patch        # Patch & restart Antigravity directly from terminal
npm run restore      # Restore original unmodified Antigravity from backup
npm run status       # Print Antigravity install & patch status JSON
npm test             # Run ASAR round-trip, CSS compiler & HTTP server tests
```

## Safety & Restore

- Before modifying anything, `agy.studio` copies your untouched `resources/app.asar` to `resources/app.asar.original.bak`.
- Toggle themes off anytime with the **LIVE** switch in the header, or revert completely with **«Оригинал»** / `npm run restore`.
- Your themes, uploaded wallpapers, and custom fonts live safely in `~/.antigravity-theme/` and survive Antigravity updates (after an update, just click **«Установить патч»** once to re-enable live sync).

## Project Structure

```text
agy-studio/
├── start.bat              # Single-click Windows launcher (opens clean app window)
├── server.js              # Local zero-dep HTTP API, wallpaper/font store & live sync writer
├── bin/cli.js             # CLI entry point (open / serve / patch / restore / status)
├── lib/
│   ├── asar.js            # Pure-JS Electron ASAR reader/writer with SHA-256 integrity
│   ├── patcher.js         # Install detection, backup, staged swap & restart helper
│   ├── injectorPayload.js # Live hot-reload Electron injector + GPU optimization flags
│   ├── cssGenerator.js    # Layered CSS compiler targeting native Antigravity 2.0 tokens
│   └── presets.js         # Built-in curated theme presets
├── public/                # Frosted glass studio UI + 1:1 interactive preview
└── test/verify.js         # Automated ASAR round-trip, CSS & server test suite
```

## License

MIT © [an1zy](https://github.com/an1zy)
