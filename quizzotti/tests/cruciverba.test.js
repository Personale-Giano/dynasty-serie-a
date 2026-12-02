/* Il cruciverba del pallone: controlli sul gioco (assets/games/cruciverba.js)
   e sulle schede. L'integrita' completa delle griglie e l'impronta delle
   schede pubblicate stanno in tests/db-integrity.test.js. */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');
const GAME = fs.readFileSync(path.join(ROOT, 'assets', 'games', 'cruciverba.js'), 'utf8');
const { cruciverbaSchede, cruciverbaErrata } = require(path.join(ROOT, 'assets', 'cruciverba-schede.js'));
const { cruciverba } = require(path.join(ROOT, 'assets', 'db-cruciverba.js'));

test('cruciverba.js compila', () => {
    assert.doesNotThrow(() => new vm.Script(GAME, { filename: 'cruciverba.js' }));
});

test('la chiave dei progressi non cambia (i giocatori non perdono le schede fatte)', () => {
    assert.match(GAME, /STORE_KEY = 'qz\.cruciverba\.v3'/);
});

test('la pagina carica schede e gioco, nell\'ordine giusto', () => {
    const html = fs.readFileSync(path.join(ROOT, 'Cruciverba.html'), 'utf8');
    const i = html.indexOf('assets/cruciverba-schede.js'), j = html.indexOf('assets/games/cruciverba.js');
    assert.ok(i > 0 && j > i, 'cruciverba-schede.js va caricato prima del gioco');
    assert.ok(!html.includes('db-cruciverba.js'), 'il database completo non serve alla pagina: basta il file delle schede');
});

test('le correzioni (errata) riguardano parole delle schede e non contengono la risposta', () => {
    assert.equal(typeof cruciverbaErrata, 'object');
    const all = new Map(cruciverbaSchede.flatMap((p) => p.words.map((w) => [w.answer, w])));
    const norm = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/[^A-Z]/g, '');
    for (const [a, clue] of Object.entries(cruciverbaErrata)) {
        assert.ok(all.has(a), `${a} non e' in nessuna scheda`);
        assert.notEqual(clue, all.get(a).clue, `${a}: la correzione e' uguale all'originale`);
        assert.ok(clue.length <= 80 && !norm(clue).includes(a), `${a}: definizione corretta non valida`);
    }
});

test('ogni scheda ha i due versi, misure da telefono e numerazione senza buchi', () => {
    for (const p of cruciverbaSchede) {
        const dirs = new Set(p.words.map((w) => w.dir));
        assert.deepEqual([...dirs].sort(), ['A', 'D'], `N° ${p.n}: servono orizzontali e verticali`);
        assert.ok(p.w <= 15 && p.h <= 15, `N° ${p.n}: griglia troppo grande per 375 px`);
        const nums = [...new Set(p.words.map((w) => w.num))].sort((a, b) => a - b);
        assert.deepEqual(nums, nums.map((_, i) => i + 1), `N° ${p.n}: numeri non consecutivi`);
        // stesso numero e stesso verso: mai due definizioni
        const keys = p.words.map((w) => w.num + w.dir);
        assert.equal(new Set(keys).size, keys.length, `N° ${p.n}: due definizioni con lo stesso numero e verso`);
    }
});

test('ogni blocco di dieci schede (1-10, 11-20, 21-30...) ripassa i temi senza doppioni', () => {
    for (let i = 0; i < cruciverbaSchede.length; i += 10) {
        const block = cruciverbaSchede.slice(i, i + 10).map((p) => p.tema);
        assert.equal(new Set(block).size, block.length, `un tema compare due volte tra le schede ${i + 1}-${i + block.length}`);
    }
    const titles = cruciverbaSchede.map((p) => p.title);
    assert.equal(new Set(titles).size, titles.length, 'titoli ripetuti');
});

test('le parole delle schede sono tutte nel database', () => {
    const db = new Set(cruciverba.map((x) => x.answer));
    cruciverbaSchede.forEach((p) => p.words.forEach((w) => assert.ok(db.has(w.answer), `N° ${p.n}: ${w.answer} manca dal database`)));
});

test('il registro dice il vero: schede fisse da risolvere, non una griglia nuova a ogni partita', () => {
    const qz = fs.readFileSync(path.join(ROOT, 'assets', 'qz.js'), 'utf8');
    const line = qz.split('\n').find((l) => /id: 'cruciverba'/.test(l));
    assert.ok(line, 'manca il Cruciverba nel registro');
    assert.ok(!/griglia nuova/i.test(line), 'il registro promette una griglia nuova a ogni partita, ma le schede sono fisse');
    assert.match(line, /schede/i);
});

