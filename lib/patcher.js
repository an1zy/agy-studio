'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync, spawn } = require('child_process');
const { readAsar, readFileFromAsar, writePatchedAsar, getEntry } = require('./asar');
const { buildInjectorSource } = require('./injectorPayload');

const PATCH_START = '/* AGY_THEME_STUDIO_START */';
const PATCH_END = '/* AGY_THEME_STUDIO_END */';
const PATCH_SNIPPET = `\n${PATCH_START}\ntry { require('./themeInjector'); } catch (e) { console.error('[ThemeStudio]', e); }\n${PATCH_END}\n`;

const THEME_DIR = path.join(os.homedir(), '.antigravity-theme');
const WALLPAPERS_DIR = path.join(THEME_DIR, 'wallpapers');
const FONTS_DIR = path.join(THEME_DIR, 'fonts');
const THEME_JSON_PATH = path.join(THEME_DIR, 'theme.json');
const THEME_CSS_PATH = path.join(THEME_DIR, 'theme.css');
const WINDOW_CFG_PATH = path.join(THEME_DIR, 'window.json');
const DETECTED_VARS_PATH = path.join(THEME_DIR, 'detected-vars.json');

function ensureThemeDirs() {
  fs.mkdirSync(THEME_DIR, { recursive: true });
  fs.mkdirSync(WALLPAPERS_DIR, { recursive: true });
  fs.mkdirSync(FONTS_DIR, { recursive: true });
}

/**
 * Auto-detect Antigravity 2.0 installation directory across Windows, macOS, and Linux.
 */
function findAntigravityInstall(customPath) {
  const candidates = [];
  if (customPath) candidates.push(customPath);

  if (process.platform === 'win32') {
    const localAppData = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
    const programFiles = process.env.ProgramFiles || 'C:\\Program Files';
    candidates.push(
      path.join(localAppData, 'Programs', 'antigravity'),
      path.join(localAppData, 'Programs', 'Antigravity'),
      path.join(localAppData, 'antigravity'),
      path.join(programFiles, 'Antigravity'),
      path.join(programFiles, 'antigravity')
    );
  } else if (process.platform === 'darwin') {
    candidates.push(
      '/Applications/Antigravity.app/Contents',
      path.join(os.homedir(), 'Applications', 'Antigravity.app', 'Contents')
    );
  } else {
    candidates.push(
      '/opt/Antigravity',
      '/opt/antigravity',
      '/usr/lib/antigravity',
      '/usr/share/antigravity',
      path.join(os.homedir(), '.local', 'share', 'antigravity'),
      path.join(os.homedir(), 'Applications', 'antigravity')
    );
  }

  for (const dir of candidates) {
    if (!dir) continue;
    const resourcesDir = process.platform === 'darwin'
      ? path.join(dir, 'Resources')
      : path.join(dir, 'resources');
    const asarPath = path.join(resourcesDir, 'app.asar');
    if (fs.existsSync(asarPath)) {
      let exePath = null;
      if (process.platform === 'win32') {
        const p = path.join(dir, 'Antigravity.exe');
        if (fs.existsSync(p)) exePath = p;
      } else if (process.platform === 'darwin') {
        const p = path.join(dir, 'MacOS', 'Antigravity');
        if (fs.existsSync(p)) exePath = p;
      } else {
        for (const binName of ['antigravity', 'Antigravity']) {
          const p = path.join(dir, binName);
          if (fs.existsSync(p)) { exePath = p; break; }
        }
      }
      return {
        installDir: dir,
        exePath,
        resourcesDir,
        asarPath,
        backupPath: path.join(resourcesDir, 'app.asar.original.bak'),
        stagedPath: path.join(resourcesDir, 'app.asar.staged'),
      };
    }
  }
  return null;
}

function isAntigravityRunning() {
  try {
    if (process.platform === 'win32') {
      const out = execFileSync('tasklist', ['/FI', 'IMAGENAME eq Antigravity.exe', '/NH'], {
        encoding: 'utf8',
        windowsHide: true,
      });
      return out.toLowerCase().includes('antigravity.exe');
    }
    const out = execFileSync('pgrep', ['-fi', 'antigravity'], { encoding: 'utf8' });
    return out.trim().length > 0;
  } catch (_) {
    return false;
  }
}

/**
 * Inspect whether app.asar is currently patched by Theme Studio.
 */
