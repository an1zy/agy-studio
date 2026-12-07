'use strict';

const fs = require('fs');
const path = require('path');

function hexToRgb(hex) {
  const clean = String(hex || '#000000').replace('#', '').trim();
  const full = clean.length === 3
    ? clean.split('').map((c) => c + c).join('')
    : clean.padEnd(6, '0').slice(0, 6);
  const num = parseInt(full, 16);
  if (Number.isNaN(num)) return { r: 16, g: 16, b: 20 };
  return {
    r: (num >> 16) & 255,
    g: (num >> 8) & 255,
    b: num & 255,
  };
}

function rgba(hex, alpha01) {
  const { r, g, b } = hexToRgb(hex);
  const a = Math.max(0, Math.min(1, Number(alpha01)));
  return `rgba(${r}, ${g}, ${b}, ${a.toFixed(3)})`;
}

function clamp(n, min, max, fallback) {
  const v = Number(n);
  if (Number.isNaN(v)) return fallback;
  return Math.max(min, Math.min(max, v));
}

function guessMime(filename) {
  const ext = path.extname(filename || '').toLowerCase();
  switch (ext) {
    case '.png': return 'image/png';
    case '.jpg':
    case '.jpeg': return 'image/jpeg';
    case '.webp': return 'image/webp';
    case '.gif': return 'image/gif';
    case '.svg': return 'image/svg+xml';
    case '.avif': return 'image/avif';
    default: return 'image/png';
  }
}

function guessFontFormat(filename) {
  const ext = path.extname(filename || '').toLowerCase();
  switch (ext) {
    case '.woff2': return { mime: 'font/woff2', format: 'woff2' };
    case '.woff': return { mime: 'font/woff', format: 'woff' };
    case '.otf': return { mime: 'font/otf', format: 'opentype' };
    case '.ttf':
    default:
      return { mime: 'font/ttf', format: 'truetype' };
  }
}

function loadWallpaperDataUri(wallpapersDir, filename) {
  if (!filename || !wallpapersDir) return '';
  const safeName = path.basename(filename);
  const fullPath = path.join(wallpapersDir, safeName);
  if (!fs.existsSync(fullPath)) return '';
  const stat = fs.statSync(fullPath);
  if (stat.size > 25 * 1024 * 1024) return '';
  const data = fs.readFileSync(fullPath);
  return `data:${guessMime(safeName)};base64,${data.toString('base64')}`;
}

function buildCustomFontFace(fontsDir, filename, familyName) {
  if (!filename || !fontsDir) return '';
  const safeName = path.basename(filename);
  const fullPath = path.join(fontsDir, safeName);
  if (!fs.existsSync(fullPath)) return '';
  const stat = fs.statSync(fullPath);
  if (stat.size > 15 * 1024 * 1024) return '';
  const { mime, format } = guessFontFormat(safeName);
  const b64 = fs.readFileSync(fullPath).toString('base64');
  return [
    '@font-face {',
    `  font-family: "${familyName}";`,
    `  src: url("data:${mime};base64,${b64}") format("${format}");`,
    '  font-weight: 100 900;',
    '  font-style: normal;',
    '  font-display: swap;',
    '}',
  ].join('\n');
}

