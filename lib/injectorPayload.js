'use strict';

/**
 * Generates the self-contained `dist/themeInjector.js` source code
 * injected inside Antigravity's `app.asar`.
 *
 * v1.2 Zero-Lag Engine:
 * - Zero `document.body` subtree MutationObserver (0% CPU overhead during chat streaming & scrolling!).
 * - Shallow layout walk (max depth 5, capped at 80 layout nodes) with batched Read -> Write (zero reflow thrashing).
 * - Tags composer + composer-inner + composer-dock so CSS needs ZERO expensive `:has()` selectors.
 * - Strictly targets Antigravity Hub webContents (never Theme Studio :47921 or browser tabs).
 */
function buildInjectorSource() {
  return `'use strict';
// Antigravity Theme Studio — Live Theme Injector v1.2 (Zero-Lag)
(function initAntigravityThemeStudio() {
  try {
    const fs = require('fs');
    const os = require('os');
    const path = require('path');
    const electron = require('electron');
    const { app, BrowserWindow } = electron;

    let hubUtils = null;
    try { hubUtils = require('./utils'); } catch (_) {}
    let wcvRegistry = null;
    try { wcvRegistry = require('./wcvBrowserRegistry').wcvBrowserRegistry; } catch (_) {}

    const THEME_DIR = path.join(os.homedir(), '.antigravity-theme');
    const CSS_PATH = path.join(THEME_DIR, 'theme.css');
    const WINDOW_CFG_PATH = path.join(THEME_DIR, 'window.json');
    const DETECTED_VARS_PATH = path.join(THEME_DIR, 'detected-vars.json');

    // Always-on Electron/Chromium GPU acceleration switches (160+ FPS zero-freeze compositing)
    try {
      if (app && app.commandLine && typeof app.commandLine.appendSwitch === 'function') {
        app.commandLine.appendSwitch('enable-gpu-rasterization');
        app.commandLine.appendSwitch('enable-zero-copy');
        app.commandLine.appendSwitch('ignore-gpu-blocklist');
        app.commandLine.appendSwitch('disable-renderer-backgrounding');
        if (process.platform === 'win32') {
          app.commandLine.appendSwitch('use-angle', 'd3d11');
        }
      }
    } catch (_) {}

    const trackedContents = new Map(); // webContents.id -> { wc, cssKey, varsScanned }
    const lastHoleSigByWc = new Map(); // webContents.id -> "x1,y1,x2,y2" | "none"
    let debounceTimer = null;
    let lastMtimeSignature = '';
    let watcherActive = false;
    let browserHoleHooked = false;

    function syncBrowserHoleForWindow(win, force) {
      try {
        if (!win || (typeof win.isDestroyed === 'function' && win.isDestroyed())) return;
        if (!hubUtils || !wcvRegistry) return;
        const hwc = typeof hubUtils.getHubWebContents === 'function'
          ? hubUtils.getHubWebContents(win)
          : win.webContents;
        if (!hwc || (typeof hwc.isDestroyed === 'function' && hwc.isDestroyed())) return;

        let rect = null;
        const active = typeof wcvRegistry.getVisibleEntryForWindow === 'function'
          ? wcvRegistry.getVisibleEntryForWindow(win)
          : null;
        if (active && active.visible) {
          const hasClip = typeof hubUtils.getHubClipView === 'function' && Boolean(hubUtils.getHubClipView(win));
          const revealed = hasClip && typeof wcvRegistry.isClipEntryRevealed === 'function'
            ? wcvRegistry.isClipEntryRevealed(active)
            : true;
          const b = active.htmlFullscreen && typeof wcvRegistry.resolveFullscreenBounds === 'function'
            ? wcvRegistry.resolveFullscreenBounds(active)
            : active.boundsDip;
          if (revealed && b && b.width > 0 && b.height > 0) {
            const zoom = (typeof hwc.getZoomFactor === 'function' ? hwc.getZoomFactor() : 1) || 1;
            const x1 = Math.round(b.x / zoom);
            const y1 = Math.round(b.y / zoom);
            const x2 = Math.round((b.x + b.width) / zoom);
            const y2 = Math.round((b.y + b.height) / zoom);
            if (x2 > x1 && y2 > y1) {
              rect = { x1, y1, x2, y2 };
            }
          }
        }

        const sig = rect ? (rect.x1 + ',' + rect.y1 + ',' + rect.x2 + ',' + rect.y2) : 'none';
        if (!force && lastHoleSigByWc.get(hwc.id) === sig) return;
        lastHoleSigByWc.set(hwc.id, sig);

        const js = rect
          ? "(function(){var r=document.documentElement;if(!r)return;r.style.setProperty('--agy-hole-x1','" + rect.x1 + "px');r.style.setProperty('--agy-hole-y1','" + rect.y1 + "px');r.style.setProperty('--agy-hole-x2','" + rect.x2 + "px');r.style.setProperty('--agy-hole-y2','" + rect.y2 + "px');r.setAttribute('data-agy-browser-hole','1');})()"
          : "(function(){var r=document.documentElement;if(!r)return;r.removeAttribute('data-agy-browser-hole');r.style.removeProperty('--agy-hole-x1');r.style.removeProperty('--agy-hole-y1');r.style.removeProperty('--agy-hole-x2');r.style.removeProperty('--agy-hole-y2');})()";
        hwc.executeJavaScript(js, false).catch(() => {});
      } catch (_) {}
    }

    function syncAllBrowserHoles(force) {
      try {
        if (!hubUtils || typeof hubUtils.getHubWindows !== 'function') return;
        const wins = hubUtils.getHubWindows() || [];
        for (const win of wins) {
          syncBrowserHoleForWindow(win, force);
        }
      } catch (_) {}
    }

    function installBrowserHoleHook() {
      if (browserHoleHooked || !wcvRegistry) return;
      browserHoleHooked = true;
      try {
        if (typeof wcvRegistry.syncWindowClipAndEntryBounds === 'function') {
          const origSync = wcvRegistry.syncWindowClipAndEntryBounds.bind(wcvRegistry);
          wcvRegistry.syncWindowClipAndEntryBounds = function patchedSyncWindowClipAndEntryBounds(win, bypass) {
            const res = origSync(win, bypass);
            syncBrowserHoleForWindow(win, false);
            return res;
          };
        }
      } catch (_) {}
      try {
        if (typeof wcvRegistry.onClipVisibilityChanged === 'function') {
          wcvRegistry.onClipVisibilityChanged((win) => {
            syncBrowserHoleForWindow(win, false);
          });
        }
      } catch (_) {}
    }

    function readTextSafe(filePath) {
      try {
        if (fs.existsSync(filePath)) return fs.readFileSync(filePath, 'utf8');
      } catch (_) {}
      return '';
    }

    function readJsonSafe(filePath, fallback) {
      try {
        if (fs.existsSync(filePath)) return JSON.parse(fs.readFileSync(filePath, 'utf8'));
      } catch (_) {}
      return fallback;
    }

    function getHubWebContentsIds() {
      const ids = new Set();
      try {
        if (hubUtils && typeof hubUtils.getHubWindows === 'function') {
          const wins = hubUtils.getHubWindows() || [];
          for (const win of wins) {
            if (!win || win.isDestroyed()) continue;
            if (typeof hubUtils.getHubWebContents === 'function') {
              const hwc = hubUtils.getHubWebContents(win);
              if (hwc && !hwc.isDestroyed()) ids.add(hwc.id);
            } else if (win.webContents && !win.webContents.isDestroyed()) {
              ids.add(win.webContents.id);
            }
          }
        }
      } catch (_) {}
      return ids;
    }

    function isTargetHubContents(wc) {
      if (!wc || wc.isDestroyed()) return false;
      try {
        const type = typeof wc.getType === 'function' ? wc.getType() : '';
        if (type === 'webview' || type === 'remote' || type === 'backgroundPage') return false;
        const url = typeof wc.getURL === 'function' ? wc.getURL() : '';
        if (!url) return false;
        if (
          url.startsWith('devtools://') ||
          url.startsWith('chrome-devtools://') ||
          url.startsWith('about:') ||
          url.startsWith('data:') ||
          url.startsWith('https://agy-loading.invalid') ||
          url.includes(':47921')
        ) {
          return false;
        }
        const hubIds = getHubWebContentsIds();
        if (hubIds.size > 0) {
          return hubIds.has(wc.id);
        }
        return (
          url.startsWith('http://127.0.0.1') ||
          url.startsWith('http://localhost') ||
          url.startsWith('https://127.0.0.1') ||
          url.startsWith('https://localhost') ||
          url.startsWith('app://') ||
          url.startsWith('antigravity://')
        );
      } catch (_) {}
      return false;
    }

    function buildTokenBridgeScript(cfg, shouldScanVars) {
      const enabled = cfg && cfg.enabled !== false;
      const payload = JSON.stringify({ enabled, scanVars: Boolean(shouldScanVars) });
      return \`(function(){
        try {
          var cfg = \${payload};
          // Remove any leftover HUD from earlier builds
          if (window.__agyFpsRaf) {
            try { cancelAnimationFrame(window.__agyFpsRaf); } catch (e) {}
            window.__agyFpsRaf = null;
          }
          var oldHud = document.getElementById('agy-theme-studio-fps-hud');
          if (oldHud) oldHud.remove();

          function clearTags() {
            document.querySelectorAll('[data-agy-ts]').forEach(function(el) {
              el.removeAttribute('data-agy-ts');
            });
            document.querySelectorAll('[data-agy-ts-clear]').forEach(function(el) {
              el.removeAttribute('data-agy-ts-clear');
              el.style.removeProperty('background-color');
            });
          }

          // Clean up any legacy v1.1 heavy MutationObserver if still attached
          if (window.__agyTsObserver) {
            try { window.__agyTsObserver.disconnect(); } catch (e) {}
            window.__agyTsObserver = null;
          }

          if (!cfg.enabled) {
            clearTags();
            document.documentElement.removeAttribute('data-agy-theme-studio');
            return null;
          }

          document.documentElement.setAttribute('data-agy-theme-studio', 'active');

          // 1. Lightweight shallow surface tagger (max depth 5, batched read -> write, zero reflow thrashing!)
          function isOpaqueColor(str) {
            if (!str || str === 'transparent' || str === 'rgba(0, 0, 0, 0)') return false;
            var m = str.match(/rgba?\\\\(([^)]+)\\\\)/);
            if (!m) return false;
            var parts = m[1].split(',');
            if (parts.length === 4 && parseFloat(parts[3]) < 0.85) return false;
            return true;
          }

          function tagLayoutSurfaces() {
            var root = document.getElementById('root') || document.body;
            if (!root) return;
            var vw = window.innerWidth || 1200;
            var vh = window.innerHeight || 800;

            var writes = [];

            // Composer detection (walk up max 5 parents from textarea/contenteditable)
            var inputEl = document.querySelector('textarea, [contenteditable="true"]');
            var composerEl = null;
            if (inputEl) {
              var cur = inputEl.parentElement;
              if (cur && cur !== document.body) {
                writes.push({ el: cur, attr: 'data-agy-ts', val: 'composer-inner' });
              }
              for (var step = 0; step < 5 && cur && cur !== document.body; step++) {
                var r = cur.getBoundingClientRect();
                if (r.width >= 260 && r.width <= vw * 0.88 && r.height >= 48 && r.height <= 360) {
                  var cs = getComputedStyle(cur);
                  var rad = parseFloat(cs.borderRadius) || 0;
                  if (rad >= 8 || cs.borderTopWidth !== '0px' || isOpaqueColor(cs.backgroundColor)) {
                    composerEl = cur;
                  }
                }
                cur = cur.parentElement;
              }
              if (composerEl) {
                writes.push({ el: composerEl, attr: 'data-agy-ts', val: 'composer' });
                if (composerEl.parentElement && composerEl.parentElement !== root) {
                  writes.push({ el: composerEl.parentElement, attr: 'data-agy-ts', val: 'composer-dock' });
                }
              }
            }

            // Shallow BFS over top-level layout nodes ONLY (max depth 5, max 80 nodes!)
            var queue = [{ node: root, depth: 0 }];
            var visited = 0;
            while (queue.length > 0 && visited < 80) {
              var item = queue.shift();
              var el = item.node;
              var depth = item.depth;
              if (!el || el.nodeType !== 1) continue;

              if (depth > 0 && el !== composerEl) {
                var tag = el.tagName;
                if (tag === 'DIV' || tag === 'MAIN' || tag === 'ASIDE' || tag === 'HEADER' || tag === 'SECTION') {
                  visited++;
                  var rect = el.getBoundingClientRect();
                  if (rect.width >= 140 && rect.height >= 24) {
                    var style = getComputedStyle(el);
                    var opaque = isOpaqueColor(style.backgroundColor);

                    if (rect.top <= 42 && rect.height >= 24 && rect.height <= 74 && rect.width >= vw * 0.55) {
                      if (opaque || tag === 'HEADER') {
                        writes.push({ el: el, attr: 'data-agy-ts', val: 'topbar' });
                      }
                    } else if (rect.left <= 12 && rect.width >= 165 && rect.width <= 420 && rect.height >= vh * 0.55) {
                      if (opaque || tag === 'ASIDE') {
                        writes.push({ el: el, attr: 'data-agy-ts', val: 'sidebar' });
                      }
                    } else if (rect.width >= vw * 0.45 && rect.height >= vh * 0.5) {
                      if (opaque) {
                        if (rect.left >= 120) {
                          writes.push({ el: el, attr: 'data-agy-ts', val: 'canvas' });
                        } else {
                          writes.push({ el: el, clearBg: true });
                        }
                      }
                    }
                  }
                }
              }

              if (depth < 5 && el.children) {
                var maxChildren = Math.min(el.children.length, 12);
                for (var c = 0; c < maxChildren; c++) {
                  var ch = el.children[c];
                  if (ch !== composerEl) {
                    queue.push({ node: ch, depth: depth + 1 });
                  }
                }
              }
            }

            // Apply all writes in one single batch (zero forced reflows!)
            for (var w = 0; w < writes.length; w++) {
              var op = writes[w];
              if (op.clearBg) {
                op.el.setAttribute('data-agy-ts-clear', '1');
                op.el.style.setProperty('background-color', 'transparent', 'important');
              } else {
                op.el.setAttribute(op.attr, op.val);
              }
            }
          }

          tagLayoutSurfaces();

          // Re-tag ONLY on window resize or sidebar click (NEVER on chat streaming!)
          if (!window.__agyTsListenersBound) {
            window.__agyTsListenersBound = true;
            var retagTimer = null;
            var scheduleRetag = function(delay) {
              if (retagTimer) clearTimeout(retagTimer);
              retagTimer = setTimeout(function() {
                retagTimer = null;
                if (document.documentElement.getAttribute('data-agy-theme-studio') === 'active') {
                  tagLayoutSurfaces();
                }
              }, delay);
            };
            window.addEventListener('resize', function() { scheduleRetag(350); }, { passive: true });
            document.addEventListener('click', function(ev) {
              if (ev.target && ev.target.closest && ev.target.closest('aside, [data-agy-ts="sidebar"]')) {
                scheduleRetag(260);
              }
            }, { passive: true });
            setTimeout(function() { scheduleRetag(100); }, 900);
          }

          if (!cfg.scanVars) return null;

          // One-time CSS token discovery per page load
          var found = [];
          var seen = Object.create(null);
          for (var i = 0; i < document.styleSheets.length; i++) {
            var sheet = document.styleSheets[i];
            var rules;
            try { rules = sheet.cssRules; } catch (e) { continue; }
            if (!rules) continue;
            for (var j = 0; j < rules.length; j++) {
              var rule = rules[j];
              if (!rule || !rule.style) continue;
              for (var k = 0; k < rule.style.length; k++) {
                var prop = rule.style[k];
                if (!prop || prop.indexOf('--') !== 0 || prop.indexOf('--agy-ts-') === 0 || seen[prop]) continue;
                seen[prop] = true;
                found.push({ name: prop, value: rule.style.getPropertyValue(prop).trim() });
              }
            }
          }
          return found.slice(0, 250);
        } catch (err) {
          return null;
        }
      })()\`;
    }

    async function applyToContents(wc, forceScanVars) {
      if (!isTargetHubContents(wc)) return;
      const record = trackedContents.get(wc.id) || { wc, cssKey: null, varsScanned: false };
      trackedContents.set(wc.id, record);

      const cfg = readJsonSafe(WINDOW_CFG_PATH, { enabled: true });
      const css = cfg.enabled === false ? '' : readTextSafe(CSS_PATH);

      try {
        if (record.cssKey) {
          await wc.removeInsertedCSS(record.cssKey).catch(() => {});
          record.cssKey = null;
        }
        if (css && css.trim().length > 0) {
          record.cssKey = await wc.insertCSS(css, { cssOrigin: 'user' });
        }
      } catch (_) {}

      const needScan = Boolean(forceScanVars || !record.varsScanned);
      try {
        const discovered = await wc.executeJavaScript(buildTokenBridgeScript(cfg, needScan), false);
        if (needScan && Array.isArray(discovered) && discovered.length > 0) {
          record.varsScanned = true;
          try {
            fs.mkdirSync(THEME_DIR, { recursive: true });
            fs.writeFileSync(DETECTED_VARS_PATH, JSON.stringify({
              updatedAt: new Date().toISOString(),
              count: discovered.length,
              vars: discovered,
            }, null, 2), 'utf8');
          } catch (_) {}
        }
      } catch (_) {}
    }

    function applyWindowSettings() {
      const cfg = readJsonSafe(WINDOW_CFG_PATH, { enabled: true });
      const enabled = cfg.enabled !== false;
      const opacityPct = enabled ? Math.max(60, Math.min(100, Number(cfg.opacity ?? 100))) : 100;
      const material = enabled && typeof cfg.material === 'string' ? cfg.material : 'none';
      const bgHex = enabled && typeof cfg.bgPrimary === 'string' ? cfg.bgPrimary : '#0b0b0c';

      let windows = [];
      try {
        windows = BrowserWindow.getAllWindows();
      } catch (_) {}

      for (const win of windows) {
        if (!win || win.isDestroyed()) continue;
        try {
          if (typeof win.setOpacity === 'function') {
            win.setOpacity(opacityPct / 100);
          }
        } catch (_) {}
        try {
          if (process.platform === 'win32' && typeof win.setBackgroundMaterial === 'function') {
            if (['none', 'mica', 'acrylic', 'tabbed'].includes(material)) {
              win.setBackgroundMaterial(material);
            }
          }
        } catch (_) {}
        try {
          if (material === 'none' && typeof win.setBackgroundColor === 'function') {
            win.setBackgroundColor(bgHex);
          }
        } catch (_) {}
      }
    }

    function refreshAll() {
      installBrowserHoleHook();
      applyWindowSettings();
      for (const [id, rec] of trackedContents.entries()) {
        if (!rec.wc || rec.wc.isDestroyed() || !isTargetHubContents(rec.wc)) {
          trackedContents.delete(id);
          lastHoleSigByWc.delete(id);
          continue;
        }
        void applyToContents(rec.wc, false);
      }
      try {
        const allWc = electron.webContents.getAllWebContents();
        for (const wc of allWc) {
          if (!trackedContents.has(wc.id) && isTargetHubContents(wc)) {
            void applyToContents(wc, true);
          }
        }
      } catch (_) {}
      syncAllBrowserHoles(true);
    }

    function scheduleRefresh() {
      if (debounceTimer) clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        debounceTimer = null;
        refreshAll();
      }, 80);
    }

    function startWatcher() {
      try {
        fs.mkdirSync(THEME_DIR, { recursive: true });
        fs.watch(THEME_DIR, { persistent: false }, (_event, filename) => {
          if (!filename || filename === 'theme.css' || filename === 'window.json') {
            scheduleRefresh();
          }
        });
        watcherActive = true;
      } catch (_) {}

      if (!watcherActive) {
        setInterval(() => {
          try {
            let sig = '';
            if (fs.existsSync(CSS_PATH)) sig += fs.statSync(CSS_PATH).mtimeMs + ':';
            if (fs.existsSync(WINDOW_CFG_PATH)) sig += fs.statSync(WINDOW_CFG_PATH).mtimeMs;
            if (sig && sig !== lastMtimeSignature) {
              lastMtimeSignature = sig;
              scheduleRefresh();
            }
          } catch (_) {}
        }, 3000).unref();
      }
    }

    app.on('web-contents-created', (_event, wc) => {
      try {
        wc.on('dom-ready', () => {
          if (isTargetHubContents(wc)) {
            lastHoleSigByWc.delete(wc.id);
            void applyToContents(wc, true);
            applyWindowSettings();
            syncAllBrowserHoles(true);
          }
        });
        wc.on('destroyed', () => {
          trackedContents.delete(wc.id);
          lastHoleSigByWc.delete(wc.id);
        });
      } catch (_) {}
    });

    app.whenReady().then(() => {
      installBrowserHoleHook();
      startWatcher();
      setTimeout(refreshAll, 700);
    }).catch(() => {});
  } catch (err) {
    try { console.error('[AntigravityThemeStudio] Init error:', err); } catch (_) {}
  }
})();
`;
}

module.exports = {
  buildInjectorSource,
};