function inspectPatchStatus(customPath) {
  const info = findAntigravityInstall(customPath);
  if (!info) {
    return {
      found: false,
      patched: false,
      hasBackup: false,
      hasStaged: false,
      running: false,
      error: 'Antigravity installation not found automatically.',
    };
  }

  let patched = false;
  let error = null;
  try {
    const asarObj = readAsar(info.asarPath);
    const hasInjector = Boolean(getEntry(asarObj.header, 'dist/themeInjector.js'));
    const mainBuf = readFileFromAsar(asarObj, 'dist/main.js');
    const mainText = mainBuf ? mainBuf.toString('utf8') : '';
    patched = hasInjector && mainText.includes(PATCH_START);
  } catch (err) {
    error = err.message;
  }

  return {
    found: true,
    installDir: info.installDir,
    exePath: info.exePath,
    asarPath: info.asarPath,
    patched,
    hasBackup: fs.existsSync(info.backupPath),
    hasStaged: fs.existsSync(info.stagedPath),
    running: isAntigravityRunning(),
    themeDir: THEME_DIR,
    error,
  };
}

function stripPatchMarker(mainJsText) {
  const regex = new RegExp(
    `\\r?\\n?${PATCH_START.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}[\\s\\S]*?${PATCH_END.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\r?\\n?`,
    'g'
  );
  return mainJsText.replace(regex, '');
}

/**
 * Build a patched ASAR file from sourceAsarPath to targetAsarPath.
 */
function buildPatchedAsarFile(sourceAsarPath, targetAsarPath) {
  const asarObj = readAsar(sourceAsarPath);
  const mainBuf = readFileFromAsar(asarObj, 'dist/main.js');
  if (!mainBuf) {
    throw new Error('Could not find dist/main.js inside app.asar');
  }
  const cleanMain = stripPatchMarker(mainBuf.toString('utf8'));
  const patchedMain = cleanMain + PATCH_SNIPPET;
  const injectorCode = buildInjectorSource();

  writePatchedAsar(sourceAsarPath, targetAsarPath, {
    'dist/main.js': Buffer.from(patchedMain, 'utf8'),
    'dist/themeInjector.js': Buffer.from(injectorCode, 'utf8'),
  });
}

/**
 * Patch Antigravity's app.asar.
 * If Antigravity is running on Windows (locking app.asar), stages the patched ASAR
 * so the user can finish applying with 1-click "Apply & Restart".
 */
function patchAntigravity(customPath) {
  const info = findAntigravityInstall(customPath);
  if (!info) throw new Error('Antigravity installation not found.');

  // Always preserve a pristine backup on first patch
  if (!fs.existsSync(info.backupPath)) {
    fs.copyFileSync(info.asarPath, info.backupPath);
  }

  const baseSource = fs.existsSync(info.backupPath) ? info.backupPath : info.asarPath;
  buildPatchedAsarFile(baseSource, info.stagedPath);

  // Try immediate swap if Antigravity isn't holding a file lock
  try {
    fs.renameSync(info.stagedPath, info.asarPath);
    return {
      ok: true,
      mode: 'applied',
      message: 'Antigravity patched successfully! Start or restart Antigravity to activate live theming.',
    };
  } catch (err) {
    if (err.code === 'EBUSY' || err.code === 'EPERM' || err.code === 'EACCES') {
      return {
        ok: true,
        mode: 'staged',
        message: 'Patch built and staged! Click "Finish & Restart Antigravity" to apply while Antigravity briefly restarts.',
      };
    }
    throw err;
  }
}

/**
 * Restore original app.asar from backup (or strip patch cleanly).
 */
function restoreAntigravity(customPath) {
  const info = findAntigravityInstall(customPath);
  if (!info) throw new Error('Antigravity installation not found.');

  if (fs.existsSync(info.stagedPath)) {
    try { fs.unlinkSync(info.stagedPath); } catch (_) {}
  }

  if (fs.existsSync(info.backupPath)) {
    try {
      fs.copyFileSync(info.backupPath, info.asarPath);
      return {
        ok: true,
        mode: 'restored',
        message: 'Original Antigravity restored from backup!',
      };
    } catch (err) {
      if (err.code === 'EBUSY' || err.code === 'EPERM' || err.code === 'EACCES') {
        fs.copyFileSync(info.backupPath, info.stagedPath);
        return {
          ok: true,
          mode: 'staged-restore',
          message: 'Original backup staged! Click "Finish & Restart Antigravity" to complete restore.',
        };
      }
      throw err;
    }
  }

  // Fallback: unpatch in place by stripping hook
  const asarObj = readAsar(info.asarPath);
  const mainBuf = readFileFromAsar(asarObj, 'dist/main.js');
  if (!mainBuf) throw new Error('dist/main.js missing in app.asar');
  const cleanMain = stripPatchMarker(mainBuf.toString('utf8'));
  writePatchedAsar(info.asarPath, info.stagedPath, {
    'dist/main.js': Buffer.from(cleanMain, 'utf8'),
    'dist/themeInjector.js': null,
  });

  try {
    fs.renameSync(info.stagedPath, info.asarPath);
    return { ok: true, mode: 'restored', message: 'Theme Studio hook removed cleanly.' };
  } catch (err) {
    if (err.code === 'EBUSY' || err.code === 'EPERM' || err.code === 'EACCES') {
      return {
        ok: true,
        mode: 'staged-restore',
        message: 'Clean archive staged! Click "Finish & Restart Antigravity" to finish restoring.',
      };
    }
    throw err;
  }
}

