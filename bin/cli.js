#!/usr/bin/env node
'use strict';

const { spawn } = require('child_process');
const path = require('path');
const {
  inspectPatchStatus,
  patchAntigravity,
  restoreAntigravity,
  applyStagedAndRestart,
} = require('../lib/patcher');
const { loadSavedTheme, writeLiveThemeFiles } = require('../server');

const cmd = (process.argv[2] || 'open').toLowerCase();

function printHelp() {
  console.log(`
agy.studio — Visual Theme & Glassmorphism Studio for Antigravity 2.0

Usage:
  agy-studio             Start studio and open desktop app window
  agy-studio serve       Start local server without opening a window
  agy-studio patch       Install/update live theme patch (restarts Antigravity if running)
  agy-studio restore     Restore original unmodified Antigravity from backup
  agy-studio status      Show Antigravity installation & patch status
`);
}

if (cmd === '-h' || cmd === '--help' || cmd === 'help') {
  printHelp();
  process.exit(0);
}

if (cmd === 'status') {
  console.log(JSON.stringify(inspectPatchStatus(), null, 2));
  process.exit(0);
}

if (cmd === 'patch') {
  const theme = loadSavedTheme();
  writeLiveThemeFiles(theme);
  const res = patchAntigravity();
  console.log(res.message);
  if (res.mode === 'staged') {
    console.log('Applying staged patch & restarting Antigravity...');
    const r = applyStagedAndRestart();
    console.log(r.message);
  }
  process.exit(0);
}

if (cmd === 'restore') {
  const res = restoreAntigravity();
  console.log(res.message);
  if (res.mode === 'staged-restore') {
    console.log('Completing restore & restarting Antigravity...');
    const r = applyStagedAndRestart();
    console.log(r.message);
  }
  process.exit(0);
}

if (cmd === 'open' || cmd === 'serve') {
  const args = [path.join(__dirname, '..', 'server.js')];
  if (cmd === 'open') args.push('--open');
  const child = spawn(process.execPath, args, { stdio: 'inherit' });
  child.on('exit', (code) => process.exit(code ?? 0));
} else {
  console.error(`Unknown command: ${cmd}`);
  printHelp();
  process.exit(1);
}
