<div align="center">

# agy.studio

Theme editor, glassmorphism controls, custom wallpapers, and fonts for **Antigravity 2.0**.

[![Node.js](https://img.shields.io/badge/node-18%2B-18181b?style=for-the-badge&logo=node.js&logoColor=white)](https://nodejs.org/)
[![Dependencies](https://img.shields.io/badge/deps-0-18181b?style=for-the-badge)](package.json)
[![Platforms](https://img.shields.io/badge/win%20%7C%20mac%20%7C%20linux-18181b?style=for-the-badge)](README.md)
[![License: MIT](https://img.shields.io/badge/license-MIT-18181b?style=for-the-badge)](LICENSE)

**English** · [Русский](README.ru.md)

<br />

<img src="assets/demo.gif" alt="agy.studio live preview" width="880" />

</div>

---

Edits colors, glass blur, popovers (model picker, menus, dialogs), wallpapers/GIFs, and custom fonts in Antigravity 2.0. Changes write to `~/.antigravity-theme/theme.css` and reload inside the app without restarting.

Zero npm dependencies. Runs on standard Node.js 18+.

## Screenshots

<table>
  <tr>
    <td width="50%">
      <img src="assets/glass-models.png" alt="Liquid glass model picker" />
    </td>
    <td width="50%">
      <img src="assets/crimson-colors.png" alt="Full red palette editor" />
    </td>
  </tr>
  <tr>
    <td width="50%">
      <img src="assets/emerald-chat.png" alt="Frosted glass chat view" />
    </td>
    <td width="50%">
      <img src="assets/antigravity-live.png" alt="Antigravity live result" />
    </td>
  </tr>
</table>

## What's included

- **Per-surface glass**: separate opacity, blur, and border controls for the model picker/popovers, sidebar, composer, header, and code blocks. Six presets for glass finish (`Liquid`, `Frosted`, `Crystal`, `Acrylic`, `Neon`, `Matte`).
- **Colors & mono generator**: edit individual tokens or pick one base color to recolor the whole UI.
- **Wallpapers & gradients**: drop in PNG, JPG, WebP, or animated GIFs with blur, brightness, veil, and vignette controls, or use a 3-point gradient.
- **Fonts**: scans installed Windows fonts and supports uploading `.ttf`, `.otf`, `.woff`, or `.woff2` separately for UI and code.
- **Auto language**: switches between Russian and English based on the OS/browser locale (`?lang=en` / `?lang=ru` to override).
- **One-click patch & revert**: backs up `resources/app.asar` to `app.asar.original.bak` before touching anything.

## Usage

Requires **Node.js 18+** (Windows, macOS, or Linux).

Run directly without cloning:

```bash
npx github:an1zy/agy-studio
```

Or clone locally:

```bash
git clone https://github.com/an1zy/agy-studio.git
cd agy-studio
npm start
```

On Windows you can also double-click **`start.bat`** to open it in a standalone app window.

1. Pick a preset or tune colors, glass, wallpaper, and fonts in the live preview.
2. Click **Apply patch** in the top bar. If Antigravity is running, it stages the patch and restarts Antigravity once.
3. Every change after that hot-reloads in real time.

### CLI

```bash
npm start            # open desktop window
npm run serve        # run server only (http://127.0.0.1:47921)
npm run patch        # patch and restart Antigravity
npm run restore      # restore original app.asar from backup
npm run status       # print install & patch status
npm test             # run ASAR, CSS, and server checks
```

## How patching works

`lib/asar.js` reads `resources/app.asar`, injects `dist/themeInjector.js`, appends a single `require('./themeInjector')` hook to `dist/main.js`, and recalculates SHA-256 block integrity hashes. The injector watches `~/.antigravity-theme/theme.css` and injects it into Antigravity's hub `WebContents` via Electron's `insertCSS(..., { cssOrigin: 'user' })`.

- Toggle the theme off anytime with the **Active** switch in the toolbar.
- Click **Restore** (or run `npm run restore`) to put `app.asar.original.bak` back.
- After an Antigravity update, themes and wallpapers in `~/.antigravity-theme/` stay intact — click **Apply patch** once to reconnect.

## License

MIT © [an1zy](https://github.com/an1zy)
