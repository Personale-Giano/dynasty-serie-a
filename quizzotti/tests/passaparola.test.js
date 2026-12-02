/* Passaparola (assets/db-passaparola.js + assets/games/passaparola.js): ogni
   lettera ha abbastanza voci per ogni difficoltà, le risposte rispettano la
   lettera, l'indizio non svela la risposta; la logica pura (controllo della
   risposta scritta, ruota, classifica, salvataggio) fa quello che deve. */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const { passaparolaData: D } = require(path.join(root, 'assets', 'db-passaparola.js'));
const core = require(path.join(root, 'assets', 'games', 'passaparola.js'));

test('db-passaparola.js: 21 lettere, per ognuna almeno 6 facili, 6 medie e 4 difficili', () => {
    const letters = core.letters(D);
    assert.equal(letters.join(''), 'ABCDEFGHILMNOPQRSTUVZ');
    for (const l of letters) {
        const x = D.filter((e) => e.l === l);
        assert.ok(x.filter((e) => e.d === 1).length >= 6, l + ' facili');
        assert.ok(x.filter((e) => e.d === 2).length >= 6, l + ' medie');
        assert.ok(x.filter((e) => e.d === 3).length >= 4, l + ' difficili');
    }
});

test('db-passaparola.js: la risposta rispetta la lettera e l\'indizio non la contiene', () => {
    const seen = new Set();
    for (const e of D) {
        const n = core.norm(e.a), l = e.l.toLowerCase();
        assert.ok(['inizia', 'contiene'].includes(e.t), e.a);
        assert.ok([1, 2, 3].includes(e.d), e.a);
        if (e.t === 'inizia') assert.ok(n.startsWith(l), `${e.l}: «${e.a}» non inizia con la lettera`);
        else assert.ok(!n.startsWith(l) && n.includes(l), `${e.l}: «${e.a}» non contiene la lettera (o ci inizia)`);
        assert.ok(e.q.length >= 15 && e.q.length <= 130, `indizio troppo corto o lungo: ${e.q}`);
        assert.ok(!e.q.split(/[^\p{L}\p{N}]+/u).map(core.norm).includes(n), `l'indizio svela la risposta: ${e.q}`);
        assert.ok(Array.isArray(e.alt), e.a);
        const k = e.l + '|' + n;
        assert.ok(!seen.has(k), 'risposta ripetuta: ' + k);
        seen.add(k);
    }
});

test('passaparola.js: la risposta scritta si accetta con le forme alternative e un errore di battitura', () => {
    const e = { a: 'Del Piero', alt: ['Alessandro Del Piero', 'Pinturicchio'] };
    assert.ok(core.check(e, 'del piero'));
    assert.ok(core.check(e, 'DELPIERO'));
    assert.ok(core.check(e, 'Pinturicchio'));
    assert.ok(core.check(e, 'del pierro'));
    assert.ok(!core.check(e, 'Totti'));
    assert.ok(!core.check(e, ''));
    assert.ok(core.check({ a: 'Bernabéu', alt: [] }, 'bernabeu'));
    // parole corte: nessuna tolleranza
    assert.ok(!core.check({ a: 'Pirlo', alt: [] }, 'Pir'));
    assert.ok(!core.check({ a: 'Ibra', alt: [] }, 'Ibro'));
});

test('passaparola.js: la ruota va avanti sulle lettere da fare e torna su quelle passate', () => {
    const w = 'ABCDE'.split('').map((l) => ({ l, st: 'todo' }));
    assert.equal(core.next(w, 0), 1);
    w[1].st = 'ok'; w[2].st = 'pass';
    assert.equal(core.next(w, 0), 2);
    w[2].st = 'ko'; w[3].st = 'ok'; w[4].st = 'ko';
    assert.equal(core.next(w, 4), 0);
    w[0].st = 'ok';
    assert.equal(core.next(w, 0), -1);
});

test('passaparola.js: la difficoltà segue il livello', () => {
    assert.equal(core.pickLevel(1, 0.1), 1);
    assert.equal(core.pickLevel(1, 0.99), 2);
    assert.equal(core.pickLevel(3, 0.01), 2);
    assert.equal(core.pickLevel(3, 0.9), 3);
    assert.equal(core.pickLevel(2, 0.95), 3);
});

test('passaparola.js: classifica e turni', () => {
    const p = [{ name: 'A', ok: 10, ko: 3, time: 5, done: true }, { name: 'B', ok: 10, ko: 1, time: 0, done: false }, { name: 'C', ok: 12, ko: 9, time: 0, done: false }];
    assert.deepEqual(core.rank(p).map((x) => x.name), ['C', 'B', 'A']);
    assert.equal(core.nextPlayer(p, 1), 2);
    assert.equal(core.nextPlayer(p, 2), 1);
    p[1].done = true;
    assert.equal(core.nextPlayer(p, 2), -1);
});

test('passaparola.js: una partita salvata rotta non si riprende', () => {
    const letters = core.letters(D);
    const wheel = letters.map((l) => ({ l, t: 'inizia', d: 1, q: 'q', a: 'a', alt: [], st: 'todo', said: '' }));
    const ok = { v: 1, active: 0, players: [{ name: 'A', time: 100, at: 0, wheel }] };
    assert.ok(core.validSave(ok, letters));
    assert.ok(!core.validSave(null, letters));
    assert.ok(!core.validSave(Object.assign({}, ok, { active: 3 }), letters));
    assert.ok(!core.validSave({ v: 1, active: 0, players: [{ name: 'A', time: 100, at: 0, wheel: wheel.slice(1) }] }, letters));
});

test('Passaparola.html: carica motore, database e gioco, ha la ruota e i tasti', () => {
    const html = fs.readFileSync(path.join(root, 'Passaparola.html'), 'utf8');
    assert.match(html, /<body data-game="passaparola">/);
    assert.match(html, /assets\/db-passaparola\.js/);
    assert.match(html, /assets\/games\/passaparola\.js/);
    for (const id of ['ring', 'clue', 'ok-btn', 'ko-btn', 'pass-btn', 'guess', 'go-btn', 'end-host']) assert.match(html, new RegExp(`id="${id}"`), id);
});

/* Dicembre 2026: casi limite del turno (controllati sul sorgente: la parte col DOM non gira in Node). */
test('passaparola.js: tempo scaduto durante la pausa della giusta, partita ripresa col tempo vero', () => {
    const js = fs.readFileSync(path.join(root, 'assets', 'games', 'passaparola.js'), 'utf8');
    // dopo «Tempo!» la lettera dopo non deve riapparire, ne' si puo' giudicare per chi ha finito
    assert.match(js, /S\.phase === 'wait' && cur\(\) === p && !p\.done\) \{ S\.phase = 'play'; showLetter\(\);/);
    assert.match(js, /function judge\(kind\) \{\s*if \(S\.phase !== 'play' \|\| cur\(\)\.done\) return;/);
    // il salvataggio dopo ogni risposta (e a scheda nascosta) porta il tempo del cronometro
    assert.match(js, /syncTime\(\);\s*save\(\);/);
    assert.match(js, /addEventListener\('pagehide', saveNow\)/);
    // chiusa a mano mentre il turno passava: niente schermata del turno sopra la classifica
    assert.match(js, /if \(S\.phase === 'done'\) return;\s*\/\/ chiusa a mano/);
});
