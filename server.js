'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const { execFileSync, spawn } = require('child_process');
const { DEFAULT_THEME, PRESETS } = require('./lib/presets');
const { generateThemeCss, rgba } = require('./lib/cssGenerator');
const {
  THEME_DIR,
  WALLPAPERS_DIR,
  FONTS_DIR,
  THEME_JSON_PATH,
  THEME_CSS_PATH,
  WINDOW_CFG_PATH,
  DETECTED_VARS_PATH,
  ensureThemeDirs,
  inspectPatchStatus,
  patchAntigravity,
  restoreAntigravity,
  applyStagedAndRestart,
} = require('./lib/patcher');

const HOST = '127.0.0.1';
const PORT = Number(process.env.PORT || 47921);
const PUBLIC_DIR = path.join(__dirname, 'public');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
};

let cachedSystemFonts = null;

/**
 * Scan installed Windows font family names from registry (cached after first call).
 */
function listSystemFonts() {
  if (cachedSystemFonts) return cachedSystemFonts;
  const fallback = [
    'Segoe UI Variable',
    'Segoe UI',
    'Bahnschrift',
    'Cascadia Code',
    'Consolas',
    'Calibri',
    'Cambria',
    'Candara',
    'Georgia',
    'Trebuchet MS',
    'Verdana',
    'Tahoma',
    'Arial',
    'Comic Sans MS',
  ];
  if (process.platform !== 'win32') {
    cachedSystemFonts = fallback;
    return cachedSystemFonts;
  }

  try {
    const psCmd = [
      '$names = @()',
      'foreach ($p in @("HKLM:\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\Fonts","HKCU:\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\Fonts")) {',
      '  $item = Get-ItemProperty $p -ErrorAction SilentlyContinue',
      '  if ($item) { $names += ($item.PSObject.Properties | Where-Object { $_.Name -notlike "PS*" } | ForEach-Object { $_.Name }) }',
      '}',
      '$names | Sort-Object -Unique',
    ].join('; ');
    const out = execFileSync('powershell.exe', ['-NoProfile', '-Command', psCmd], {
      encoding: 'utf8',
      windowsHide: true,
      timeout: 4000,
    });

    const families = new Set();
    for (const rawLine of out.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line) continue;
      // Strip "(TrueType)", "(OpenType)", weight/style suffixes to get clean CSS family names
      let clean = line
        .replace(/\s*\((TrueType|OpenType|All res|VGA res|Type 1)\)\s*$/i, '')
        .replace(/\s+(Bold|Italic|Light|Semilight|Semibold|Medium|Black|Thin|Regular|Condensed|Narrow|ExtraLight|ExtraBold|Heavy|Oblique)(\s+(Bold|Italic|Light|Semilight|Semibold|Medium|Black|Thin|Regular|Oblique))*$/i, '')
        .trim();
      if (!clean || clean.includes('&') || clean.startsWith('@') || clean.length > 42) continue;
      families.add(clean);
    }

    const sorted = Array.from(families).sort((a, b) => a.localeCompare(b));
    cachedSystemFonts = sorted.length > 5 ? sorted : fallback;
  } catch (_) {
    cachedSystemFonts = fallback;
  }
  return cachedSystemFonts;
}

function listCustomFonts() {
  ensureThemeDirs();
  const allowed = new Set(['.ttf', '.otf', '.woff', '.woff2']);
  try {
    return fs.readdirSync(FONTS_DIR)
      .filter((f) => allowed.has(path.extname(f).toLowerCase()))
      .map((name) => {
        const stat = fs.statSync(path.join(FONTS_DIR, name));
        const label = name
          .replace(/\.[^.]+$/, '')
          .replace(/_[a-z0-9]{6,10}$/i, '')
          .replace(/[_-]+/g, ' ');
        return {
          name,
          label,
          size: stat.size,
          url: `/fonts/${encodeURIComponent(name)}`,
          mtimeMs: stat.mtimeMs,
        };
      })
      .sort((a, b) => b.mtimeMs - a.mtimeMs);
  } catch (_) {
    return [];
  }
}

function deepMergeTheme(input) {
  const base = JSON.parse(JSON.stringify(DEFAULT_THEME));
  if (!input || typeof input !== 'object') return base;
  return {
    ...base,
    ...input,
    colors: { ...base.colors, ...(input.colors || {}) },
    glass: { ...base.glass, ...(input.glass || {}) },
    surfaces: { ...base.surfaces, ...(input.surfaces || {}) },
    background: { ...base.background, ...(input.background || {}) },
    window: { ...base.window, ...(input.window || {}) },
    layout: { ...base.layout, ...(input.layout || {}) },
  };
}

