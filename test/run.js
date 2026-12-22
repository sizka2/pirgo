'use strict';
// Runs the test files side by side: they don't depend on each other.
const { spawn } = require('child_process');
const path = require('path');

const files = ['smoke.js', 'weather.js', 'sound.js', 'menu.js'];
Promise.all(files.map((f) => new Promise((resolve) => {
  spawn(process.execPath, [path.join(__dirname, f)], { stdio: 'inherit' }).on('close', (code) => {
    if (code) console.error('FAILED: test/' + f);
    resolve(code);
  });
}))).then((codes) => process.exit(codes.some(Boolean) ? 1 : 0));