test('sul telefono la parola corrente sta in una striscia sopra la tastiera, con caselle tappabili', () => {
    const html = fs.readFileSync(path.join(ROOT, 'Cruciverba.html'), 'utf8');
    for (const id of ['xw-dock', 'xw-dcells', 'xw-dprev', 'xw-dnext', 'xw-dclue']) assert.ok(html.includes(`id="${id}"`), `manca #${id}`);
    // la striscia e' un doppione visivo: il lettore di schermo usa il campo nascosto
    assert.match(html, /class="xw-dock" id="xw-dock" aria-hidden="true"/);
    assert.match(html, /@media \(max-width: 979px\)[\s\S]*body\.xw-play \.xw-dock/);
    // si appoggia sulla tastiera (visualViewport) e la casella attiva resta in vista
    assert.match(GAME, /visualViewport/);
    assert.match(GAME, /function keepVisible\(\)/);
    assert.match(GAME, /document\.body\.appendChild\(dockEl\)/, 'la striscia va fuori dalla schermata animata, o "fixed" non tiene');
});

/* ---------- Dicembre 2026: la tavoletta in 3D ---------- */
test('3D: cruciverba3d.css dopo lo </style>, tavoletta piatta mentre si gioca, classi agganciate da cruciverba.js', () => {
    const html = fs.readFileSync(path.join(ROOT, 'Cruciverba.html'), 'utf8');
    assert.match(html, /<\/style>\s*<link rel="stylesheet" href="assets\/cruciverba3d\.css(\?v=[a-f0-9]+)?">\s*<\/head>/, 'cruciverba3d.css subito dopo lo </style> della head');
    const css = fs.readFileSync(path.join(ROOT, 'assets', 'cruciverba3d.css'), 'utf8');
    assert.match(css, /preserve-3d/);
    assert.match(css, /@media \(prefers-reduced-motion: reduce\)/);
    assert.doesNotMatch(css, /translateZ\(\s*-/, 'mai translateZ negativo');
    assert.doesNotMatch(css, /translate3d\([^)]*,[^,)]*,\s*-/, 'mai z negativo in translate3d');
    for (const cls of ['is-word', 'is-cur', 'is-typed', 'is-flip', 'is-goal', 'is-party', 'xw-dcell']) assert.ok(css.includes('.' + cls), `manca lo stile di .${cls}`);
    // durante il gioco niente inclinazioni: la griglia si legge e si tocca dritta
    const rule = (sel) => (css.match(new RegExp(sel.replace(/\./g, '\\.') + '\\s*\\{([^}]*)\\}')) || [])[1] || '';
    assert.ok(rule('.xw-grid'), 'manca la regola della tavoletta');
    assert.doesNotMatch(rule('.xw-grid'), /rotate/, 'la tavoletta non va inclinata mentre si gioca');
    assert.doesNotMatch(rule('.xw-cell.is-word') + rule('.xw-cell.is-cur'), /rotate|scale/, 'la parola selezionata si alza soltanto');
    // le animazioni sulle tessere non restano appese: finite, torna il sollevamento della parola
    assert.doesNotMatch(css, /xw3-(flip|stamp|party)[^;]*\bboth\b/, 'fill-mode both terrebbe ferma la trasformazione finale');
    // agganci in cruciverba.js: protetti per i test (vm) e per "riduci movimento"
    for (const fn of ['flip3d', 'party3d']) assert.match(GAME, new RegExp(`function ${fn}\\(`), `manca ${fn}()`);
    assert.match(GAME, /if \(gridEl\.classList\) gridEl\.classList\.remove\('is-party'\)/, 'una scheda nuova riparte con la tavoletta ferma');
    assert.match(GAME, /if \(!el \|\| !el\.classList \|\| !el\.style\) return;/);
    assert.match(GAME, /if \(QZ\.reducedMotion\(\) \|\| !gridEl\.classList\) return;/);
    // solo le parole chiuse da chi gioca (1), non quelle svelate dalla panchina (2)
    assert.match(GAME, /if \(S\.solved\[wi\] === 1\) fresh\.push\(wi\)/);
    assert.match(GAME, /flip3d\(fresh\)/);
    assert.match(GAME, /party3d\(\);\s*\/\/[^\n]*\n\s*finish\('win', QZ\.reducedMotion\(\) \? 600 : 2400\)/);
});

test('errata dicembre 2026: DAZN trasmette la Serie A dal 2018, tutta dal 2021 (la definizione lo dice giusto)', () => {
    assert.match(cruciverbaErrata.DAZN, /tutta la Serie A dal 2021/);
    assert.equal(cruciverba.find((x) => x.answer === 'DAZN').clue, cruciverbaErrata.DAZN);
    // le schede 1-20 restano senza correzioni nuove: solo KOSTIC e WANDA, gia' pubblicate
    const early = new Set(cruciverbaSchede.slice(0, 20).flatMap((p) => p.words.map((w) => w.answer)));
    assert.deepEqual(Object.keys(cruciverbaErrata).filter((a) => early.has(a)).sort(), ['KOSTIC', 'WANDA']);
});