function loadSavedTheme() {
  ensureThemeDirs();
  try {
    if (fs.existsSync(THEME_JSON_PATH)) {
      return deepMergeTheme(JSON.parse(fs.readFileSync(THEME_JSON_PATH, 'utf8')));
    }
  } catch (_) {}
  return JSON.parse(JSON.stringify(DEFAULT_THEME));
}

function listWallpapers() {
  ensureThemeDirs();
  const allowed = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif', '.avif']);
  try {
    return fs.readdirSync(WALLPAPERS_DIR)
      .filter((f) => allowed.has(path.extname(f).toLowerCase()))
      .map((name) => {
        const stat = fs.statSync(path.join(WALLPAPERS_DIR, name));
        return {
          name,
          size: stat.size,
          url: `/wallpapers/${encodeURIComponent(name)}`,
          mtimeMs: stat.mtimeMs,
        };
      })
      .sort((a, b) => b.mtimeMs - a.mtimeMs);
  } catch (_) {
    return [];
  }
}

function readDetectedVars() {
  try {
    if (fs.existsSync(DETECTED_VARS_PATH)) {
      return JSON.parse(fs.readFileSync(DETECTED_VARS_PATH, 'utf8'));
    }
  } catch (_) {}
  return { count: 0, vars: [] };
}

function writeLiveThemeFiles(themeInput) {
  ensureThemeDirs();
  const theme = deepMergeTheme(themeInput);
  const css = generateThemeCss(theme, {
    wallpapersDir: WALLPAPERS_DIR,
    fontsDir: FONTS_DIR,
  });

  const glassOn = theme.glass.enabled !== false;
  const panelAlpha = glassOn ? Math.max(0.08, Math.min(0.98, theme.glass.panelOpacity / 100)) : 0.94;
  const cardAlpha = glassOn ? Math.max(0.10, Math.min(0.98, theme.glass.cardOpacity / 100)) : 0.96;
  const borderAlpha = Math.max(0, Math.min(0.8, theme.glass.borderOpacity / 100));
  const darkenAlpha = Math.max(0, Math.min(0.92, theme.background.darkenOverlay / 100));
  const canvasAlpha = theme.background.mode === 'image'
    ? Math.max(0.06, Math.min(0.42, darkenAlpha * 0.42))
    : Math.max(0.08, Math.min(0.42, darkenAlpha * 0.38));

  // Auto-disable DWM acrylic when a custom wallpaper covers the window (avoids Windows 11 DWM FPS halving)
  const effectiveMaterial = theme.background.mode === 'image' ? 'none' : (theme.window.material || 'none');

  const windowCfg = {
    enabled: theme.enabled !== false,
    material: effectiveMaterial,
    opacity: Number(theme.window.opacity ?? 100),
    bgPrimary: theme.colors.bgPrimary,
    updatedAt: Date.now(),
    palette: {
      panelBg: rgba(theme.colors.surface, panelAlpha),
      cardBg: rgba(theme.colors.surfaceElevated, cardAlpha),
      canvasBg: rgba(theme.colors.bgPrimary, canvasAlpha),
      border: rgba(theme.colors.border || theme.colors.accent, borderAlpha),
      accent: theme.colors.accent,
      fullTint: (Number(theme.colors.fullTintIntensity) || 0) / 100,
    },
  };

  fs.writeFileSync(THEME_JSON_PATH, JSON.stringify(theme, null, 2), 'utf8');
  fs.writeFileSync(THEME_CSS_PATH, css, 'utf8');
  fs.writeFileSync(WINDOW_CFG_PATH, JSON.stringify(windowCfg, null, 2), 'utf8');

  return { theme, css };
}

