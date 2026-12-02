/* Effetti 3D comuni (assets/qz.js + assets/qz.css): la modalità leggera esiste
   e spegne le animazioni, il menu Giochi ha la scelta Automatici/Pieni/Leggeri,
   e ogni animazione a cui è legato un suono esiste davvero in un file *3d.css. */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const js = fs.readFileSync(path.join(root, 'assets', 'qz.js'), 'utf8');
const css = fs.readFileSync(path.join(root, 'assets', 'qz.css'), 'utf8');

test('qz.js: QZ.effects con scelta auto/full/lite e reducedMotion vero in modalità leggera', () => {
    assert.match(js, /QZ\.effects = \(function/);
    assert.match(js, /'qz\.fx'/);
    assert.match(js, /if \(QZ\.effects\.lite\(\)\) return true;/);
    for (const m of ['auto', 'full', 'lite']) assert.match(js, new RegExp(`data-fx="${m}"`), m);
});

test('qz.css: html.qz-lite spegne animazioni e transizioni, #app non allarga la pagina', () => {
    assert.match(css, /html\.qz-lite \*, html\.qz-lite \*::before, html\.qz-lite \*::after \{[^}]*animation-duration: 1ms !important/);
    assert.match(css, /#app \{ overflow-x: clip; \}/);
});

test('qz.js: ogni animazione con suono esiste in un file *3d.css', () => {
    const all = fs.readdirSync(path.join(root, 'assets')).filter((f) => f.endsWith('3d.css'))
        .map((f) => fs.readFileSync(path.join(root, 'assets', f), 'utf8')).join('\n');
    const block = js.match(/var SFX3D = \{([\s\S]*?)\};/);
    assert.ok(block, 'mappa SFX3D');
    const names = [...block[1].matchAll(/'([^']+)'/g)].flatMap((x) => x[1].split(' '));
    assert.ok(names.length > 50);
    for (const n of names) assert.match(all, new RegExp(`@keyframes ${n}\\s*\\{`), n);
    for (const k of ['flip', 'swish', 'drop', 'tap', 'coinSoft', 'tear', 'rise', 'rattle']) assert.match(js, new RegExp(`\\b${k}: function`), k);
});
