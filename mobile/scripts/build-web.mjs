// Builds the web version (iPhones) into dist-web/ and
// prepares it for Cloudflare Pages.
//
// Cloudflare's upload skips every folder called node_modules, and Expo puts
// the offline database engine (wa-sqlite .wasm) under assets/node_modules/.
// So after the export that folder is renamed to assets/pkg/ and every file
// that names the old path is rewritten.
//
// Run from mobile/:  node scripts/build-web.mjs
// Then upload:       npx wrangler pages deploy dist-web --project-name vinetrace --branch main

import { execSync } from 'node:child_process';
import { cpSync, existsSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const OUT = 'dist-web';
const OLD = '/assets/node_modules/';
const NEW = '/assets/pkg/';

execSync(`npx expo export --platform web --output-dir ${OUT} --clear`, { stdio: 'inherit' });

// Copy, then remove: a plain rename is refused on Windows while the folder
// is still being scanned right after the export.
const from = join(OUT, 'assets', 'node_modules');
if (existsSync(from)) {
  cpSync(from, join(OUT, 'assets', 'pkg'), { recursive: true });
  rmSync(from, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 });
}

let rewritten = 0;
const walk = (dir) => {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) walk(path);
    else if (/\.(js|html|json|css)$/.test(name)) {
      const text = readFileSync(path, 'utf8');
      if (text.includes(OLD)) {
        writeFileSync(path, text.split(OLD).join(NEW));
        rewritten += 1;
      }
    }
  }
};
walk(OUT);

// Words on the page while the app downloads, and if it cannot start at all
// (weak signal, or a browser too old to read it). React replaces them.
const page = join(OUT, 'index.html');
const html = readFileSync(page, 'utf8');
const words = `<div id="root"><div id="wait" style="margin:auto;padding:24px;max-width:480px;font:17px/1.5 -apple-system,Roboto,sans-serif;color:#33302e">Opening VineTrace&hellip;</div></div>
  <script>
    (function () {
      function say(text) { var w = document.getElementById('wait'); if (w) w.textContent = text; }
      window.addEventListener('error', function (e) {
        if (e.target && e.target.tagName === 'SCRIPT') say('The app could not be downloaded. Check the internet, then open this page again.');
        else say('The app could not start in this browser. Update the phone or browser and try again. (' + (e.message || 'unknown') + ')');
      }, true);
      setTimeout(function () { say('Still opening. The internet looks slow here. Please wait, or open this page again.'); }, 15000);
    })();
  </script>`;
if (html.split('<div id="root"></div>').length !== 2) throw new Error('index.html changed: no empty root to fill');
writeFileSync(page, html.replace('<div id="root"></div>', words));

const left = [];
const find = (dir) => {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (name === 'node_modules') left.push(path);
    else if (statSync(path).isDirectory()) find(path);
  }
};
find(OUT);
if (left.length) throw new Error(`Still a node_modules folder in the build: ${left.join(', ')}`);
console.log(`Web build ready in ${OUT}/ (${rewritten} file(s) pointed at ${NEW}).`);