function readRequestBody(req, maxBytes = 32 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(new Error('Payload too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function serveStaticFile(res, filePath) {
  if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    res.writeHead(404);
    res.end('Not found');
    return;
  }
  const ext = path.extname(filePath).toLowerCase();
  res.writeHead(200, {
    'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
    'Cache-Control': 'no-cache',
  });
  fs.createReadStream(filePath).pipe(res);
}

function createServer() {
  return http.createServer(async (req, res) => {
    try {
      const urlObj = new URL(req.url, `http://${HOST}:${PORT}`);
      const pathname = decodeURIComponent(urlObj.pathname);

      if (req.method === 'GET' && pathname === '/api/state') {
        const theme = loadSavedTheme();
        const status = inspectPatchStatus();
        const generatedCss = generateThemeCss(theme, {
          wallpapersDir: WALLPAPERS_DIR,
          fontsDir: FONTS_DIR,
        });
        return sendJson(res, 200, {
          status,
          theme,
          presets: PRESETS,
          wallpapers: listWallpapers(),
          customFonts: listCustomFonts(),
          systemFonts: listSystemFonts(),
          systemLocale: Intl.DateTimeFormat().resolvedOptions().locale || 'en-US',
          detectedVars: readDetectedVars(),
          generatedCss,
        });
      }

      if (req.method === 'GET' && pathname === '/api/status') {
        return sendJson(res, 200, inspectPatchStatus());
      }

      if (req.method === 'POST' && pathname === '/api/theme') {
        const raw = await readRequestBody(req);
        const body = JSON.parse(raw || '{}');
        const { theme, css } = writeLiveThemeFiles(body);
        return sendJson(res, 200, {
          ok: true,
          theme,
          cssLength: css.length,
          generatedCss: css,
        });
      }

      if (req.method === 'POST' && pathname === '/api/wallpapers/upload') {
        const raw = await readRequestBody(req, 35 * 1024 * 1024);
        const { filename, dataUrl } = JSON.parse(raw || '{}');
        if (!dataUrl || typeof dataUrl !== 'string' || !dataUrl.startsWith('data:image/')) {
          return sendJson(res, 400, { ok: false, error: 'Invalid image data.' });
        }
        const match = dataUrl.match(/^data:image\/([a-zA-Z0-9.+-]+);base64,(.+)$/);
        if (!match) {
          return sendJson(res, 400, { ok: false, error: 'Unsupported base64 image format.' });
        }
        const mimeSub = match[1].toLowerCase();
        const extMap = { png: '.png', jpeg: '.jpg', jpg: '.jpg', webp: '.webp', gif: '.gif', avif: '.avif' };
        const ext = extMap[mimeSub] || '.png';
        const baseName = String(filename || 'wallpaper')
          .replace(/\.[^.]+$/, '')
          .replace(/[^a-zA-Z0-9_\-\u0400-\u04FF]+/g, '_')
          .slice(0, 48) || 'wallpaper';
        const finalName = `${baseName}_${Date.now().toString(36)}${ext}`;
        const buf = Buffer.from(match[2], 'base64');
        if (buf.length > 25 * 1024 * 1024) {
          return sendJson(res, 413, { ok: false, error: 'Image exceeds 25 MB limit.' });
        }
        ensureThemeDirs();
        fs.writeFileSync(path.join(WALLPAPERS_DIR, finalName), buf);
        return sendJson(res, 200, {
          ok: true,
          filename: finalName,
          wallpapers: listWallpapers(),
        });
      }

      if (req.method === 'DELETE' && pathname.startsWith('/api/wallpapers/')) {
        const name = path.basename(pathname.slice('/api/wallpapers/'.length));
        const target = path.join(WALLPAPERS_DIR, name);
        if (fs.existsSync(target)) {
          fs.unlinkSync(target);
        }
        return sendJson(res, 200, { ok: true, wallpapers: listWallpapers() });
      }

      if (req.method === 'POST' && pathname === '/api/fonts/upload') {
        const raw = await readRequestBody(req, 22 * 1024 * 1024);
        const { filename, dataUrl } = JSON.parse(raw || '{}');
        if (!dataUrl || typeof dataUrl !== 'string' || !dataUrl.includes(';base64,')) {
          return sendJson(res, 400, { ok: false, error: 'Некорректные данные шрифта.' });
        }
        const origExt = path.extname(String(filename || '')).toLowerCase();
        const allowedExt = new Set(['.ttf', '.otf', '.woff', '.woff2']);
        if (!allowedExt.has(origExt)) {
          return sendJson(res, 400, { ok: false, error: 'Поддерживаются только .ttf, .otf, .woff и .woff2.' });
        }
        const b64 = dataUrl.split(';base64,')[1];
        const buf = Buffer.from(b64, 'base64');
        if (buf.length > 15 * 1024 * 1024) {
          return sendJson(res, 413, { ok: false, error: 'Шрифт больше 15 МБ.' });
        }
        const baseName = String(filename || 'custom-font')
          .replace(/\.[^.]+$/, '')
          .replace(/[^a-zA-Z0-9_\-\u0400-\u04FF]+/g, '_')
          .slice(0, 48) || 'custom_font';
        const finalName = `${baseName}_${Date.now().toString(36)}${origExt}`;
        ensureThemeDirs();
        fs.writeFileSync(path.join(FONTS_DIR, finalName), buf);
        return sendJson(res, 200, {
          ok: true,
          filename: finalName,
          customFonts: listCustomFonts(),
        });
      }

      if (req.method === 'DELETE' && pathname.startsWith('/api/fonts/')) {
        const name = path.basename(pathname.slice('/api/fonts/'.length));
        const target = path.join(FONTS_DIR, name);
        if (fs.existsSync(target)) {
          fs.unlinkSync(target);
        }
        return sendJson(res, 200, { ok: true, customFonts: listCustomFonts() });
      }

      if (req.method === 'POST' && pathname === '/api/patch') {
        const currentTheme = loadSavedTheme();
        writeLiveThemeFiles(currentTheme);
        const result = patchAntigravity();
        return sendJson(res, 200, { ...result, status: inspectPatchStatus() });
      }

      if (req.method === 'POST' && pathname === '/api/restore') {
        const result = restoreAntigravity();
        return sendJson(res, 200, { ...result, status: inspectPatchStatus() });
      }

      if (req.method === 'POST' && pathname === '/api/restart') {
        const result = applyStagedAndRestart();
        return sendJson(res, 200, result);
      }

      if (req.method === 'POST' && pathname === '/api/open-theme-dir') {
        ensureThemeDirs();
        if (process.platform === 'win32') {
          spawn('explorer.exe', [THEME_DIR], { detached: true, stdio: 'ignore' }).unref();
        }
        return sendJson(res, 200, { ok: true, dir: THEME_DIR });
      }

      // Serve uploaded wallpapers and fonts
      if (req.method === 'GET' && pathname.startsWith('/wallpapers/')) {
        const safeName = path.basename(pathname.slice('/wallpapers/'.length));
        return serveStaticFile(res, path.join(WALLPAPERS_DIR, safeName));
      }

      if (req.method === 'GET' && pathname.startsWith('/fonts/')) {
        const safeName = path.basename(pathname.slice('/fonts/'.length));
        return serveStaticFile(res, path.join(FONTS_DIR, safeName));
      }

      // Static frontend
      const rel = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
      const fullPublicPath = path.resolve(PUBLIC_DIR, rel);
      if (!fullPublicPath.startsWith(PUBLIC_DIR)) {
        res.writeHead(403);
        res.end('Forbidden');
        return;
      }
      return serveStaticFile(res, fullPublicPath);
    } catch (err) {
      return sendJson(res, 500, { ok: false, error: err.message || String(err) });
    }
  });
}

function openAppWindow(url) {
  if (process.platform === 'win32') {
    const edgePaths = [
      path.join(process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
      path.join(process.env.ProgramFiles || 'C:\\Program Files', 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
      path.join(process.env.ProgramFiles || 'C:\\Program Files', 'Google', 'Chrome', 'Application', 'chrome.exe'),
    ];
    const browser = edgePaths.find((p) => fs.existsSync(p));
    if (browser) {
      spawn(browser, [`--app=${url}`, '--window-size=1360,860'], {
        detached: true,
        stdio: 'ignore',
      }).unref();
    } else {
      spawn('cmd', ['/c', 'start', '', url], { detached: true, stdio: 'ignore' }).unref();
    }
  } else if (process.platform === 'darwin') {
    spawn('open', [url], { detached: true, stdio: 'ignore' }).unref();
  } else {
    spawn('xdg-open', [url], { detached: true, stdio: 'ignore' }).unref();
  }
}

if (require.main === module) {
  ensureThemeDirs();
  if (!fs.existsSync(THEME_JSON_PATH)) {
    writeLiveThemeFiles(DEFAULT_THEME);
  }
  const url = `http://${HOST}:${PORT}`;
  const server = createServer();
  server.on('error', (err) => {
    if (err.code === 'EADDRINUSE') {
      console.log(`Antigravity Theme Studio is already running at ${url}`);
      if (process.argv.includes('--open')) {
        openAppWindow(url);
      }
      process.exit(0);
    }
    throw err;
  });
  server.listen(PORT, HOST, () => {
    console.log(`Antigravity Theme Studio running at ${url}`);
    console.log(`Theme directory: ${THEME_DIR}`);
    if (process.argv.includes('--open')) {
      openAppWindow(url);
    }
  });
}

module.exports = {
  createServer,
  writeLiveThemeFiles,
  loadSavedTheme,
  listSystemFonts,
  listCustomFonts,
};