function resolveFontStack(value, customFamilyName, fallbackStack) {
  if (!value || value === 'default') return '';
  if (value.startsWith('custom:')) {
    return `"${customFamilyName}", ${fallbackStack}`;
  }
  switch (value) {
    case 'segoe':
      return '"Segoe UI Variable", "Segoe UI", system-ui, sans-serif';
    case 'bahnschrift':
      return '"Bahnschrift", "Segoe UI", sans-serif';
    case 'consolas':
      return '"Consolas", "Cascadia Mono", monospace';
    case 'cascadia':
      return '"Cascadia Code", "Cascadia Mono", "Consolas", monospace';
    case 'jetbrains':
      return '"JetBrains Mono", "Cascadia Code", "Consolas", monospace';
    case 'fira':
      return '"Fira Code", "Cascadia Code", "Consolas", monospace';
    case 'inter':
      return '"Inter", "Segoe UI Variable", "Segoe UI", sans-serif';
    case 'space':
      return '"Space Grotesk", "Bahnschrift", "Segoe UI", sans-serif';
    case 'georgia':
      return '"Georgia", "Cambria", serif';
    case 'trebuchet':
      return '"Trebuchet MS", "Segoe UI", sans-serif';
    default: {
      const cleanName = value.replace(/^system:/, '').replace(/["\\;{}]/g, '').trim();
      if (!cleanName) return '';
      return `"${cleanName}", ${fallbackStack}`;
    }
  }
}

/**
 * Generates surface CSS declarations for each of the 6 physical glass styles:
 * - 'tg-vault': Frosted diagonal specular gradient (tg.vault / tg.bridge signature)
 * - 'liquid':   Apple / GlassWall liquid glass (ultra clear, high saturate, bright rim)
 * - 'tinted':   Tinted frosted acrylic
 * - 'crystal':  Razor-clear minimal glass with sharp bright edges
 * - 'neon':     Dark translucent glass with accent rim glow
 * - 'matte':    Deep soft milky frost
 */
function buildSurfaceStyle({
  glassOn,
  style,
  baseHex,
  opacity01,
  blurPx,
  satPct,
  borderHex,
  borderAlpha,
  accentHex,
  specularOn,
  shadowDepth = 'card',
  glowStr = 0,
}) {
  if (!glassOn) {
    return [
      `  background: ${rgba(baseHex, Math.max(0.88, opacity01))} !important;`,
      `  border-color: ${rgba(borderHex, borderAlpha)} !important;`,
      '  backdrop-filter: none !important;',
      '  -webkit-backdrop-filter: none !important;',
    ].join('\n');
  }

  const dropShadow = shadowDepth === 'popup'
    ? '0 22px 56px rgba(0, 0, 0, 0.62)'
    : shadowDepth === 'sidebar'
      ? 'none'
      : '0 14px 38px rgba(0, 0, 0, 0.46)';

  const effectiveSat = style === 'liquid'
    ? Math.max(180, satPct)
    : style === 'matte'
      ? Math.min(130, satPct)
      : satPct;

  const effectiveBlur = style === 'crystal'
    ? Math.round(blurPx * 0.65)
    : style === 'matte'
      ? Math.round(blurPx * 1.25)
      : blurPx;

  let bgDecl = `  background-color: ${rgba(baseHex, opacity01)} !important;`;
  let insetHighlight = specularOn
    ? `inset 0 1px 0 rgba(255, 255, 255, 0.14), inset 0 -1px 0 rgba(255, 255, 255, 0.03)`
    : `inset 0 0 0 1px ${rgba(borderHex, borderAlpha * 0.35)}`;
  let extraGlow = glowStr > 0.02
    ? `, 0 0 ${Math.round(30 * glowStr + 8)}px ${rgba(accentHex, glowStr * 0.34)}`
    : '';

  if (style === 'tg-vault') {
    bgDecl = [
      `  background-color: ${rgba(baseHex, opacity01)} !important;`,
      `  background-image: linear-gradient(165deg, rgba(255, 255, 255, ${(0.075 + borderAlpha * 0.12).toFixed(3)}) 0%, rgba(255, 255, 255, 0.014) 100%) !important;`,
    ].join('\n');
    insetHighlight = `inset 0 1px 0 rgba(255, 255, 255, 0.16), inset 0 -1px 0 rgba(255, 255, 255, 0.028)`;
  } else if (style === 'liquid') {
    bgDecl = [
      `  background-color: ${rgba(baseHex, Math.max(0.06, opacity01 * 0.72))} !important;`,
      `  background-image: linear-gradient(150deg, rgba(255, 255, 255, 0.16) 0%, rgba(255, 255, 255, 0.03) 48%, rgba(255, 255, 255, 0.09) 100%) !important;`,
    ].join('\n');
    insetHighlight = `inset 0 1.5px 0 rgba(255, 255, 255, 0.30), inset 0 -1px 0 rgba(255, 255, 255, 0.08), inset 1px 0 0 rgba(255, 255, 255, 0.12)`;
  } else if (style === 'crystal') {
    bgDecl = [
      `  background-color: ${rgba(baseHex, Math.max(0.05, opacity01 * 0.62))} !important;`,
      `  background-image: linear-gradient(180deg, rgba(255, 255, 255, 0.09) 0%, rgba(255, 255, 255, 0.01) 100%) !important;`,
    ].join('\n');
    insetHighlight = `inset 0 1px 0 rgba(255, 255, 255, 0.26), inset 0 0 0 1px ${rgba(borderHex, Math.min(0.45, borderAlpha + 0.12))}`;
  } else if (style === 'neon') {
    bgDecl = [
      `  background-color: ${rgba(baseHex, opacity01)} !important;`,
      `  background-image: linear-gradient(160deg, ${rgba(accentHex, 0.12)} 0%, rgba(0, 0, 0, 0.08) 100%) !important;`,
    ].join('\n');
    insetHighlight = `inset 0 1px 0 ${rgba(accentHex, 0.34)}, inset 0 0 16px ${rgba(accentHex, 0.08)}`;
    extraGlow = `, 0 0 ${Math.round(26 * Math.max(0.35, glowStr) + 10)}px ${rgba(accentHex, Math.max(0.22, glowStr * 0.45))}`;
  } else if (style === 'matte') {
    bgDecl = [
      `  background-color: ${rgba(baseHex, Math.min(0.82, opacity01 + 0.08))} !important;`,
      `  background-image: linear-gradient(180deg, rgba(255, 255, 255, 0.04) 0%, rgba(0, 0, 0, 0.06) 100%) !important;`,
    ].join('\n');
    insetHighlight = `inset 0 1px 0 rgba(255, 255, 255, 0.08)`;
  }

  const shadowVal = dropShadow === 'none'
    ? `${insetHighlight}${extraGlow}`
    : `${insetHighlight}, ${dropShadow}${extraGlow}`;

  return [
    bgDecl,
    `  backdrop-filter: blur(${effectiveBlur}px) saturate(${effectiveSat}%) !important;`,
    `  -webkit-backdrop-filter: blur(${effectiveBlur}px) saturate(${effectiveSat}%) !important;`,
    `  box-shadow: ${shadowVal} !important;`,
  ].join('\n');
}

/**
 * Compile a theme JSON object into a complete, per-surface Antigravity CSS stylesheet.
 */
function generateThemeCss(theme, options = {}) {
  if (!theme || theme.enabled === false) {
    return '/* Antigravity Theme Studio: Theme disabled */\n';
  }

  const c = theme.colors || {};
  const g = theme.glass || {};
  const s = theme.surfaces || {};
  const bg = theme.background || {};
  const w = theme.window || {};
  const l = theme.layout || {};

  const bgPrimary = c.bgPrimary || '#070708';
  const bgSecondary = c.bgSecondary || '#0d0d10';
  const surface = c.surface || '#141418';
  const surfaceElevated = c.surfaceElevated || '#1a1a20';
  const accent = c.accent || '#fafafa';
  const accentSecondary = c.accentSecondary || '#6ee7b7';
  const textPrimary = c.textPrimary || '#fafafa';
  const textMuted = c.textMuted || '#84848c';
  const borderColor = c.border || '#ffffff';
  const fullTint = clamp(c.fullTintIntensity, 0, 100, 14) / 100;

  const glassOn = g.enabled !== false;
  const glassStyle = ['tg-vault', 'liquid', 'tinted', 'crystal', 'neon', 'matte'].includes(g.style)
    ? g.style
    : 'tg-vault';
  // Cap effective backdrop-filter blur to <=24px internally so GPU stays locked at 160+ FPS even if slider is maxed
  const optBlur = (v) => (glassOn ? Math.min(24, v) : 0);
  const globalBlur = optBlur(clamp(g.blur, 0, 48, 24));
  const satPct = glassOn ? clamp(g.saturation, 100, 240, 150) : 100;
  const borderAlpha = clamp(g.borderOpacity, 0, 80, 16) / 100;
  const glowStrength = clamp(g.glowStrength, 0, 100, 24) / 100;
  const specularOn = g.specularHighlight !== false && glassOn;
  const composerGlowOn = g.composerGlow !== false;
  const grainOn = g.grain === true;
  const dotGridOn = g.dotGrid === true;

  const sidebarAlpha = clamp(s.sidebarOpacity, 4, 98, clamp(g.panelOpacity, 8, 98, 36)) / 100;
  const sidebarBlur = optBlur(clamp(s.sidebarBlur, 0, 48, globalBlur));

  const topbarAlpha = clamp(s.topbarOpacity, 4, 98, clamp(g.panelOpacity, 8, 98, 42)) / 100;
  const topbarBlur = optBlur(clamp(s.topbarBlur, 0, 48, Math.max(8, globalBlur - 4)));

  const composerAlpha = clamp(s.composerOpacity, 4, 98, clamp(g.cardOpacity, 8, 98, 34)) / 100;
  const composerBlur = optBlur(clamp(s.composerBlur, 0, 48, globalBlur));

  const popoverAlpha = clamp(s.popoverOpacity, 4, 98, 24) / 100;
  const popoverBlur = optBlur(clamp(s.popoverBlur, 0, 48, Math.max(16, globalBlur + 2)));
  const popoverBorderAlpha = clamp(s.popoverBorderOpacity, 0, 80, Math.min(60, Math.round(borderAlpha * 130))) / 100;

  const codeAlpha = clamp(s.codeOpacity, 6, 98, 44) / 100;

  const bgMode = bg.mode || 'mesh';
  const mesh1 = bg.meshColor1 || '#23232b';
  const mesh2 = bg.meshColor2 || '#0b0b0f';
  const mesh3 = bg.meshColor3 || '#182420';
  const imgOpacity = clamp(bg.imageOpacity, 5, 100, 82) / 100;
  const imgBlur = clamp(bg.imageBlur, 0, 40, 5);
  const darkenAlpha = clamp(bg.darkenOverlay, 0, 92, 38) / 100;
  const vignetteAlpha = clamp(bg.vignette, 0, 95, 42) / 100;
  const fit = ['cover', 'contain', 'repeat'].includes(bg.fit) ? bg.fit : 'cover';
  const animateMesh = bg.animateMesh !== false && bgMode === 'mesh';
  const hasNativeMaterial = bgMode !== 'image' && w.material && w.material !== 'none';

  const radiusPx = clamp(l.radius, 0, 28, 14);
  const radiusSm = Math.max(4, Math.round(radiusPx * 0.6));
  const sidebarWidth = clamp(l.sidebarWidth, 0, 420, 0);

  // Fonts
  const uiFontVal = l.fontFamily || 'default';
  const monoFontVal = l.monoFont || 'default';
  const fontFaceBlocks = [];

  if (uiFontVal.startsWith('custom:')) {
    const fn = uiFontVal.slice('custom:'.length);
    const block = options.uiFontFace || buildCustomFontFace(options.fontsDir, fn, 'AgyCustomUI');
    if (block) fontFaceBlocks.push(block);
  }
  if (monoFontVal.startsWith('custom:')) {
    const fn = monoFontVal.slice('custom:'.length);
    const block = options.monoFontFace || buildCustomFontFace(options.fontsDir, fn, 'AgyCustomMono');
    if (block) fontFaceBlocks.push(block);
  }

  const uiFontStack = resolveFontStack(uiFontVal, 'AgyCustomUI', '"Segoe UI Variable", "Segoe UI", system-ui, sans-serif');
  const monoFontStack = resolveFontStack(monoFontVal, 'AgyCustomMono', '"Cascadia Mono", "Consolas", monospace');

  let wallpaperUri = '';
  if (bgMode === 'image' && bg.imageFile) {
    wallpaperUri = options.wallpaperDataUri || loadWallpaperDataUri(options.wallpapersDir, bg.imageFile);
  }

  let backdropLayerCss = '';
  if (hasNativeMaterial && bgMode === 'solid') {
    backdropLayerCss = `background: ${rgba(bgPrimary, Math.max(0.14, darkenAlpha * 0.6))} !important;`;
  } else if (bgMode === 'image' && wallpaperUri) {
    const bgSize = fit === 'repeat' ? 'auto' : fit;
    const bgRepeat = fit === 'repeat' ? 'repeat' : 'no-repeat';
    const blurPad = imgBlur > 0 ? Math.min(48, Math.ceil(imgBlur * 2.2)) : 0;
    backdropLayerCss = `
      --agy-bg-pad: ${blurPad}px;
      inset: ${blurPad > 0 ? `-${blurPad}px` : '0'} !important;
      background-color: ${bgPrimary} !important;
      background-image: url("${wallpaperUri}") !important;
      background-size: ${bgSize} !important;
      background-position: center center !important;
      background-repeat: ${bgRepeat} !important;
      opacity: ${imgOpacity.toFixed(3)} !important;
      filter: ${imgBlur > 0 ? `blur(${imgBlur}px) ` : ''}saturate(${Math.round(100 + fullTint * 35)}%) !important;
      transform: translate3d(0, 0, 0) !important;
      will-change: transform !important;
      contain: strict !important;
    `;
  } else if (bgMode === 'mesh') {
    backdropLayerCss = `
      background-color: ${bgPrimary} !important;
      background-image:
        radial-gradient(ellipse 68% 58% at 14% 16%, ${rgba(mesh1, 0.9)} 0%, transparent 64%),
        radial-gradient(ellipse 62% 54% at 88% 24%, ${rgba(mesh3, 0.82)} 0%, transparent 62%),
        radial-gradient(ellipse 75% 65% at 54% 94%, ${rgba(mesh2, 0.94)} 0%, transparent 70%),
        linear-gradient(155deg, ${bgPrimary} 0%, ${bgSecondary} 55%, ${bgPrimary} 100%) !important;
      background-size: 140% 140% !important;
      transform: translate3d(0, 0, 0) !important;
      contain: strict !important;
      ${animateMesh ? 'animation: agyThemeMeshDrift 26s ease-in-out infinite alternate !important;' : ''}
    `;
  } else {
    backdropLayerCss = `
      background: linear-gradient(160deg, ${bgPrimary} 0%, ${bgSecondary} 100%) !important;
      contain: strict !important;
    `;
  }

  // Atmospheric overlay + optional dot grid + optional physical film grain
  const overlayBgParts = [
    `radial-gradient(ellipse at center, ${rgba(bgPrimary, darkenAlpha * 0.42)} 0%, ${rgba(bgPrimary, Math.min(0.9, darkenAlpha + vignetteAlpha * 0.52))} 100%)`,
  ];
  const overlaySizes = ['100% 100%'];
  if (dotGridOn) {
    overlayBgParts.push('radial-gradient(rgba(255, 255, 255, 0.055) 1px, transparent 1px)');
    overlaySizes.push('24px 24px');
  }
  if (grainOn) {
    overlayBgParts.push('url("data:image/svg+xml,%3Csvg viewBox=\'0 0 200 200\' xmlns=\'http://www.w3.org/2000/svg\'%3E%3Cfilter id=\'n\'%3E%3CfeTurbulence type=\'fractalNoise\' baseFrequency=\'0.85\' numOctaves=\'3\' stitchTiles=\'stitch\'/%3E%3C/filter%3E%3Crect width=\'100%25\' height=\'100%25\' filter=\'url(%23n)\' opacity=\'0.032\'/%3E%3C/svg%3E")');
    overlaySizes.push('220px 220px');
  }

  const canvasAlpha = hasNativeMaterial
    ? 0.08
    : bgMode === 'image'
      ? Math.max(0.04, Math.min(0.42, darkenAlpha * 0.36))
      : Math.max(0.06, Math.min(0.4, darkenAlpha * 0.34));

  const sidebarSurfaceCss = buildSurfaceStyle({
    glassOn,
    style: glassStyle,
    baseHex: surface,
    opacity01: sidebarAlpha,
    blurPx: sidebarBlur,
    satPct,
    borderHex: borderColor,
    borderAlpha,
    accentHex: accent,
    specularOn,
    shadowDepth: 'sidebar',
    glowStr: 0,
  });

  const topbarSurfaceCss = buildSurfaceStyle({
    glassOn,
    style: glassStyle,
    baseHex: bgSecondary,
    opacity01: topbarAlpha,
    blurPx: topbarBlur,
    satPct,
    borderHex: borderColor,
    borderAlpha,
    accentHex: accent,
    specularOn,
    shadowDepth: 'sidebar',
    glowStr: 0,
  });

  const composerSurfaceCss = buildSurfaceStyle({
    glassOn,
    style: glassStyle,
    baseHex: surfaceElevated,
    opacity01: composerAlpha,
    blurPx: composerBlur,
    satPct,
    borderHex: borderColor,
    borderAlpha: Math.min(0.75, borderAlpha * 1.4),
    accentHex: accent,
    specularOn,
    shadowDepth: 'card',
    glowStr: composerGlowOn ? glowStrength : 0,
  });

  const popoverSurfaceCss = buildSurfaceStyle({
    glassOn,
    style: glassStyle,
    baseHex: surfaceElevated,
    opacity01: popoverAlpha,
    blurPx: popoverBlur,
    satPct: Math.min(240, satPct + 15),
    borderHex: borderColor,
    borderAlpha: popoverBorderAlpha,
    accentHex: accent,
    specularOn: true,
    shadowDepth: 'popup',
    glowStr: glassStyle === 'neon' ? Math.max(0.35, glowStrength) : glowStrength * 0.45,
  });

  // Code blocks scroll inside the chat — avoid expensive per-block backdrop-filter blur during scroll!
  const codeSurfaceCss = [
    `  background-color: ${rgba(bgPrimary, Math.min(0.85, codeAlpha + 0.14))} !important;`,
    '  backdrop-filter: none !important;',
    '  -webkit-backdrop-filter: none !important;',
  ].join('\n');

  const accentRgb = hexToRgb(accent);
  const surfaceRgb = hexToRgb(surface);
  const bgRgb = hexToRgb(bgPrimary);
  const isLightAccent = (accentRgb.r * 0.299 + accentRgb.g * 0.587 + accentRgb.b * 0.114) > 160;
  const accentFg = isLightAccent ? '#09090b' : '#ffffff';

  const lines = [
    '/* ==========================================================================',
    `   Antigravity Theme Studio — ${theme.name || 'Custom Theme'} (Glass: ${glassStyle})`,
    '   Auto-generated live theme stylesheet.',
    '   ========================================================================== */',
    '',
    ...fontFaceBlocks,
    fontFaceBlocks.length ? '' : undefined,
    ':root, html, body, .dark, [data-theme="dark"] {',
    `  --agy-ts-bg: ${bgPrimary};`,
    `  --agy-ts-bg-rgb: ${bgRgb.r}, ${bgRgb.g}, ${bgRgb.b};`,
    `  --agy-ts-bg-2: ${bgSecondary};`,
    `  --agy-ts-surface: ${surface};`,
    `  --agy-ts-surface-rgb: ${surfaceRgb.r}, ${surfaceRgb.g}, ${surfaceRgb.b};`,
    `  --agy-ts-surface-elevated: ${surfaceElevated};`,
    `  --agy-ts-accent: ${accent};`,
    `  --agy-ts-accent-rgb: ${accentRgb.r}, ${accentRgb.g}, ${accentRgb.b};`,
    `  --agy-ts-accent-2: ${accentSecondary};`,
    `  --agy-ts-text: ${textPrimary};`,
    `  --agy-ts-text-muted: ${textMuted};`,
    `  --agy-ts-border: ${rgba(borderColor, borderAlpha)};`,
    `  --agy-ts-border-strong: ${rgba(borderColor, Math.min(0.85, borderAlpha * 2.0))};`,
    `  --agy-ts-panel-bg: ${rgba(surface, sidebarAlpha)};`,
    `  --agy-ts-card-bg: ${rgba(surfaceElevated, composerAlpha)};`,
    `  --agy-ts-popover-bg: ${rgba(surfaceElevated, popoverAlpha)};`,
    `  --agy-ts-canvas-bg: ${rgba(bgPrimary, canvasAlpha)};`,
    `  --agy-ts-blur: ${globalBlur}px;`,
    `  --agy-ts-radius: ${radiusPx}px;`,
    `  --agy-ts-radius-sm: ${radiusSm}px;`,
    '  /* Native Antigravity 2.0 design tokens (exact matches from runtime) */',
    `  --background: ${rgba(bgPrimary, canvasAlpha)} !important;`,
    `  --foreground: ${textPrimary} !important;`,
    '  --body-background: transparent !important;',
    '  --shell: transparent !important;',
    '  --shell-canvas: transparent !important;',
    '  --color-background: transparent !important;',
    '  --sidebar: transparent !important;',
    '  --sidebar-muted: transparent !important;',
    `  --sidebar-secondary: ${rgba(surface, Math.max(0.16, sidebarAlpha * 0.72))} !important;`,
    `  --color-sidebar: ${rgba(surface, sidebarAlpha)} !important;`,
    `  --card: ${rgba(surfaceElevated, composerAlpha)} !important;`,
    `  --card-foreground: ${textPrimary} !important;`,
    `  --card-border: ${rgba(borderColor, borderAlpha * 0.75)} !important;`,
    '  --card-edge: transparent !important;',
    '  --sash-line: transparent !important;',
    '  --sash-glow: transparent !important;',
    `  --glass: ${rgba(surfaceElevated, popoverAlpha)} !important;`,
    `  --glass-border: ${rgba(borderColor, popoverBorderAlpha)} !important;`,
    `  --glass-highlight: ${specularOn ? 'rgba(255, 255, 255, 0.14)' : 'transparent'} !important;`,
    `  --popover: ${rgba(surfaceElevated, popoverAlpha)} !important;`,
    `  --popover-foreground: ${textPrimary} !important;`,
    `  --primary: ${accent} !important;`,
    `  --primary-foreground: ${accentFg} !important;`,
    `  --cta: ${accent} !important;`,
    `  --cta-foreground: ${accentFg} !important;`,
    `  --secondary: ${rgba(surfaceElevated, Math.max(0.24, composerAlpha * 0.85))} !important;`,
    `  --secondary-foreground: ${textPrimary} !important;`,
    `  --muted: ${rgba(surfaceElevated, Math.max(0.22, composerAlpha * 0.62))} !important;`,
    `  --muted-foreground: ${textMuted} !important;`,
    `  --placeholder: ${rgba(textMuted, 0.72)} !important;`,
    `  --row-bg: ${rgba(accent, 0.14)} !important;`,
    `  --accent: ${rgba(accent, 0.16)} !important;`,
    `  --accent-foreground: ${textPrimary} !important;`,
    `  --border: ${rgba(borderColor, borderAlpha)} !important;`,
    `  --input: ${rgba(surfaceElevated, composerAlpha)} !important;`,
    `  --ring: ${accent} !important;`,
    `  --nux-focus-ring: ${accent} !important;`,
    `  --link: ${accentSecondary} !important;`,
    `  --sidebar-background: ${rgba(surface, sidebarAlpha)} !important;`,
    `  --sidebar-foreground: ${textPrimary} !important;`,
    `  --sidebar-border: ${rgba(borderColor, borderAlpha)} !important;`,
    `  --sidebar-accent: ${rgba(accent, 0.16)} !important;`,
    uiFontStack ? `  --font-sans: ${uiFontStack} !important;` : undefined,
    uiFontStack ? `  --font-body: ${uiFontStack} !important;` : undefined,
    uiFontStack ? `  --font: ${uiFontStack} !important;` : undefined,
    monoFontStack ? `  --font-mono: ${monoFontStack} !important;` : undefined,
    monoFontStack ? `  --mono: ${monoFontStack} !important;` : undefined,
    '  color-scheme: dark !important;',
    '}',
    '',
    '@keyframes agyThemeMeshDrift {',
    '  0%   { background-position: 0% 20%; }',
    '  50%  { background-position: 100% 80%; }',
    '  100% { background-position: 20% 50%; }',
    '}',
    '',
    '/* 1. Root & Fixed Wallpaper / Mesh Backdrop */',
    'html {',
    `  background-color: ${hasNativeMaterial ? 'transparent' : bgPrimary} !important;`,
    `  color: ${textPrimary} !important;`,
    uiFontStack ? `  font-family: ${uiFontStack} !important;` : undefined,
    '}',
    '',
    'body {',
    `  background: ${hasNativeMaterial ? 'transparent' : bgPrimary} !important;`,
    `  color: ${textPrimary} !important;`,
    '  position: relative !important;',
    '  isolation: isolate !important;',
    uiFontStack ? `  font-family: ${uiFontStack} !important;` : undefined,
    '}',
    '',
    'body::before {',
    '  content: "" !important;',
    '  position: fixed !important;',
    '  inset: 0 !important;',
    '  z-index: -2 !important;',
    '  pointer-events: none !important;',
    backdropLayerCss,
    '}',
    '',
    'body::after {',
    '  content: "" !important;',
    '  position: fixed !important;',
    '  inset: 0 !important;',
    '  z-index: -1 !important;',
    '  pointer-events: none !important;',
    '  contain: strict !important;',
    `  background-image: ${overlayBgParts.join(', ')} !important;`,
    `  background-size: ${overlaySizes.join(', ')} !important;`,
    fullTint > 0.05
      ? `  box-shadow: inset 0 0 ${Math.round(140 * fullTint)}px ${rgba(accent, fullTint * 0.24)} !important;`
      : undefined,
    '}',
    '',
    '/* 1b. Native Built-In Browser Cutout — Keep WebContentsView visible when behind Hub (Browser Operator / Overlays) */',
    'html[data-agy-browser-hole="1"],',
    'html[data-agy-browser-hole="1"] body {',
    '  background: transparent !important;',
    '  background-color: transparent !important;',
    '}',
    'html[data-agy-browser-hole="1"] body::before,',
    'html[data-agy-browser-hole="1"] body::after {',
    '  clip-path: polygon(evenodd, 0 0, 100% 0, 100% 100%, 0 100%, 0 0, calc(var(--agy-hole-x1, 0px) + var(--agy-bg-pad, 0px)) calc(var(--agy-hole-y1, 0px) + var(--agy-bg-pad, 0px)), calc(var(--agy-hole-x1, 0px) + var(--agy-bg-pad, 0px)) calc(var(--agy-hole-y2, 0px) + var(--agy-bg-pad, 0px)), calc(var(--agy-hole-x2, 0px) + var(--agy-bg-pad, 0px)) calc(var(--agy-hole-y2, 0px) + var(--agy-bg-pad, 0px)), calc(var(--agy-hole-x2, 0px) + var(--agy-bg-pad, 0px)) calc(var(--agy-hole-y1, 0px) + var(--agy-bg-pad, 0px)), calc(var(--agy-hole-x1, 0px) + var(--agy-bg-pad, 0px)) calc(var(--agy-hole-y1, 0px) + var(--agy-bg-pad, 0px))) !important;',
    '}',
    '',
    '/* 2. App Shell & Main Canvas — Transparent & Unblurred (1:1 wallpaper clarity!) */',
    '#root, #app, [data-reactroot], #root > div, #root > div > div, #root > div > div > div {',
    '  background-color: transparent !important;',
    '  background-image: none !important;',
    '}',
    '',
    'main, [role="main"], [data-agy-ts="canvas"], [class*="bg-background"], [class*="bg-canvas"], [class*="bg-editor"], [class*="bg-black"], [class*="bg-zinc-950"], [class*="bg-neutral-950"], [class*="bg-slate-950"], [class*="bg-gray-950"] {',
    `  background-color: ${rgba(bgPrimary, canvasAlpha)} !important;`,
    '  border-color: transparent !important;',
    '  backdrop-filter: none !important;',
    '  -webkit-backdrop-filter: none !important;',
    '}',
    '',
    'main > div, main > div > div, [role="main"] > div, [data-agy-ts="canvas"] > div, [data-agy-ts-clear="1"], [class*="sidebar-wrapper" i], [class*="sidebar-inset" i] {',
    '  background-color: transparent !important;',
    '  border-color: transparent !important;',
    '  backdrop-filter: none !important;',
    '  -webkit-backdrop-filter: none !important;',
    '}',
    '',
    '/* Remove dark top/bottom scroll-fade gradient bars (zero :has() selectors for 144fps scroll!) */',
    '[data-agy-ts="canvas"] [class*="bg-gradient-to-"], main [class*="bg-gradient-to-"], [data-agy-ts="composer-dock"] {',
    '  background-color: transparent !important;',
    '  background-image: none !important;',
    '  border-color: transparent !important;',
    '  box-shadow: none !important;',
    '}',
    '',
    '/* 3. Sidebar — Independent Glass Surface */',
    'aside, [data-agy-ts="sidebar"], [data-testid="sidebar"] {',
    sidebarSurfaceCss,
    `  border-right: 1px solid ${rgba(borderColor, borderAlpha * 0.85)} !important;`,
    sidebarWidth >= 180 ? `  width: ${sidebarWidth}px !important; min-width: ${sidebarWidth}px !important;` : undefined,
    '}',
    '',
    '/* Remove black solid bars behind sticky Running / Unread / Idle section headers in sidebar */',
    'aside [class*="sticky"], [data-agy-ts="sidebar"] [class*="sticky"], aside [style*="sticky"], [data-agy-ts="sidebar"] [style*="sticky"], aside [class*="bg-sidebar"], [data-agy-ts="sidebar"] [class*="bg-sidebar"] {',
    '  background-color: transparent !important;',
    '  background-image: none !important;',
    '  box-shadow: none !important;',
    '}',
    '',
    'aside button, aside a, aside li, aside [role="button"], [data-agy-ts="sidebar"] button, [data-agy-ts="sidebar"] a {',
    '  border-color: transparent !important;',
    '}',
    '',
    'aside button:hover, aside a:hover, [data-agy-ts="sidebar"] button:hover, [data-agy-ts="sidebar"] a:hover {',
    `  background-color: ${rgba(accent, 0.10)} !important;`,
    `  border-color: ${rgba(borderColor, borderAlpha * 0.55)} !important;`,
    '}',
    '',
    'aside [aria-current="page"], aside [data-active="true"], aside [data-selected="true"], [data-agy-ts="sidebar"] [data-active="true"] {',
    `  background-color: ${rgba(accent, 0.16)} !important;`,
    `  border-color: ${rgba(borderColor, Math.min(0.65, borderAlpha * 1.4))} !important;`,
    '}',
    '',
    '/* 4. Topbar / Header — Independent Glass Surface */',
    'header, [data-agy-ts="topbar"] {',
    topbarSurfaceCss,
    `  border-bottom: 1px solid ${rgba(borderColor, borderAlpha * 0.7)} !important;`,
    '}',
    '',
    '/* 5. Chat Composer — Frosted Glass Card (fast targeted selector, zero nested :has()) */',
    '[data-agy-ts="composer"], form:has([contenteditable="true"]), form:has(textarea), div[class*="rounded-2xl"]:has([contenteditable="true"]), div[class*="rounded-3xl"]:has([contenteditable="true"]), div[class*="rounded-[20px]"]:has([contenteditable="true"]), div[class*="rounded-[24px]"]:has([contenteditable="true"]), div[class*="rounded-2xl"]:has(textarea) {',
    composerSurfaceCss,
    `  border: 1px solid ${rgba(borderColor, Math.min(0.75, borderAlpha * 1.4))} !important;`,
    `  border-radius: ${radiusPx}px !important;`,
    '}',
    '',
    '/* Clear inner nested solid-black box inside composer so whole card is uniform glass */',
    '[data-agy-ts="composer"] textarea, [data-agy-ts="composer"] [contenteditable="true"], [data-agy-ts="composer-inner"], [data-agy-ts="composer"] > div:not(button), div[class*="rounded-2xl"]:has([contenteditable="true"]) > div, div[class*="rounded-3xl"]:has([contenteditable="true"]) > div, div[class*="rounded-[20px]"]:has([contenteditable="true"]) > div {',
    '  background-color: transparent !important;',
    '  background-image: none !important;',
    '  box-shadow: none !important;',
    '  backdrop-filter: none !important;',
    '  -webkit-backdrop-filter: none !important;',
    '}',
    '',
    '[data-agy-ts="composer"]:focus-within, div[class*="rounded-2xl"]:has([contenteditable="true"]):focus-within, div[class*="rounded-3xl"]:has([contenteditable="true"]):focus-within {',
    `  border-color: ${rgba(accent, 0.65)} !important;`,
    '}',
    '',
    '/* Ensure white/light circular Voice & Send buttons ALWAYS have high-contrast dark icon inside */',
    'button[class*="bg-white"], button[class*="bg-foreground"], button[class*="bg-zinc-100"], button[class*="bg-neutral-100"] {',
    '  color: #09090b !important;',
    '}',
    'button[class*="bg-white"] svg, button[class*="bg-foreground"] svg {',
    '  color: #09090b !important;',
    '  stroke: #09090b !important;',
    '}',
    '',
    'textarea, [contenteditable="true"] {',
    `  color: ${textPrimary} !important;`,
    `  caret-color: ${accent} !important;`,
    '}',
    '',
    '/* Keep transparent-overlay inputs (like browser URL omnibox) intact so text never doubles! */',
    'input[type="text"], input[type="search"] {',
    `  caret-color: ${accent} !important;`,
    '}',
    '',
    'textarea::placeholder, input::placeholder {',
    `  color: ${rgba(textMuted, 0.72)} !important;`,
    '}',
    '',
    '/* 6. Model Picker, Dropdowns, Popovers, Menus & Dialogs — FULL GLASS! */',
    '[role="dialog"], [role="menu"], [role="listbox"], [role="tooltip"], [data-radix-menu-content], [data-radix-select-content], [data-radix-popper-content-wrapper] > *, [data-floating-ui-portal] > div > div, [class*="popover" i]:not([data-agy-ts="canvas"]), [class*="dropdown" i]:not(button) {',
    popoverSurfaceCss,
    `  border: 1px solid ${rgba(borderColor, popoverBorderAlpha)} !important;`,
    `  border-radius: ${radiusPx}px !important;`,
    '}',
    '',
    '/* Clear opaque child containers inside the Model Picker / Popover so glass stays crystal clear top-to-bottom */',
    '[role="menu"] > div, [role="listbox"] > div, [data-radix-menu-content] > div, [data-radix-popper-content-wrapper] > * > div {',
    '  background-color: transparent !important;',
    '  background-image: none !important;',
    '}',
    '',
    '[role="menuitem"]:hover, [role="option"]:hover, [role="menuitem"][data-highlighted], [role="option"][data-highlighted], [role="menuitem"][aria-selected="true"] {',
    `  background-color: ${rgba(accent, 0.14)} !important;`,
    `  border-radius: ${radiusSm}px !important;`,
    '}',
    '',
    '/* 7. Code Blocks — Independent Glass Surface */',
    'pre {',
    codeSurfaceCss,
    `  border: 1px solid ${rgba(borderColor, borderAlpha * 0.9)} !important;`,
    `  border-radius: ${radiusSm}px !important;`,
    '}',
    '',
    '/* 8. Global Typography Overrides */',
    uiFontStack
      ? [
          'body, button, input, textarea, select, p, span, a, li, h1, h2, h3, h4, h5, label, [class*="font-sans"] {',
          `  font-family: ${uiFontStack} !important;`,
          '}',
          '',
        ].join('\n')
      : undefined,
    monoFontStack
      ? [
          'pre, code, kbd, samp, [class*="font-mono"], [class*="code-block" i], [class*="codeblock" i] {',
          `  font-family: ${monoFontStack} !important;`,
          '}',
          '',
        ].join('\n')
      : undefined,
    '/* 9. Accents, Links, Dividers & Selection */',
    'a {',
    `  color: ${accentSecondary} !important;`,
    '}',
    '',
    'button[type="submit"], button[aria-label*="Send" i], button[title*="Send" i], button[aria-label*="Stop" i], button[title*="Stop" i], [class*="bg-primary"], [class*="bg-cta"] {',
    `  background: linear-gradient(135deg, ${accent} 0%, ${accentSecondary} 100%) !important;`,
    `  color: ${accentFg} !important;`,
    composerGlowOn ? `  box-shadow: 0 4px 18px ${rgba(accent, 0.34)} !important;` : undefined,
    '}',
    '',
    'button[type="submit"] svg, button[aria-label*="Send" i] svg, button[aria-label*="Stop" i] svg, [data-agy-ts="composer"] button:last-of-type svg {',
    '  color: currentColor !important;',
    '  opacity: 1 !important;',
    '}',
    '',
    'hr {',
    `  border-color: ${rgba(borderColor, borderAlpha * 0.7)} !important;`,
    '}',
    '',
    '::selection {',
    `  background-color: ${rgba(accent, 0.35)} !important;`,
    `  color: ${textPrimary} !important;`,
    '}',
    '',
    'h1, h2, h3, h4, strong, b {',
    `  color: ${textPrimary} !important;`,
    '}',
    '',
    '[class*="text-muted"], [class*="text-zinc-4"], [class*="text-zinc-5"], [class*="text-neutral-4"], [class*="text-neutral-5"], [class*="text-gray-4"], [class*="text-gray-5"] {',
    `  color: ${textMuted} !important;`,
    '}',
    '',
    l.compactSidebar
      ? [
          '/* Compact Sidebar */',
          'aside a, aside button, [data-agy-ts="sidebar"] a, [data-agy-ts="sidebar"] button {',
          '  padding-top: 3px !important;',
          '  padding-bottom: 3px !important;',
          '  font-size: 12.5px !important;',
          '}',
          '',
        ].join('\n')
      : undefined,
    l.hideWatermark
      ? [
          '/* Hide Center Watermark */',
          'main svg[width="48"], main svg[width="56"], main svg[width="64"], [data-agy-ts="canvas"] svg:first-of-type {',
          '  opacity: 0 !important;',
          '  pointer-events: none !important;',
          '}',
          '',
        ].join('\n')
      : undefined,
    l.customScrollbar !== false
      ? [
          '/* Custom Thin Scrollbars */',
          '::-webkit-scrollbar {',
          '  width: 6px !important;',
          '  height: 6px !important;',
          '}',
          '::-webkit-scrollbar-track {',
          '  background: transparent !important;',
          '}',
          '::-webkit-scrollbar-thumb {',
          `  background: ${rgba(borderColor, 0.24)} !important;`,
          '  border-radius: 999px !important;',
          '}',
          '::-webkit-scrollbar-thumb:hover {',
          `  background: ${rgba(borderColor, 0.45)} !important;`,
          '}',
          '',
        ].join('\n')
      : undefined,
    theme.customCss
      ? [
          '/* User Custom CSS */',
          String(theme.customCss),
          '',
        ].join('\n')
      : undefined,
    '/* 10. Always-On Silent GPU & Scroll Optimization (160+ FPS out of the box) */',
    'aside, [data-agy-ts="sidebar"], header, [data-agy-ts="topbar"], [data-agy-ts="composer"] {',
    '  contain: layout style !important;',
    '  transform: translateZ(0) !important;',
    '  backface-visibility: hidden !important;',
    '}',
    '',
    'pre, [data-agy-ts="canvas"] article, main article {',
    '  content-visibility: auto !important;',
    '  contain-intrinsic-size: auto 120px !important;',
    '}',
  ];

  return lines.filter((line) => line !== undefined).join('\n');
}

module.exports = {
  generateThemeCss,
  hexToRgb,
  rgba,
  loadWallpaperDataUri,
  buildCustomFontFace,
};
