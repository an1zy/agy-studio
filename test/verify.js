'use strict';

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { readAsar, readFileFromAsar, getEntry, writePatchedAsar, computeIntegrity } = require('../lib/asar');
const { PRESETS, DEFAULT_THEME } = require('../lib/presets');
const { generateThemeCss } = require('../lib/cssGenerator');
const { buildInjectorSource } = require('../lib/injectorPayload');
const { findAntigravityInstall, buildPatchedAsarFile, PATCH_START } = require('../lib/patcher');
const { createServer } = require('../server');

async function httpGet(port, urlPath) {
  return new Promise((resolve, reject) => {
    http.get({ hostname: '127.0.0.1', port, path: urlPath }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, body: Buffer.concat(chunks).toString('utf8') }));
    }).on('error', reject);
  });
}

/**
 * Create a minimal valid Electron ASAR fixture for CI runners where Antigravity is not installed.
 */
function createSyntheticAsar(dstPath) {
  const pkgBuf = Buffer.from(JSON.stringify({ name: 'antigravity-fixture', version: '1.0.0' }), 'utf8');
  const mainBuf = Buffer.from('"use strict";\nconsole.log("fixture main");\n', 'utf8');
  const utilsBuf = Buffer.from('"use strict";\nmodule.exports = { getHubWindows: () => [] };\n', 'utf8');

  const header = {
    files: {
      'package.json': { size: pkgBuf.length, offset: '0', integrity: computeIntegrity(pkgBuf) },
      dist: {
        files: {
          'main.js': { size: mainBuf.length, offset: String(pkgBuf.length), integrity: computeIntegrity(mainBuf) },
          'utils.js': { size: utilsBuf.length, offset: String(pkgBuf.length + mainBuf.length), integrity: computeIntegrity(utilsBuf) },
        },
      },
    },
  };

  const jsonBuf = Buffer.from(JSON.stringify(header), 'utf8');
  const padLen = (4 - (jsonBuf.length % 4)) % 4;
  const innerPayloadSize = 4 + jsonBuf.length + padLen;
  const headerSize = innerPayloadSize + 4;
  const prefix = Buffer.alloc(16);
  prefix.writeUInt32LE(4, 0);
  prefix.writeUInt32LE(headerSize, 4);
  prefix.writeUInt32LE(innerPayloadSize, 8);
  prefix.writeUInt32LE(jsonBuf.length, 12);

  fs.writeFileSync(dstPath, Buffer.concat([prefix, jsonBuf, Buffer.alloc(padLen), pkgBuf, mainBuf, utilsBuf]));
}

async function run() {
  console.log('1. Validating injector payload JS syntax...');
  const injectorSrc = buildInjectorSource();
  new Function(injectorSrc);
  console.log(`   OK (${injectorSrc.length} chars)`);

  console.log('2. Validating CSS generation across all presets...');
  for (const preset of PRESETS) {
    const css = generateThemeCss(preset);
    assert(css.includes('--agy-ts-accent:'), `Preset ${preset.id} missing accent var`);
    assert(css.includes('body::before'), `Preset ${preset.id} missing backdrop layer`);
  }
  const imgCss = generateThemeCss(
    { ...DEFAULT_THEME, background: { ...DEFAULT_THEME.background, mode: 'image', imageFile: 'test.png' } },
    { wallpaperDataUri: 'data:image/png;base64,iVBORw0KGgo=' }
  );
  assert(imgCss.includes('data:image/png;base64,iVBORw0KGgo='), 'Wallpaper data URI not embedded');
  const offCss = generateThemeCss({ ...DEFAULT_THEME, enabled: false });
  assert(offCss.includes('disabled'), 'Disabled theme should emit disabled comment');
  console.log(`   OK (${PRESETS.length} presets + wallpaper + disabled mode verified)`);

  console.log('3. Testing pure-JS ASAR round-trip on an isolated temp copy...');
  const install = findAntigravityInstall();
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-ts-test-'));
  try {
    const tmpOrig = path.join(tmpDir, 'orig.asar');
    const tmpPatched = path.join(tmpDir, 'patched.asar');
    const tmpUnpatched = path.join(tmpDir, 'unpatched.asar');

    if (install && install.asarPath) {
      fs.copyFileSync(install.asarPath, tmpOrig);
      console.log('   Using local Antigravity app.asar copy');
    } else {
      createSyntheticAsar(tmpOrig);
      console.log('   Using synthetic ASAR fixture (CI mode)');
    }

    const origAsar = readAsar(tmpOrig);
    const origPkg = readFileFromAsar(origAsar, 'package.json');
    const origUtils = readFileFromAsar(origAsar, 'dist/utils.js');
    assert(origPkg && origUtils, 'Expected core files in orig.asar');

    buildPatchedAsarFile(tmpOrig, tmpPatched);
    const patchedAsar = readAsar(tmpPatched);
    const injEntry = getEntry(patchedAsar.header, 'dist/themeInjector.js');
    assert(injEntry, 'dist/themeInjector.js missing in patched archive');

    const patchedMainBuf = readFileFromAsar(patchedAsar, 'dist/main.js');
    const patchedInjBuf = readFileFromAsar(patchedAsar, 'dist/themeInjector.js');
    assert(patchedMainBuf.toString('utf8').includes(PATCH_START), 'Patch marker missing in dist/main.js');
    assert.strictEqual(patchedInjBuf.toString('utf8'), injectorSrc, 'Injector source mismatch');
    assert.strictEqual(
      computeIntegrity(patchedMainBuf).hash,
      getEntry(patchedAsar.header, 'dist/main.js').integrity.hash,
      'SHA256 integrity mismatch for dist/main.js'
    );

    assert(readFileFromAsar(patchedAsar, 'package.json').equals(origPkg), 'package.json altered!');
    assert(readFileFromAsar(patchedAsar, 'dist/utils.js').equals(origUtils), 'dist/utils.js altered!');

    writePatchedAsar(tmpPatched, tmpUnpatched, {
      'dist/main.js': readFileFromAsar(origAsar, 'dist/main.js'),
      'dist/themeInjector.js': null,
    });
    const unpatchedAsar = readAsar(tmpUnpatched);
    assert.strictEqual(getEntry(unpatchedAsar.header, 'dist/themeInjector.js'), null, 'themeInjector not removed');
    assert(readFileFromAsar(unpatchedAsar, 'dist/main.js').equals(readFileFromAsar(origAsar, 'dist/main.js')), 'dist/main.js not restored');
    console.log('   OK (binary ASAR patch, SHA256 integrity, untouched files & unpatch verified!)');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }

  console.log('4. Testing Theme Studio HTTP server & static assets...');
  const server = createServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  try {
    const rHome = await httpGet(port, '/');
    assert.strictEqual(rHome.status, 200);
    assert(rHome.body.includes('agy.studio'));

    const rCss = await httpGet(port, '/styles.css');
    assert.strictEqual(rCss.status, 200);

    const rJs = await httpGet(port, '/app.js');
    assert.strictEqual(rJs.status, 200);
    new Function(rJs.body);

    const rState = await httpGet(port, '/api/state');
    assert.strictEqual(rState.status, 200);
    const stateJson = JSON.parse(rState.body);
    assert(Array.isArray(stateJson.presets) && stateJson.presets.length >= 8);
    console.log(`   OK (all endpoints + client JS syntax verified on port ${port})`);
  } finally {
    server.close();
  }

  console.log('\nALL CHECKS PASSED!');
}

run().catch((err) => {
  console.error('VERIFICATION FAILED:', err);
  process.exit(1);
});
