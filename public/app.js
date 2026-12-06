'use strict';

(() => {
  let state = {
    theme: null,
    presets: [],
    wallpapers: [],
    customFonts: [],
    systemFonts: [],
    status: null,
    detectedVars: { count: 0, vars: [] },
    generatedCss: '',
  };

  let saveTimer = null;

  function getByPath(obj, dotPath) {
    return dotPath.split('.').reduce((acc, k) => (acc ? acc[k] : undefined), obj);
  }

  function setByPath(obj, dotPath, value) {
    const parts = dotPath.split('.');
    let cur = obj;
    for (let i = 0; i < parts.length - 1; i++) {
      if (!cur[parts[i]] || typeof cur[parts[i]] !== 'object') cur[parts[i]] = {};
      cur = cur[parts[i]];
    }
    cur[parts[parts.length - 1]] = value;
  }

  function hexToRgb(hex) {
    const clean = String(hex || '#000000').replace('#', '').trim();
    const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean.padEnd(6, '0').slice(0, 6);
    const num = parseInt(full, 16);
    if (Number.isNaN(num)) return { r: 16, g: 16, b: 20 };
    return { r: (num >> 16) & 255, g: (num >> 8) & 255, b: num & 255 };
  }

  function rgba(hex, a) {
    const { r, g, b } = hexToRgb(hex);
    return `rgba(${r}, ${g}, ${b}, ${Math.max(0, Math.min(1, a)).toFixed(3)})`;
  }

  function rgbToHsl(r, g, b) {
    r /= 255; g /= 255; b /= 255;
    const max = Math.max(r, g, b), min = Math.min(r, g, b);
    let h = 0, s = 0, l = (max + min) / 2;
    if (max !== min) {
      const d = max - min;
      s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
      switch (max) {
        case r: h = (g - b) / d + (g < b ? 6 : 0); break;
        case g: h = (b - r) / d + 2; break;
        case b: h = (r - g) / d + 4; break;
      }
      h /= 6;
    }
    return { h: h * 360, s: s * 100, l: l * 100 };
  }

  function hslToHex(h, s, l) {
    h = ((h % 360) + 360) % 360;
    s = Math.max(0, Math.min(100, s)) / 100;
    l = Math.max(0, Math.min(100, l)) / 100;
    const k = (n) => (n + h / 30) % 12;
    const a = s * Math.min(l, 1 - l);
    const f = (n) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
    const toHex = (x) => Math.round(x * 255).toString(16).padStart(2, '0');
    return `#${toHex(f(0))}${toHex(f(8))}${toHex(f(4))}`;
  }

  function toast(msg, kind = 'info') {
    const stack = document.getElementById('toastStack');
    const el = document.createElement('div');
    el.className = `toast ${kind}`;
    el.textContent = msg;
    stack.appendChild(el);
    setTimeout(() => {
      el.style.opacity = '0';
      el.style.transition = 'opacity 220ms ease';
      setTimeout(() => el.remove(), 250);
    }, 3200);
  }

  async function api(url, opts = {}) {
    const res = await fetch(url, {
      headers: { 'Content-Type': 'application/json', ...(opts.headers || {}) },
      ...opts,
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
    return data;
  }

  // Build glass inline CSS matching lib/cssGenerator.js 1:1
  function buildPreviewGlassStyle(glassOn, style, baseHex, opacityPct, blurPx, satPct, borderHex, borderAlpha, accentHex, specularOn, shadowDepth, glowStr) {
    const op = Math.max(0.04, Math.min(0.98, opacityPct / 100));
    if (!glassOn) {
      return `background:${rgba(baseHex, Math.max(0.9, op))}; backdrop-filter:none; border-color:${rgba(borderHex, borderAlpha)};`;
    }
    const effSat = style === 'liquid' ? Math.max(180, satPct) : style === 'matte' ? Math.min(130, satPct) : satPct;
    const effBlur = style === 'crystal' ? Math.round(blurPx * 0.65) : style === 'matte' ? Math.round(blurPx * 1.25) : blurPx;
    const drop = shadowDepth === 'popup' ? '0 20px 52px rgba(0,0,0,0.62)' : shadowDepth === 'sidebar' ? 'none' : '0 12px 34px rgba(0,0,0,0.44)';

    let bg = `background-color:${rgba(baseHex, op)};`;
    let inset = specularOn ? 'inset 0 1px 0 rgba(255,255,255,0.14), inset 0 -1px 0 rgba(255,255,255,0.03)' : 'none';
    let glow = glowStr > 0.02 ? `, 0 0 ${Math.round(28 * glowStr + 8)}px ${rgba(accentHex, glowStr * 0.34)}` : '';

    if (style === 'tg-vault') {
      bg = `background-color:${rgba(baseHex, op)}; background-image:linear-gradient(165deg, rgba(255,255,255,${(0.075 + borderAlpha * 0.12).toFixed(3)}) 0%, rgba(255,255,255,0.014) 100%);`;
      inset = 'inset 0 1px 0 rgba(255,255,255,0.16), inset 0 -1px 0 rgba(255,255,255,0.028)';
    } else if (style === 'liquid') {
      bg = `background-color:${rgba(baseHex, Math.max(0.06, op * 0.72))}; background-image:linear-gradient(150deg, rgba(255,255,255,0.16) 0%, rgba(255,255,255,0.03) 48%, rgba(255,255,255,0.09) 100%);`;
      inset = 'inset 0 1.5px 0 rgba(255,255,255,0.30), inset 0 -1px 0 rgba(255,255,255,0.08), inset 1px 0 0 rgba(255,255,255,0.12)';
    } else if (style === 'crystal') {
      bg = `background-color:${rgba(baseHex, Math.max(0.05, op * 0.62))}; background-image:linear-gradient(180deg, rgba(255,255,255,0.09) 0%, rgba(255,255,255,0.01) 100%);`;
      inset = `inset 0 1px 0 rgba(255,255,255,0.26), inset 0 0 0 1px ${rgba(borderHex, Math.min(0.45, borderAlpha + 0.12))}`;
    } else if (style === 'neon') {
      bg = `background-color:${rgba(baseHex, op)}; background-image:linear-gradient(160deg, ${rgba(accentHex, 0.12)} 0%, rgba(0,0,0,0.08) 100%);`;
      inset = `inset 0 1px 0 ${rgba(accentHex, 0.34)}, inset 0 0 14px ${rgba(accentHex, 0.08)}`;
      glow = `, 0 0 ${Math.round(24 * Math.max(0.35, glowStr) + 10)}px ${rgba(accentHex, Math.max(0.22, glowStr * 0.45))}`;
    } else if (style === 'matte') {
      bg = `background-color:${rgba(baseHex, Math.min(0.82, op + 0.08))}; background-image:linear-gradient(180deg, rgba(255,255,255,0.04) 0%, rgba(0,0,0,0.06) 100%);`;
      inset = 'inset 0 1px 0 rgba(255,255,255,0.08)';
    }

    const shadow = drop === 'none'
      ? (inset === 'none' ? 'none' : `${inset}${glow}`)
      : `${inset === 'none' ? '' : `${inset}, `}${drop}${glow}`;

    return `${bg} backdrop-filter:blur(${effBlur}px) saturate(${effSat}%); -webkit-backdrop-filter:blur(${effBlur}px) saturate(${effSat}%); border-color:${rgba(borderHex, borderAlpha)}; box-shadow:${shadow};`;
  }

  function updateSliderFill(el) {
    const min = Number(el.min || 0);
    const max = Number(el.max || 100);
    const val = Number(el.value || 0);
    const pct = max > min ? ((val - min) / (max - min)) * 100 : 0;
    el.style.setProperty('--pct', `${pct.toFixed(1)}%`);
  }

  function moveSlidingIndicator(containerSelector, indicatorSelector, activeBtn) {
    const container = document.querySelector(containerSelector);
    if (!container) return;
    const ind = container.querySelector(indicatorSelector);
    const target = activeBtn || container.querySelector('button.active');
    if (!ind || !target) return;
    const x = target.offsetLeft;
    const w = target.offsetWidth;
    if (w > 0) {
      ind.style.width = `${w}px`;
      ind.style.transform = `translate3d(${x}px, 0, 0)`;
    }
  }

  function syncAllIndicators() {
    moveSlidingIndicator('#inspectorTabs', '.tab-indicator');
    moveSlidingIndicator('#previewViewControl', '.seg-indicator');
    moveSlidingIndicator('#bgModeControl', '.seg-indicator');
  }

  // --- UI Rendering ---
  function renderStatus() {
    const st = state.status;
    const textEl = document.getElementById('patchStatusText');
    const dot = document.getElementById('brandDot');
    const pathLabel = document.getElementById('installPathLabel');
    const btnPatchLabel = document.getElementById('btnPatchLabel');
    const btnRestart = document.getElementById('btnRestart');
    const btnRestore = document.getElementById('btnRestore');

    dot.className = 'status-dot';

    if (!st || !st.found) {
      dot.classList.add('error');
      textEl.textContent = 'Не найден';
      pathLabel.textContent = st?.error || 'Antigravity не обнаружен';
      btnRestart.classList.add('hidden');
      btnRestore.disabled = true;
      return;
    }

    pathLabel.textContent = st.installDir;
    btnRestore.disabled = !st.patched && !st.hasBackup && !st.hasStaged;

    if (st.hasStaged) {
      dot.classList.add('warn');
      textEl.textContent = 'Нужен перезапуск';
      btnPatchLabel.textContent = 'Применить патч';
      btnRestart.classList.remove('hidden');
    } else if (st.patched) {
      dot.classList.add('active');
      textEl.textContent = st.running ? 'Подключено' : 'Готово';
      btnPatchLabel.textContent = 'Обновить патч';
      btnRestart.classList.add('hidden');
    } else {
      textEl.textContent = 'Оригинал';
      btnPatchLabel.textContent = 'Применить патч';
      btnRestart.classList.add('hidden');
    }
  }

  function renderPresets() {
    const grid = document.getElementById('presetGrid');
    const countMeta = document.getElementById('presetCountMeta');
    if (countMeta) countMeta.textContent = `${state.presets.length}`;
    grid.innerHTML = '';
    for (const preset of state.presets) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `preset-card${state.theme?.id === preset.id ? ' active' : ''}`;
      const bgStyle = preset.background.mode === 'mesh'
        ? `radial-gradient(circle at 20% 25%, ${preset.background.meshColor1}, transparent 68%), radial-gradient(circle at 85% 70%, ${preset.background.meshColor3}, transparent 68%), ${preset.colors.bgPrimary}`
        : preset.colors.bgPrimary;
      btn.innerHTML = `
        <div class="preset-preview" style="background:${bgStyle}">
          <div class="preset-preview-bar" style="background:${rgba(preset.colors.surface, 0.72)}; border:1px solid ${rgba(preset.colors.border, 0.35)}"></div>
          <div class="preset-preview-dot" style="background:${preset.colors.accent}"></div>
        </div>
        <span class="preset-name">${preset.name}</span>
      `;
      btn.addEventListener('click', () => {
        const keepWp = state.theme?.background?.imageFile || '';
        const keepBgMode = state.theme?.background?.mode === 'image' && keepWp;
        const keepUiFont = state.theme?.layout?.fontFamily || 'default';
        const keepMonoFont = state.theme?.layout?.monoFont || 'default';
        state.theme = JSON.parse(JSON.stringify(preset));
        if (keepWp) {
          state.theme.background.imageFile = keepWp;
          if (keepBgMode) state.theme.background.mode = 'image';
        }
        if (keepUiFont && keepUiFont !== 'default') state.theme.layout.fontFamily = keepUiFont;
        if (keepMonoFont && keepMonoFont !== 'default') state.theme.layout.monoFont = keepMonoFont;
        renderFonts();
        syncControlsFromTheme();
        renderPresets();
        renderLivePreview();
        scheduleSave();
        toast(`Пресет «${preset.name}» применён`, 'ok');
      });
      grid.appendChild(btn);
    }
  }

  function renderWallpapers() {
    const gallery = document.getElementById('wallpaperGallery');
    gallery.innerHTML = '';
    const activeFile = state.theme?.background?.imageFile || '';

    if (!state.wallpapers.length) {
      gallery.innerHTML = '<div style="grid-column:1/-1;font-size:11px;color:var(--ink-tertiary);padding:4px 0;">Пока нет загруженных обоев.</div>';
      return;
    }

    for (const wp of state.wallpapers) {
      const card = document.createElement('div');
      card.className = `wp-thumb${wp.name === activeFile ? ' active' : ''}`;
      card.title = wp.name;
      card.innerHTML = `
        <img src="${wp.url}" alt="${wp.name}" loading="lazy" />
        <button type="button" class="wp-del" title="Удалить">&#10005;</button>
      `;
      card.addEventListener('click', (e) => {
        if (e.target.closest('.wp-del')) return;
        state.theme.background.mode = 'image';
        state.theme.background.imageFile = wp.name;
        syncControlsFromTheme();
        renderWallpapers();
        renderLivePreview();
        scheduleSave();
      });
      card.querySelector('.wp-del').addEventListener('click', async (e) => {
        e.stopPropagation();
        try {
          const resp = await api(`/api/wallpapers/${encodeURIComponent(wp.name)}`, { method: 'DELETE' });
          state.wallpapers = resp.wallpapers || [];
          if (state.theme.background.imageFile === wp.name) {
            state.theme.background.imageFile = state.wallpapers[0]?.name || '';
          }
          renderWallpapers();
          renderLivePreview();
          scheduleSave();
          toast('Обои удалены');
        } catch (err) {
          toast(err.message, 'err');
        }
      });
      gallery.appendChild(card);
    }
  }

  function renderFonts() {
    const uiSel = document.getElementById('uiFontSelect');
    const monoSel = document.getElementById('monoFontSelect');
    const listEl = document.getElementById('customFontList');
    const customFonts = state.customFonts || [];
    const systemFonts = state.systemFonts || [];

    let styleTag = document.getElementById('studioCustomFontFaces');
    if (!styleTag) {
      styleTag = document.createElement('style');
      styleTag.id = 'studioCustomFontFaces';
      document.head.appendChild(styleTag);
    }
    styleTag.textContent = customFonts.map((f, idx) => {
      const ext = f.name.split('.').pop().toLowerCase();
      const fmt = ext === 'woff2' ? 'woff2' : ext === 'woff' ? 'woff' : ext === 'otf' ? 'opentype' : 'truetype';
      return `@font-face { font-family: "StudioCustomFont_${idx}"; src: url("${f.url}") format("${fmt}"); font-display: swap; }`;
    }).join('\n');

    function populateSelect(selectEl, currentVal, isMono) {
      selectEl.innerHTML = '';
      const defOpt = document.createElement('option');
      defOpt.value = 'default';
      defOpt.textContent = isMono ? 'По умолчанию' : 'По умолчанию (Antigravity)';
      selectEl.appendChild(defOpt);

      if (customFonts.length) {
        const grp = document.createElement('optgroup');
        grp.label = 'Твои загруженные шрифты';
        for (const f of customFonts) {
          const opt = document.createElement('option');
          opt.value = `custom:${f.name}`;
          opt.textContent = `${f.label} (${f.name.split('.').pop().toUpperCase()})`;
          grp.appendChild(opt);
        }
        selectEl.appendChild(grp);
      }

      if (systemFonts.length) {
        const grp = document.createElement('optgroup');
        grp.label = 'Установленные шрифты Windows';
        for (const fam of systemFonts) {
          const opt = document.createElement('option');
          opt.value = `system:${fam}`;
          opt.textContent = fam;
          grp.appendChild(opt);
        }
        selectEl.appendChild(grp);
      }

      if (currentVal && currentVal !== 'default') {
        const exists = Array.from(selectEl.options).some((o) => o.value === currentVal);
        if (!exists) {
          const opt = document.createElement('option');
          opt.value = currentVal;
          opt.textContent = currentVal.replace(/^(system:|custom:)/, '');
          selectEl.appendChild(opt);
        }
      }
      selectEl.value = currentVal || 'default';
    }

    const curUi = state.theme?.layout?.fontFamily || 'default';
    const curMono = state.theme?.layout?.monoFont || 'default';
    populateSelect(uiSel, curUi, false);
    populateSelect(monoSel, curMono, true);

    listEl.innerHTML = '';
    if (!customFonts.length) {
      listEl.innerHTML = '<div style="font-size:11px;color:var(--ink-tertiary);padding:2px 0;">Свои шрифты ещё не загружены.</div>';
      return;
    }

    customFonts.forEach((f, idx) => {
      const val = `custom:${f.name}`;
      const row = document.createElement('div');
      row.className = 'font-item';
      row.innerHTML = `
        <div class="font-item-info">
          <span class="font-item-name" style="font-family:'StudioCustomFont_${idx}', var(--font-ui)">${f.label}</span>
          <span class="font-item-meta">${(f.size / 1024).toFixed(0)} KB · ${f.name.split('.').pop().toUpperCase()}</span>
        </div>
        <div class="font-item-actions">
          <button type="button" class="font-chip${curUi === val ? ' active' : ''}" data-use="ui">UI</button>
          <button type="button" class="font-chip${curMono === val ? ' active' : ''}" data-use="mono">Код</button>
          <button type="button" class="font-chip font-chip-del" data-use="del" title="Удалить">&#10005;</button>
        </div>
      `;
      row.querySelector('[data-use="ui"]').addEventListener('click', () => {
        state.theme.layout.fontFamily = val;
        renderFonts();
        renderLivePreview();
        scheduleSave();
        toast(`Шрифт «${f.label}» применён для UI`, 'ok');
      });
      row.querySelector('[data-use="mono"]').addEventListener('click', () => {
        state.theme.layout.monoFont = val;
        renderFonts();
        renderLivePreview();
        scheduleSave();
        toast(`Шрифт «${f.label}» применён для кода`, 'ok');
      });
      row.querySelector('[data-use="del"]').addEventListener('click', async () => {
        try {
          const resp = await api(`/api/fonts/${encodeURIComponent(f.name)}`, { method: 'DELETE' });
          state.customFonts = resp.customFonts || [];
          if (state.theme.layout.fontFamily === val) state.theme.layout.fontFamily = 'default';
          if (state.theme.layout.monoFont === val) state.theme.layout.monoFont = 'default';
          renderFonts();
          renderLivePreview();
          scheduleSave();
          toast('Шрифт удалён');
        } catch (err) {
          toast(err.message, 'err');
        }
      });
      listEl.appendChild(row);
    });
  }

  function resolvePreviewFont(val, fallback) {
    if (!val || val === 'default') return fallback;
    if (val.startsWith('custom:')) {
      const fn = val.slice('custom:'.length);
      const idx = (state.customFonts || []).findIndex((f) => f.name === fn);
      if (idx !== -1) return `"StudioCustomFont_${idx}", ${fallback}`;
      return fallback;
    }
    const legacy = {
      segoe: '"Segoe UI Variable", "Segoe UI", sans-serif',
      inter: '"Inter", "Segoe UI", sans-serif',
      space: '"Space Grotesk", "Segoe UI", sans-serif',
      jetbrains: '"JetBrains Mono", "Cascadia Code", Consolas, monospace',
      cascadia: '"Cascadia Code", Consolas, monospace',
      fira: '"Fira Code", Consolas, monospace',
    };
    if (legacy[val]) return legacy[val];
    const clean = val.replace(/^system:/, '').replace(/["\\;]/g, '').trim();
    return clean ? `"${clean}", ${fallback}` : fallback;
  }

  function renderDetectedVars() {
    const meta = document.getElementById('detectedVarsMeta');
    const list = document.getElementById('detectedVarsList');
    const dv = state.detectedVars || { count: 0, vars: [] };
    if (!dv.vars || !dv.vars.length) {
      meta.textContent = '0';
      list.innerHTML = '';
      return;
    }
    meta.textContent = `${dv.count}`;
    list.innerHTML = dv.vars.slice(0, 60).map((v) => `
      <div class="var-item">
        <span>${v.name}</span>
        <span>${v.value}</span>
      </div>
    `).join('');
  }

  function renderCssInspector() {
    const pre = document.getElementById('generatedCssPreview');
    const meta = document.getElementById('cssSizeMeta');
    const css = state.generatedCss || '';
    pre.textContent = css.length > 18000 ? css.slice(0, 18000) + '\n/* ... truncated in preview ... */' : css;
    meta.textContent = `${(css.length / 1024).toFixed(1)} KB`;
  }

  function syncControlsFromTheme() {
    const t = state.theme;
    if (!t) return;

    document.getElementById('masterEnabled').checked = t.enabled !== false;

    document.querySelectorAll('[data-path]').forEach((el) => {
      const p = el.getAttribute('data-path');
      const val = getByPath(t, p);
      if (el.type === 'checkbox') {
        el.checked = Boolean(val);
      } else if (el.type === 'color') {
        el.value = typeof val === 'string' && /^#[0-9a-fA-F]{6}$/.test(val) ? val : '#000000';
      } else {
        el.value = val ?? '';
      }

      if (el.type === 'range') {
        const unit = el.getAttribute('data-unit') || '';
        const lbl = document.querySelector(`[data-val="${p}"]`);
        if (lbl) lbl.textContent = `${val}${unit}`;
        updateSliderFill(el);
      }
    });

    document.querySelectorAll('[data-hex]').forEach((el) => {
      const p = el.getAttribute('data-hex');
      el.value = getByPath(t, p) || '';
    });

    document.querySelectorAll('#glassStyleGrid .mat-pill').forEach((card) => {
      card.classList.toggle('active', card.getAttribute('data-glass-style') === (t.glass?.style || 'liquid'));
    });

    document.getElementById('customCssInput').value = t.customCss || '';

    const mode = t.background.mode || 'mesh';
    document.querySelectorAll('#bgModeControl button').forEach((b) => {
      b.classList.toggle('active', b.getAttribute('data-bg-mode') === mode);
    });
    document.getElementById('bgMeshSection').classList.toggle('hidden', mode !== 'mesh');
    document.getElementById('bgImageSection').classList.toggle('hidden', mode !== 'image');
    requestAnimationFrame(syncAllIndicators);
  }

  function setPreviewView(viewName) {
    document.querySelectorAll('#previewViewControl button').forEach((b) => {
      const on = b.getAttribute('data-preview-view') === viewName;
      b.classList.toggle('active', on);
      b.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    document.getElementById('mockHomeView').classList.toggle('hidden', viewName === 'chat');
    document.getElementById('mockChatView').classList.toggle('hidden', viewName !== 'chat');
    document.getElementById('mockModelPopover').setAttribute('data-open', viewName === 'models' ? 'true' : 'false');
    moveSlidingIndicator('#previewViewControl', '.seg-indicator');
  }

  // --- Live 1:1 Antigravity Preview Renderer ---
  function renderLivePreview() {
    const t = state.theme;
    if (!t) return;

    const mock = document.getElementById('agyMockup');
    const bgLayer = document.getElementById('mockBgLayer');
    const overlayLayer = document.getElementById('mockOverlayLayer');
    const topbar = document.getElementById('mockTopbar');
    const subbar = document.getElementById('mockSubbar');
    const sidebar = document.getElementById('mockSidebar');
    const canvas = document.getElementById('mockCanvas');
    const composer = document.getElementById('mockComposer');
    const modelPopover = document.getElementById('mockModelPopover');
    const newChat = document.getElementById('mockNewChat');
    const sendBtn = document.getElementById('mockSendBtn');
    const pillAccent = document.getElementById('mockPillAccent');
    const watermark = document.getElementById('mockWatermark');

    if (t.enabled === false) {
      mock.style.opacity = '1';
      mock.style.color = '#e5e7eb';
      mock.style.fontFamily = 'var(--font-ui)';
      bgLayer.style.cssText = 'background:#09090b;';
      overlayLayer.style.cssText = 'background:transparent;box-shadow:none;';
      topbar.style.cssText = 'background:#111113;border-bottom-color:rgba(255,255,255,0.06);';
      subbar.style.cssText = 'background:#111113;border-bottom-color:rgba(255,255,255,0.06);';
      sidebar.style.cssText = 'background:#111113;border-right-color:rgba(255,255,255,0.06);';
      canvas.style.cssText = 'background:#09090b;';
      composer.style.cssText = 'background:#151518;border-color:rgba(255,255,255,0.1);border-radius:14px;';
      modelPopover.style.cssText = 'background:#18181d;border-color:rgba(255,255,255,0.12);border-radius:12px;';
      newChat.style.cssText = 'background:rgba(255,255,255,0.06);border-radius:8px;';
      sendBtn.style.cssText = 'background:#fafafa;color:#070708;';
      watermark.style.opacity = '0.22';
      return;
    }

    const c = t.colors;
    const g = t.glass;
    const s = t.surfaces || {};
    const bg = t.background;
    const l = t.layout;
    const w = t.window;

    const glassOn = g.enabled !== false;
    const capBlur = (v) => (glassOn ? Math.min(24, v) : 0);
    const style = g.style || 'tg-vault';
    const sat = glassOn ? g.saturation : 100;
    const borderAlpha = g.borderOpacity / 100;
    const glowStr = g.glowStrength / 100;
    const darkenAlpha = bg.darkenOverlay / 100;
    const vigAlpha = bg.vignette / 100;
    const fullTint = (c.fullTintIntensity || 0) / 100;
    const radius = l.radius;
    const radiusSm = Math.max(4, Math.round(radius * 0.6));

    mock.style.fontFamily = resolvePreviewFont(l.fontFamily, 'var(--font-ui)');
    mock.style.color = c.textPrimary;
    mock.style.opacity = String(Math.max(0.7, (w.opacity || 100) / 100));

    // Background layer
    if (bg.mode === 'image' && bg.imageFile) {
      const wpUrl = `/wallpapers/${encodeURIComponent(bg.imageFile)}`;
      bgLayer.style.cssText = `
        background-color:${c.bgPrimary};
        background-image:url("${wpUrl}");
        background-size:${bg.fit === 'repeat' ? 'auto' : bg.fit};
        background-position:center;
        background-repeat:${bg.fit === 'repeat' ? 'repeat' : 'no-repeat'};
        opacity:${bg.imageOpacity / 100};
        filter:blur(${bg.imageBlur}px) saturate(${Math.round(100 + fullTint * 35)}%);
        transform:scale(${bg.imageBlur > 0 ? 1.05 : 1});
      `;
    } else if (bg.mode === 'mesh') {
      bgLayer.style.cssText = `
        background-color:${c.bgPrimary};
        background-image:
          radial-gradient(ellipse 68% 58% at 14% 16%, ${rgba(bg.meshColor1, 0.9)} 0%, transparent 64%),
          radial-gradient(ellipse 62% 54% at 88% 24%, ${rgba(bg.meshColor3, 0.82)} 0%, transparent 62%),
          radial-gradient(ellipse 75% 65% at 54% 94%, ${rgba(bg.meshColor2, 0.94)} 0%, transparent 70%),
          linear-gradient(155deg, ${c.bgPrimary} 0%, ${c.bgSecondary} 55%, ${c.bgPrimary} 100%);
        background-size:140% 140%;
        ${bg.animateMesh ? 'animation:mockMeshMove 22s ease-in-out infinite alternate;' : ''}
      `;
    } else {
      bgLayer.style.cssText = `background:linear-gradient(160deg, ${c.bgPrimary} 0%, ${c.bgSecondary} 100%);`;
    }

    // Overlay + Dot grid + Grain
    const ovParts = [
      `radial-gradient(ellipse at center, ${rgba(c.bgPrimary, darkenAlpha * 0.42)} 0%, ${rgba(c.bgPrimary, Math.min(0.9, darkenAlpha + vigAlpha * 0.52))} 100%)`,
    ];
    const ovSizes = ['100% 100%'];
    if (g.dotGrid) {
      ovParts.push('radial-gradient(rgba(255,255,255,0.055) 1px, transparent 1px)');
      ovSizes.push('24px 24px');
    }
    overlayLayer.style.cssText = `
      background-image:${ovParts.join(', ')};
      background-size:${ovSizes.join(', ')};
      box-shadow:${fullTint > 0.05 ? `inset 0 0 ${Math.round(110 * fullTint)}px ${rgba(c.accent, fullTint * 0.24)}` : 'none'};
    `;

    // Per-surface independent styles
    const tbStyle = buildPreviewGlassStyle(glassOn, style, c.bgSecondary, s.topbarOpacity ?? 42, capBlur(s.topbarBlur ?? 20), sat, c.border, borderAlpha * 0.7, c.accent, g.specularHighlight, 'sidebar', 0);
    topbar.style.cssText = tbStyle;
    subbar.style.cssText = tbStyle;

    const sbWidth = l.sidebarWidth >= 180 ? `width:${Math.min(280, l.sidebarWidth)}px;` : '';
    sidebar.style.cssText = `${buildPreviewGlassStyle(glassOn, style, c.surface, s.sidebarOpacity ?? 36, capBlur(s.sidebarBlur ?? 24), sat, c.border, borderAlpha * 0.85, c.accent, g.specularHighlight, 'sidebar', 0)} ${sbWidth}`;

    // Canvas stays UNBLURRED so wallpaper blur matches 1:1
    canvas.style.cssText = `background:${rgba(c.bgPrimary, Math.max(0.04, darkenAlpha * 0.22))}; backdrop-filter:none;`;

    newChat.style.cssText = `background:${rgba(c.surfaceElevated, 0.35)}; border-color:${rgba(c.border, borderAlpha * 0.8)}; border-radius:${radiusSm}px;`;

    composer.style.cssText = `${buildPreviewGlassStyle(glassOn, style, c.surfaceElevated, s.composerOpacity ?? 34, capBlur(s.composerBlur ?? 24), sat, c.border, Math.min(0.75, borderAlpha * 1.4), c.accent, g.specularHighlight, 'card', g.composerGlow ? glowStr : 0)} border-radius:${radius}px;`;

    // Model Picker Popover — dedicated FULL GLASS!
    modelPopover.style.cssText = `${buildPreviewGlassStyle(glassOn, style, c.surfaceElevated, s.popoverOpacity ?? 24, capBlur(s.popoverBlur ?? 26), Math.min(240, sat + 15), c.border, (s.popoverBorderOpacity ?? 22) / 100, c.accent, true, 'popup', style === 'neon' ? Math.max(0.35, glowStr) : glowStr * 0.45)} border-radius:${radius}px;`;

    const isLightAccent = ['#fafafa', '#ffffff', '#ececf0'].includes(c.accent.toLowerCase());
    const accentGrad = `linear-gradient(135deg, ${c.accent}, ${c.accentSecondary})`;
    sendBtn.style.cssText = `background:${accentGrad}; color:${isLightAccent ? '#070708' : '#ffffff'}; box-shadow:${g.composerGlow ? `0 4px 16px ${rgba(c.accent, 0.38)}` : 'none'};`;
    pillAccent.style.cssText = `background:${accentGrad}; color:${isLightAccent ? '#070708' : '#ffffff'};`;

    mock.querySelectorAll('.mock-chat-item').forEach((item) => {
      item.style.borderRadius = `${radiusSm}px`;
      item.style.padding = l.compactSidebar ? '3px 9px' : '6px 10px';
      if (item.classList.contains('active')) {
        item.style.background = rgba(c.accent, 0.16);
        item.style.borderColor = rgba(c.border, Math.min(0.55, borderAlpha * 1.4));
      } else {
        item.style.background = 'transparent';
        item.style.borderColor = 'transparent';
      }
    });

    mock.querySelectorAll('.mock-starter-item').forEach((item) => {
      item.style.borderRadius = `${radiusSm}px`;
      item.style.background = rgba(c.surface, 0.32);
      item.style.borderColor = rgba(c.border, borderAlpha * 0.65);
      item.style.backdropFilter = glassOn ? `blur(${Math.round((s.composerBlur ?? 20) * 0.6)}px)` : 'none';
    });

    const userMsg = mock.querySelector('.mock-msg-user');
    const aiMsg = mock.querySelector('.mock-msg-ai');
    const codeBox = mock.querySelector('.mock-code');
    const chip = mock.querySelector('.mock-chip');
    const chipGhost = mock.querySelector('.mock-chip-ghost');

    userMsg.style.cssText = `${buildPreviewGlassStyle(glassOn, style, c.accent, 20, s.composerBlur ?? 20, sat, c.accent, 0.38, c.accent, false, 'sidebar', 0)} border-radius:${radius}px;`;
    aiMsg.style.cssText = `${buildPreviewGlassStyle(glassOn, style, c.surface, s.sidebarOpacity ?? 34, s.sidebarBlur ?? 22, sat, c.border, borderAlpha, c.accent, g.specularHighlight, 'sidebar', 0)} border-radius:${radius}px;`;
    codeBox.style.cssText = `${buildPreviewGlassStyle(glassOn, style, c.bgPrimary, s.codeOpacity ?? 44, s.codeBlur ?? 18, sat, c.border, borderAlpha, c.accent, false, 'sidebar', 0)} border-radius:${radiusSm}px; color:${c.accentSecondary}; font-family:${resolvePreviewFont(l.monoFont, 'var(--font-mono)')};`;
    chip.style.cssText = `background:${accentGrad}; color:${isLightAccent ? '#070708' : '#fff'}; border-radius:${radiusSm}px;`;
    chipGhost.style.cssText = `background:${rgba(c.surfaceElevated, 0.45)}; border-color:${rgba(c.border, borderAlpha)}; border-radius:${radiusSm}px; color:${c.textMuted};`;

    watermark.style.opacity = l.hideWatermark ? '0' : '0.24';
  }

  // --- Auto-save (Live Sync) ---
  function scheduleSave() {
    const badge = document.getElementById('syncBadge');
    badge.textContent = 'Сохранение…';
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = setTimeout(async () => {
      try {
        const resp = await api('/api/theme', {
          method: 'POST',
          body: JSON.stringify(state.theme),
        });
        state.generatedCss = resp.generatedCss || '';
        renderCssInspector();
        badge.textContent = 'Сохранено';
        setTimeout(() => {
          if (badge.textContent === 'Сохранено') badge.textContent = '';
        }, 1600);
      } catch (err) {
        badge.textContent = 'Ошибка';
        toast(`Ошибка сохранения: ${err.message}`, 'err');
      }
    }, 95);
  }

  function generateMonoPalette(baseHex) {
    const { r, g, b } = hexToRgb(baseHex);
    const { h, s } = rgbToHsl(r, g, b);
    const sat = Math.max(45, Math.min(90, s));

    state.theme.id = 'custom-mono';
    state.theme.name = `Mono ${baseHex}`;
    state.theme.colors = {
      bgPrimary: hslToHex(h, Math.min(70, sat * 0.78), 4.2),
      bgSecondary: hslToHex(h, Math.min(72, sat * 0.8), 7.8),
      surface: hslToHex(h, Math.min(74, sat * 0.82), 12.5),
      surfaceElevated: hslToHex(h, Math.min(74, sat * 0.82), 17),
      accent: baseHex,
      accentSecondary: hslToHex((h + 14) % 360, Math.min(95, sat + 5), 65),
      textPrimary: hslToHex(h, 24, 97),
      textMuted: hslToHex(h, 20, 68),
      border: hslToHex(h, Math.min(90, sat), 62),
      fullTintIntensity: 72,
    };
    state.theme.background.meshColor1 = hslToHex(h, Math.min(88, sat), 26);
    state.theme.background.meshColor2 = hslToHex((h - 12 + 360) % 360, Math.min(80, sat * 0.85), 11);
    state.theme.background.meshColor3 = hslToHex((h + 16) % 360, Math.min(90, sat), 34);
    if (state.theme.background.mode === 'solid') {
      state.theme.background.mode = 'mesh';
    }

    syncControlsFromTheme();
    renderPresets();
    renderLivePreview();
    scheduleSave();
    toast('Палитра перекрашена под выбранный цвет', 'ok');
  }

  async function handleWallpaperFile(file) {
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      toast('Выбери файл изображения (PNG, JPG, WebP, GIF)', 'err');
      return;
    }
    if (file.size > 25 * 1024 * 1024) {
      toast('Файл больше 25 МБ', 'err');
      return;
    }
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const resp = await api('/api/wallpapers/upload', {
          method: 'POST',
          body: JSON.stringify({ filename: file.name, dataUrl: reader.result }),
        });
        state.wallpapers = resp.wallpapers || [];
        state.theme.background.mode = 'image';
        state.theme.background.imageFile = resp.filename;
        syncControlsFromTheme();
        renderWallpapers();
        renderLivePreview();
        scheduleSave();
        toast('Обои загружены и применены', 'ok');
      } catch (err) {
        toast(`Ошибка загрузки: ${err.message}`, 'err');
      }
    };
    reader.readAsDataURL(file);
  }

  async function handleFontFile(file) {
    if (!file) return;
    const ext = (file.name.split('.').pop() || '').toLowerCase();
    if (!['ttf', 'otf', 'woff', 'woff2'].includes(ext)) {
      toast('Поддерживаются .ttf, .otf, .woff и .woff2', 'err');
      return;
    }
    if (file.size > 15 * 1024 * 1024) {
      toast('Файл шрифта больше 15 МБ', 'err');
      return;
    }
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const resp = await api('/api/fonts/upload', {
          method: 'POST',
          body: JSON.stringify({ filename: file.name, dataUrl: reader.result }),
        });
        state.customFonts = resp.customFonts || [];
        state.theme.layout.fontFamily = `custom:${resp.filename}`;
        renderFonts();
        renderLivePreview();
        scheduleSave();
        toast('Свой шрифт загружен и применён', 'ok');
      } catch (err) {
        toast(`Ошибка загрузки шрифта: ${err.message}`, 'err');
      }
    };
    reader.readAsDataURL(file);
  }

  function bindEvents() {
    window.addEventListener('resize', () => requestAnimationFrame(syncAllIndicators));

    document.querySelectorAll('.tab-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const target = btn.getAttribute('data-tab');
        document.querySelectorAll('.tab-btn').forEach((b) => {
          const on = b === btn;
          b.classList.toggle('active', on);
          b.setAttribute('aria-selected', on ? 'true' : 'false');
        });
        document.querySelectorAll('.tab-panel').forEach((p) => {
          p.classList.toggle('active', p.getAttribute('data-panel') === target);
        });
        moveSlidingIndicator('#inspectorTabs', '.tab-indicator', btn);
        requestAnimationFrame(syncAllIndicators);
      });
    });

    document.querySelectorAll('#previewViewControl button').forEach((btn) => {
      btn.addEventListener('click', () => {
        setPreviewView(btn.getAttribute('data-preview-view'));
      });
    });

    document.getElementById('btnFocusModelPreview').addEventListener('click', () => {
      setPreviewView('models');
    });

    document.getElementById('mockModelTrigger').addEventListener('click', () => {
      const pop = document.getElementById('mockModelPopover');
      const isOpen = pop.getAttribute('data-open') === 'true';
      setPreviewView(isOpen ? 'home' : 'models');
    });

    // 6 Glass Style material pills
    document.querySelectorAll('#glassStyleGrid .mat-pill').forEach((card) => {
      card.addEventListener('click', () => {
        const st = card.getAttribute('data-glass-style');
        state.theme.glass.enabled = true;
        state.theme.glass.style = st;
        syncControlsFromTheme();
        renderLivePreview();
        scheduleSave();
      });
    });

    document.getElementById('masterEnabled').addEventListener('change', (e) => {
      state.theme.enabled = e.target.checked;
      renderLivePreview();
      scheduleSave();
      toast(state.theme.enabled ? 'Тема включена' : 'Тема временно выключена');
    });

    document.querySelectorAll('[data-path]').forEach((el) => {
      const p = el.getAttribute('data-path');
      const evt = el.tagName === 'SELECT' || el.type === 'checkbox' ? 'change' : 'input';
      el.addEventListener(evt, () => {
        let val;
        if (el.type === 'checkbox') val = el.checked;
        else if (el.type === 'range') val = Number(el.value);
        else val = el.value;

        setByPath(state.theme, p, val);

        if (el.type === 'range') {
          const unit = el.getAttribute('data-unit') || '';
          const lbl = document.querySelector(`[data-val="${p}"]`);
          if (lbl) lbl.textContent = `${val}${unit}`;
          updateSliderFill(el);
        }
        if (el.type === 'color') {
          const hexInput = document.querySelector(`[data-hex="${p}"]`);
          if (hexInput) hexInput.value = val;
        }
        renderLivePreview();
        scheduleSave();
      });
    });

    document.querySelectorAll('[data-hex]').forEach((el) => {
      const p = el.getAttribute('data-hex');
      el.addEventListener('input', () => {
        const v = el.value.trim();
        if (/^#[0-9a-fA-F]{6}$/.test(v)) {
          setByPath(state.theme, p, v);
          const picker = document.querySelector(`input[type="color"][data-path="${p}"]`);
          if (picker) picker.value = v;
          renderLivePreview();
          scheduleSave();
        }
      });
    });

    document.querySelectorAll('#bgModeControl button').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.theme.background.mode = btn.getAttribute('data-bg-mode');
        syncControlsFromTheme();
        renderLivePreview();
        scheduleSave();
      });
    });

    document.getElementById('btnGenerateMono').addEventListener('click', () => {
      generateMonoPalette(document.getElementById('monoBaseColor').value);
    });

    const dropzone = document.getElementById('wallpaperDropzone');
    const fileInput = document.getElementById('wallpaperFileInput');
    dropzone.addEventListener('click', () => fileInput.click());
    fileInput.addEventListener('change', (e) => {
      if (e.target.files?.[0]) handleWallpaperFile(e.target.files[0]);
      fileInput.value = '';
    });
    dropzone.addEventListener('dragover', (e) => { e.preventDefault(); dropzone.classList.add('dragover'); });
    dropzone.addEventListener('dragleave', () => dropzone.classList.remove('dragover'));
    dropzone.addEventListener('drop', (e) => {
      e.preventDefault();
      dropzone.classList.remove('dragover');
      if (e.dataTransfer.files?.[0]) handleWallpaperFile(e.dataTransfer.files[0]);
    });

    const fontDrop = document.getElementById('fontDropzone');
    const fontInput = document.getElementById('fontFileInput');
    fontDrop.addEventListener('click', () => fontInput.click());
    fontInput.addEventListener('change', (e) => {
      if (e.target.files?.[0]) handleFontFile(e.target.files[0]);
      fontInput.value = '';
    });
    fontDrop.addEventListener('dragover', (e) => { e.preventDefault(); fontDrop.classList.add('dragover'); });
    fontDrop.addEventListener('dragleave', () => fontDrop.classList.remove('dragover'));
    fontDrop.addEventListener('drop', (e) => {
      e.preventDefault();
      fontDrop.classList.remove('dragover');
      if (e.dataTransfer.files?.[0]) handleFontFile(e.dataTransfer.files[0]);
    });

    document.getElementById('customCssInput').addEventListener('input', (e) => {
      state.theme.customCss = e.target.value;
      scheduleSave();
    });

    document.getElementById('btnCopyCss').addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(state.generatedCss || '');
        toast('CSS скопирован в буфер', 'ok');
      } catch (_) {
        toast('Не удалось скопировать', 'err');
      }
    });

    document.getElementById('btnExportTheme').addEventListener('click', () => {
      const blob = new Blob([JSON.stringify(state.theme, null, 2)], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `${(state.theme.name || 'agy-theme').toLowerCase().replace(/[^a-z0-9-_]+/g, '-')}.agytheme.json`;
      a.click();
      URL.revokeObjectURL(a.href);
      toast('Тема экспортирована', 'ok');
    });

    const importInput = document.getElementById('importFileInput');
    document.getElementById('btnImportTheme').addEventListener('click', () => importInput.click());
    importInput.addEventListener('change', (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const parsed = JSON.parse(String(reader.result));
          state.theme = { ...state.theme, ...parsed };
          renderFonts();
          syncControlsFromTheme();
          renderPresets();
          renderLivePreview();
          scheduleSave();
          toast('Тема импортирована', 'ok');
        } catch (_) {
          toast('Некорректный JSON-файл темы', 'err');
        }
      };
      reader.readAsText(file);
      importInput.value = '';
    });

    document.getElementById('btnOpenThemeDir').addEventListener('click', async () => {
      try { await api('/api/open-theme-dir', { method: 'POST' }); } catch (_) {}
    });

    document.getElementById('btnPatch').addEventListener('click', async () => {
      const btn = document.getElementById('btnPatch');
      btn.disabled = true;
      try {
        await api('/api/theme', { method: 'POST', body: JSON.stringify(state.theme) });
        const resp = await api('/api/patch', { method: 'POST' });
        state.status = resp.status;
        renderStatus();
        if (resp.mode === 'staged') {
          toast('Патч готов! Перезапускаю Antigravity для применения...', 'ok');
          await api('/api/restart', { method: 'POST' });
          setTimeout(async () => {
            try {
              state.status = await api('/api/status');
              renderStatus();
              if (state.status?.patched && !state.status?.hasStaged) {
                toast('Патч применён! Live Sync активен.', 'ok');
              }
            } catch (_) {}
          }, 4500);
        } else {
          toast(resp.message, 'ok');
        }
      } catch (err) {
        toast(`Ошибка патча: ${err.message}`, 'err');
      } finally {
        btn.disabled = false;
      }
    });

    document.getElementById('btnRestore').addEventListener('click', async () => {
      const btn = document.getElementById('btnRestore');
      btn.disabled = true;
      try {
        const resp = await api('/api/restore', { method: 'POST' });
        state.status = resp.status;
        renderStatus();
        if (resp.mode === 'staged-restore') {
          toast('Оригинал подготовлен! Перезапускаю Antigravity...', 'ok');
          await api('/api/restart', { method: 'POST' });
          setTimeout(async () => {
            try {
              state.status = await api('/api/status');
              renderStatus();
            } catch (_) {}
          }, 4500);
        } else {
          toast(resp.message, 'ok');
        }
      } catch (err) {
        toast(`Ошибка восстановления: ${err.message}`, 'err');
      } finally {
        btn.disabled = false;
      }
    });

    document.getElementById('btnRestart').addEventListener('click', async () => {
      try {
        const resp = await api('/api/restart', { method: 'POST' });
        toast(resp.message, 'ok');
        setTimeout(async () => {
          try {
            state.status = await api('/api/status');
            renderStatus();
          } catch (_) {}
        }, 4200);
      } catch (err) {
        toast(`Ошибка перезапуска: ${err.message}`, 'err');
      }
    });
  }

  async function init() {
    bindEvents();
    try {
      const data = await api('/api/state');
      state = { ...state, ...data };
      renderStatus();
      renderPresets();
      renderWallpapers();
      renderFonts();
      renderDetectedVars();
      renderCssInspector();
      syncControlsFromTheme();
      renderLivePreview();
    } catch (err) {
      toast(`Не удалось загрузить состояние: ${err.message}`, 'err');
    }
  }

  init();
})();