/**
 * Spawn a detached PowerShell helper that gracefully closes Antigravity,
 * swaps app.asar.staged -> app.asar if present, and relaunches Antigravity.exe.
 */
function applyStagedAndRestart(customPath) {
  const info = findAntigravityInstall(customPath);
  if (!info || !info.exePath) {
    throw new Error('Antigravity executable path not found.');
  }

  ensureThemeDirs();

  if (process.platform !== 'win32') {
    const shEscape = (s) => `'${String(s).replace(/'/g, "'\\''")}'`;
    const launchCmd = process.platform === 'darwin'
      ? `open -a ${shEscape(info.installDir.replace(/\/Contents$/, ''))}`
      : `${shEscape(info.exePath)} >/dev/null 2>&1 &`;
    const sh = [
      'pkill -fi antigravity || true',
      'sleep 1.5',
      `if [ -f ${shEscape(info.stagedPath)} ]; then mv -f ${shEscape(info.stagedPath)} ${shEscape(info.asarPath)}; fi`,
      launchCmd,
    ].join('\n');
    const child = spawn('sh', ['-c', sh], { detached: true, stdio: 'ignore' });
    child.unref();
    return { ok: true, message: 'Restarting Antigravity and applying patch...' };
  }

  const logPath = path.join(THEME_DIR, 'patch-restart.log');
  const scriptPath = path.join(THEME_DIR, 'apply-staged.ps1');

  const psEscape = (s) => `'${String(s).replace(/'/g, "''")}'`;
  const script = [
    '$ErrorActionPreference = "SilentlyContinue"',
    `$log = ${psEscape(logPath)}`,
    `$asar = ${psEscape(info.asarPath)}`,
    `$staged = ${psEscape(info.stagedPath)}`,
    `$exe = ${psEscape(info.exePath)}`,
    'Set-Content -LiteralPath $log -Value ("[" + (Get-Date -Format o) + "] Starting staged swap...")',
    'Get-Process -Name "Antigravity" | ForEach-Object { $_.CloseMainWindow() | Out-Null }',
    'Start-Sleep -Milliseconds 1200',
    'Get-Process -Name "Antigravity" | Stop-Process -Force',
    'for ($w = 0; $w -lt 30; $w++) {',
    '  if (-not (Get-Process -Name "Antigravity")) { break }',
    '  Start-Sleep -Milliseconds 250',
    '}',
    'Start-Sleep -Milliseconds 500',
    'if (Test-Path -LiteralPath $staged) {',
    '  $swapped = $false',
    '  for ($i = 0; $i -lt 25; $i++) {',
    '    try {',
    '      Move-Item -LiteralPath $staged -Destination $asar -Force -ErrorAction Stop',
    '      $swapped = $true',
    '      break',
    '    } catch {',
    '      Add-Content -LiteralPath $log -Value ("Retry " + $i + ": " + $_.Exception.Message)',
    '      Start-Sleep -Milliseconds 350',
    '    }',
    '  }',
    '  Add-Content -LiteralPath $log -Value ("Swap result: " + $swapped)',
    '}',
    'Start-Process -FilePath $exe',
  ].join('\r\n');

  fs.writeFileSync(scriptPath, script, 'utf8');

  const child = spawn(
    'powershell.exe',
    ['-NoProfile', '-WindowStyle', 'Hidden', '-ExecutionPolicy', 'Bypass', '-File', scriptPath],
    { detached: true, stdio: 'ignore', windowsHide: true }
  );
  child.unref();

  return {
    ok: true,
    message: 'Перезапуск Antigravity и применение патча...',
  };
}

module.exports = {
  THEME_DIR,
  WALLPAPERS_DIR,
  FONTS_DIR,
  THEME_JSON_PATH,
  THEME_CSS_PATH,
  WINDOW_CFG_PATH,
  DETECTED_VARS_PATH,
  PATCH_START,
  PATCH_END,
  ensureThemeDirs,
  findAntigravityInstall,
  inspectPatchStatus,
  buildPatchedAsarFile,
  patchAntigravity,
  restoreAntigravity,
  applyStagedAndRestart,
};
