/* ==========================================================================
   QUIZZOTTI v2 — Caduta Libera (domande a raffica sulle botole)
   Dati: assets/db-cadutalibera.js (`cadutaDomande`, {q, ok, ko:[2], cat, diff}).
   Il concorrente sta su una fila di 10 botole sotto il faro. Domande a
   raffica con tre risposte (giusta mescolata a ogni domanda), tempo corto.
   Giusta: montepremi + moltiplicatore della serie. Sbagliata o tempo scaduto:
   si apre una botola, dai bordi verso i piedi. Il "Passo" salta la domanda
   senza aprire botole ma azzera la serie, e si usa due volte a partita.
   Si arriva in fondo alle 15/25/40 domande oppure si cade: chi cade si
   porta a casa solo meta' del montepremi, chi arriva in fondo prende il
   premio arrivo (montepremi x1,5). «Mi fermo qui» tiene il 50% prima del
   primo traguardo (un terzo delle domande), il 75% fino al secondo (due
   terzi) e il 100% solo dopo: fermarsi presto non conviene, e in fondo il
   premio arrivo vale il rischio. Bonus velocita' proporzionale al tempo
   risparmiato sul ritmo, piu' ricco per i ritmi veloci. Difficolta' che sale
   (1 -> 3), QZ.Deck per non rivedere subito le stesse domande, record per
   lunghezza e ritmo (QZ.profile, modalita' '25-7').
   Sfida un amico (assets/sfida.js): il link porta lunghezza, ritmo e botole,
   il seme (ordine delle risposte) e le domande uscite; l'amico gioca le stesse,
   nello stesso ordine, senza toccare mazzo, record e statistiche.
   ========================================================================== */
/* global cadutaDomande */
(function () {
    'use strict';

    var $ = QZ.$;
    var GAME = 'cadutalibera';
    var KEYS = ['1', '2', '3'];
    var TILES = 10;
    // le botole si aprono dai bordi verso il centro: le ultime due sono sotto i piedi
    var ORDER = [0, 9, 1, 8, 2, 7, 3, 6, 5, 4];
    var PASSES = 2;
    var PACE_XP = { 10: 1, 7: 1.2, 5: 1.5 };
    var PACE_NAME = { 10: 'Calmo', 7: 'Svelto', 5: 'Lampo' };
    // bonus velocita' per ritmo: una quota fissa per il ritmo scelto piu' una parte proporzionale al
    // tempo avanzato (massima con la risposta istantanea). Tarati perche', a parita' di secondi
    // impiegati, Lampo renda sempre piu' di Svelto e Svelto piu' di Calmo.
    var SPEED_BASE = { 10: 0, 7: 200, 5: 500 };
    var SPEED_MAX = { 10: 600, 7: 900, 5: 1200 };
    var FINISH_BONUS = 1.5; // in piedi fino in fondo: montepremi x1,5
    var FALL_KEEP = 0.5;    // chi cade ne salva meta'
    var STATS_KEY = 'qz.caduta.stats';

    var deck = new QZ.Deck(GAME, cadutaDomande, function (d) { return d.q; });
    var SF = QZ.sfida || null;
    var CH = SF ? SF.read(GAME, cadutaDomande.length) : null;   // la sfida arrivata col link
    /** Le regole della sfida: '25-7-10' (domande, secondi, botole); valori strani -> quelli di base. */
    function chRules(opt) {
        var p = String(opt || '').split('-').map(Number);
        return { len: [15, 25, 40].indexOf(p[0]) >= 0 ? p[0] : 25, pace: [10, 7, 5].indexOf(p[1]) >= 0 ? p[1] : 7, floor: [10, 6, 3].indexOf(p[2]) >= 0 ? p[2] : 10 };
    }
    var set = Object.assign({ len: 25, pace: 7, floor: 10 }, QZ.store.get('qz.caduta.settings', {}) || {});
    // impostazioni salvate a mano o da una versione vecchia: si torna ai valori ammessi
    if ([15, 25, 40].indexOf(set.len) < 0) set.len = 25;
    if ([10, 7, 5].indexOf(set.pace) < 0) set.pace = 7;
    if ([10, 6, 3].indexOf(set.floor) < 0) set.floor = 10;
    var S = {};
    var timer = null;
    var starting = false;

    /* ---------- Markup statico ---------- */
    $('#start-btn').innerHTML = 'Fischio d\'inizio' + QZ.icon('arrow');
    $('#medal').innerHTML = QZ.icon('zap');
    $('#rules').innerHTML = [
        ['Tre risposte, pochi secondi.', 'Una sola è quella giusta, e le domande si fanno più cattive man mano.'],
        ['Sbagli o vai lungo col tempo?', 'Si apre una botola. Prima ai bordi, poi sempre più vicino ai tuoi piedi.'],
        ['Il Passo ti salva la botola,', 'ma azzera la serie. E ne hai solo due.'],
        ['Di fila vale di più:', 'con 3, 6 e 10 risposte giuste il montepremi va per 2, per 3 e per 5. E più tempo avanzi, più incassi: col ritmo Lampo il bonus velocità vale più del doppio che col Calmo.'],
        ['Senti le gambe tremare?', 'Con «Mi fermo qui» scendi quando vuoi, ma ti porti a casa il 50% del montepremi fino a un terzo delle domande, il 75% fino a due terzi e tutto solo dopo. Se cadi ne salvi la metà; se resti in piedi fino in fondo, premio arrivo: montepremi per 1,5.']
    ].map(function (r, i) {
        return '<li><span class="rules__n">' + (i + 1) + '</span><span><b>' + r[0] + '</b> ' + r[1] + '</span></li>';
    }).join('');
    $('#g-quit').innerHTML = QZ.icon('flag') + 'Mi fermo qui';

    function saveSet() { QZ.store.set('qz.caduta.settings', set); paintRecord(); }
    QZ.segmented($('#set-len'), [{ label: '15', value: 15 }, { label: '25', value: 25 }, { label: '40', value: 40 }], set.len, function (v) { set.len = v; saveSet(); });
    QZ.segmented($('#set-pace'), [{ label: 'Calmo · 10 s', value: 10 }, { label: 'Svelto · 7 s', value: 7 }, { label: 'Lampo · 5 s', value: 5 }], set.pace, function (v) { set.pace = v; saveSet(); });
    QZ.segmented($('#set-floor'), [{ label: '10 botole', value: 10 }, { label: '6 botole', value: 6 }, { label: '3 botole', value: 3 }], set.floor, function (v) { set.floor = v; saveSet(); });

    $('#g-answers').innerHTML = KEYS.map(function (k, i) {
        return '<button type="button" class="answer" data-i="' + i + '" style="--i:' + i + '"><span class="answer__key">' + k + '</span><span class="answer__text"></span></button>';
    }).join('');
    var answerEls = QZ.$$('#g-answers .answer');
    answerEls.forEach(function (el) {
        el.addEventListener('click', function () { pick(Number(el.dataset.i)); });
    });

    var floorHTML = '';
    for (var t = 0; t < TILES; t++) floorHTML += '<span class="cl-tile" style="--t:' + Math.abs(t - 4.5) * 2 + '"><i class="cl-door cl-door--l"></i><i class="cl-door cl-door--r"></i></span>';
    $('#g-floor').innerHTML = floorHTML;
    var tileEls = QZ.$$('#g-floor .cl-tile');

    $('#start-btn').addEventListener('click', start);
    $('#g-pass').addEventListener('click', pass);
    $('#g-quit').addEventListener('click', quit);

    document.addEventListener('keydown', function (e) {
        if (!S.active || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
        if (document.querySelector('.qz-modal, .qz-launcher.is-open')) return;
        var k = e.key.toUpperCase();
        var idx = k === '1' || k === 'A' ? 0 : k === '2' || k === 'B' ? 1 : k === '3' || k === 'C' ? 2 : -1;
        if (idx >= 0) { e.preventDefault(); pick(idx); }
        else if (k === 'P') { e.preventDefault(); pass(); }
        else if (e.key === 'Escape') { e.preventDefault(); quit(); }
    });

    paintRecord();

    /* ---------- Helper ---------- */
    function money(n) { return '€ ' + QZ.fmt(n); }
    function two(n) { return String(n).padStart(2, '0'); }
    function bests() { var b = QZ.store.get('qz.caduta.best', {}); return b && typeof b === 'object' ? b : {}; }
    /** Statistiche di carriera (chiave nuova: i record per lunghezza restano in qz.caduta.best). */
    function stats() {
        var s = QZ.store.get(STATS_KEY, null);
        return Object.assign({ games: 0, safe: 0, falls: 0, quits: 0, right: 0, asked: 0, bestStreak: 0, perfect: 0 }, s && typeof s === 'object' ? s : {});
    }
    /** Modalita' del record: lunghezza e ritmo (i secondi a domanda), es. '25-7'. */
    function recMode(len, pace) { return len + '-' + pace; }
    /** Bonus velocita': quota del ritmo + parte proporzionale al tempo risparmiato, arrotondato a 50 euro. */
    function speedBonus(rem, pace) {
        var frac = QZ.clamp(rem / pace, 0, 1);
        return Math.round(((SPEED_BASE[pace] || 0) + frac * (SPEED_MAX[pace] || 0)) / 50) * 50;
    }
    /** Quota del montepremi che si tiene fermandosi dopo `done` domande su `len`. */
    function keepShare(done, len) {
        return done >= Math.ceil((2 * len) / 3) ? 1 : done >= Math.ceil(len / 3) ? 0.75 : 0.5;
    }
    /** Domande da rispondere ancora per il prossimo traguardo (0 se si tiene gia' tutto). */
    function toNextStep(done, len) {
        var a = Math.ceil(len / 3), b = Math.ceil((2 * len) / 3);
        return done < a ? a - done : done < b ? b - done : 0;
    }
    function pct(share) { return Math.round(share * 100) + '%'; }
    function paintRecord() {
        var b = QZ.profile.best(GAME, recMode(set.len, set.pace));
        var old = bests()[set.len];
        var host = $('#start-record');
        var st = stats();
        var lines = [];
        var what = set.len + ' domande col ritmo ' + PACE_NAME[set.pace];
        lines.push(b != null ? 'Record su ' + what + ': <b>' + money(b) + '</b> portati a casa.'
            : 'Su ' + what + ' non hai ancora un record: è il momento buono.' +
                (old ? ' (Vecchio record su ' + set.len + ' domande, ritmi insieme: ' + money(old) + '.)' : ''));
        if (st.games) {
            lines.push(st.games + (st.games === 1 ? ' partita' : ' partite') + ' · ' + st.safe + ' in piedi fino in fondo · ' + st.falls + (st.falls === 1 ? ' caduta' : ' cadute') +
                ' · serie record ' + st.bestStreak + (st.asked ? ' · ' + Math.round(st.right * 100 / st.asked) + '% di risposte giuste' : ''));
        }
        host.innerHTML = lines.join('<br>');
    }
    function multFor(streak) { return streak >= 10 ? 5 : streak >= 6 ? 3 : streak >= 3 ? 2 : 1; }

    /** Difficolta' cercata alla domanda i: primo terzo facile, poi media, poi difficile. */
    function targetDiff(i, len) { return i < len / 3 ? 1 : i < (2 * len) / 3 ? 2 : 3; }

    function draw(i) {
        var want = targetDiff(i, S.len);
        var fresh = function (d) { return !S.used[d.q]; };
        var src = S.src || deck;
        var raw = src.draw(function (d) { return d.diff === want && fresh(d); }) ||
            src.draw(function (d) { return Math.abs(d.diff - want) === 1 && fresh(d); }) ||
            src.draw(fresh) || src.draw();
        S.used[raw.q] = true;
        var opts = S.rng ? SF.shuffle([raw.ok, raw.ko[0], raw.ko[1]], S.rng) : QZ.shuffle([raw.ok, raw.ko[0], raw.ko[1]]);
        return { raw: raw, text: raw.q, options: opts, correct: opts.indexOf(raw.ok) };
    }

    /* ---------- Suoni delle botole ---------- */
    function sfxTrap() {
        QZ.sound.tone(420, 0.09, 'square', 0.1);
        QZ.sound.tone(260, 0.3, 'sawtooth', 0.12, 0.06, 90);
        QZ.sound.noise(0.35, 0.22, 700, 0.05);
    }
    function sfxFall() {
        QZ.sound.tone(900, 1.1, 'sine', 0.16, 0, 70);
        QZ.sound.noise(0.9, 0.18, 1500, 0.1, 'bandpass');
        QZ.sound.tone(60, 0.5, 'sine', 0.3, 1.0, 30);
    }

    /* ---------- Il palco ---------- */
    function paintFloor() {
        var open = TILES - S.left;
        tileEls.forEach(function (el, i) {
            var pos = ORDER.indexOf(i);
            el.classList.toggle('is-open', pos < open);
            el.classList.toggle('is-next', pos === open && S.left > 0);
            el.classList.toggle('is-feet', (i === 4 || i === 5) && pos >= open);
        });
        var lb = $('#g-left');
        lb.textContent = S.left;
        lb.classList.toggle('is-low', S.left <= 2);
        $('#g-player').classList.toggle('is-wobble', S.left === 1 && !S.done);
    }

    function openTrap() {
        var i = ORDER[TILES - S.left];
        S.left--;
        sfxTrap();
        QZ.vibrate([60, 30, 90]);
        var stage = $('#g-stage');
        QZ.fx.replay(stage, 'is-red');
        paintFloor();
        if (tileEls[i]) tileEls[i].classList.remove('is-gone');
        var pl = $('#g-player');
        if (S.left > 0) QZ.fx.replay(pl, 'is-scare');
    }

    function paintTop(bump) {
        var shown = Math.min(S.i + 1, S.len);
        $('#g-n').innerHTML = two(shown) + '<small>/' + S.len + '</small>';
        var m = multFor(S.streak);
        $('#g-mult').innerHTML = 'serie ' + S.streak + ' · <b>x' + m + '</b>';
        if (bump) QZ.fx.pop($('#g-mult'));
        $('#g-pass').innerHTML = QZ.icon('skip') + 'Passo <b>' + S.passes + '</b>';
        $('#g-pass').disabled = !S.passes || !S.active;
        $('#g-pass').setAttribute('aria-label', 'Passo: ne restano ' + S.passes);
        // quanto ci si porta a casa fermandosi adesso
        var share = keepShare(S.i, S.len);
        $('#g-quit').innerHTML = QZ.icon('flag') + 'Mi fermo qui · <b>' + pct(share) + '</b>';
        $('#g-quit').setAttribute('aria-label', 'Mi fermo qui: tieni il ' + pct(share) + ' del montepremi');
    }

    function paintBank(from) {
        var el = $('#g-bank');
        if (from == null || from === S.bank) { el.textContent = money(S.bank); return; }
        QZ.fx.count(el, from, S.bank, 600, { prefix: '€ ' });
        QZ.fx.pop(el);
    }

    /* ---------- Flusso ---------- */
    /** kind 'sfida': regole e domande del link (CH), senza toccare mazzo, record e statistiche. */
    function start(kind) {
        if (starting) return;
        starting = true;
        var ch = kind === 'sfida' ? CH : null;
        var rules = ch ? chRules(ch.opt) : set;
        S = {
            len: rules.len, pace: rules.pace, floor: rules.floor,
            i: 0, left: rules.floor, passes: PASSES, streak: 0, bestStreak: 0,
            bank: 0, right: 0, log: [], used: {}, q: null, active: false, running: false, done: false
        };
        // il seme decide l'ordine delle risposte; le domande si annotano per la sfida
        S.ch = ch;
        S.seed = ch ? ch.seed : SF ? SF.newSeed() : 0;
        S.rng = SF ? SF.rng(S.seed) : null;
        S.src = SF ? SF.source(deck, cadutaDomande, ch, S.rng) : null;
        if (ch) SF.kickoff(ch, money(ch.score));
        if (timer) timer.destroy();
        timer = new QZ.Timer({
            seconds: S.pace, bar: $('#g-bar'), label: $('#g-clock'), warnAt: 0.5, dangerAt: 0.3,
            onSecond: function (s) {
                $('#g-board').classList.toggle('is-danger', s <= 3 && s > 0);
                if (s <= 3 && s > 0) QZ.sound.tick();
            },
            onExpire: function () { if (S.active) wrong(-1); }
        });
        // le botole gia' aperte del pavimento "crepato" o "sgretolato" sono buchi fin dall'inizio
        tileEls.forEach(function (el, i) { el.classList.toggle('is-gone', ORDER.indexOf(i) < TILES - S.left); });
        var pl = $('#g-player');
        pl.className = 'cl-player';
        $('#g-stage').classList.remove('is-falling', 'is-win');
        paintFloor();
        paintTop();
        paintBank();
        $('#g-qn').innerHTML = QZ.icon('ball') + 'Pronti';
        $('#g-cat').textContent = S.len + ' domande';
        $('#g-question').textContent = 'Stai fermo sulla botola. Arriva la prima.';
        $('#g-qcard').classList.remove('is-bad');
        $('#g-board').classList.remove('is-danger');
        answerEls.forEach(function (el) { el.className = 'answer'; el.disabled = true; el.querySelector('.answer__text').textContent = '…'; });
        QZ.show('s-game');
        QZ.sound.start();
        var g = S;
        setTimeout(function () {
            QZ.countdown(3, 'Via!').then(function () {
                starting = false;
                if (g !== S) return;
                S.running = true;
                load();
            });
        }, 350);
    }

    /** setTimeout legato alla partita in corso: se nel frattempo ne parte un'altra, non fa niente. */
    function later(fn, ms) {
        var g = S;
        setTimeout(function () { if (g === S && !S.done) fn(); }, ms);
    }

    function load() {
        if (S.done) return;
        if (S.paused) { S.pendingLoad = true; return; }
        S.q = draw(S.i);
        var lv = S.q.raw.diff;
        $('#g-qn').innerHTML = QZ.icon('zap') + 'Domanda ' + (S.i + 1) + ' · ' + (lv === 1 ? 'facile' : lv === 2 ? 'media' : 'tosta');
        $('#g-cat').textContent = S.q.raw.cat;
        var qe = $('#g-question');
        qe.textContent = S.q.text;
        QZ.fx.replay(qe);
        // la domanda arriva in profondita' (assets/cadutalibera3d.css)
        QZ.fx.replay($('#g-qcard'), 'is-in3d');
        $('#g-qcard').classList.remove('is-bad');
        $('#g-board').classList.remove('is-danger');
        answerEls.forEach(function (el, i) {
            el.className = 'answer';
            el.disabled = false;
            QZ.$$('.qz-mark, .qz-stamp', el).forEach(function (m) { m.remove(); });
            el.querySelector('.answer__text').textContent = S.q.options[i];
            QZ.fx.replay(el);
        });
        S.active = true;
        paintTop();
        QZ.say('Domanda ' + (S.i + 1) + ' di ' + S.len + '. ' + S.q.text);
        var a = document.activeElement;
        if (!document.querySelector('.qz-modal') && (!a || a === document.body || a.disabled || a.offsetParent === null)) answerEls[0].focus({ preventScroll: true });
        timer.reset(S.pace);
        // "Mi fermo qui" premuto mentre si passava da una domanda all'altra: si chiede adesso, a tempo fermo
        if (S.quitAsk) { S.quitAsk = false; quit(); return; }
        timer.start();
    }

    function lock() {
        S.active = false;
        if (timer) timer.pause();
        answerEls.forEach(function (el) { el.disabled = true; });
        $('#g-pass').disabled = true;
    }

    function next(delay) {
        S.i++;
        later(function () {
            if (S.i >= S.len) { arrive(); return; }
            load();
        }, QZ.reducedMotion() ? Math.min(delay, 500) : delay);
    }

    function pick(i) {
        if (!S.active) return;
        if (i !== S.q.correct) { wrong(i); return; }
        var rem = timer.remaining;
        lock();
        S.right++;
        S.streak++;
        if (S.streak > S.bestStreak) S.bestStreak = S.streak;
        var m = multFor(S.streak);
        var gain = (S.q.raw.diff * 1000 + speedBonus(rem, S.pace)) * m;
        var from = S.bank;
        S.bank += gain;
        var el = answerEls[i];
        el.classList.add('is-correct');
        answerEls.forEach(function (x, j) { if (j !== i) x.classList.add('is-dim'); });
        QZ.sound.correct();
        QZ.vibrate(25);
        QZ.fx.floatText(el, '+' + money(gain));
        QZ.fx.replay($('#g-player'), 'is-hop');
        paintBank(from);
        paintTop(m > multFor(S.streak - 1));
        if (m > multFor(S.streak - 1)) {
            QZ.sound.levelUp();
            QZ.toast(S.streak + ' di fila: il montepremi ora va per ' + m, { icon: 'flame', type: 'ok', ms: 1500 });
        }
        QZ.say('Giusta. Più ' + QZ.fmt(gain) + ' euro.');
        next(650);
    }

    function wrong(i) {
        lock();
        var timeout = i < 0;
        S.log.push({ q: S.q.text, ok: S.q.raw.ok, given: timeout ? null : S.q.options[i], kind: timeout ? 'time' : 'wrong' });
        S.streak = 0;
        if (!timeout) answerEls[i].classList.add('is-wrong');
        answerEls[S.q.correct].classList.add('is-correct');
        answerEls.forEach(function (x, j) { if (j !== i && j !== S.q.correct) x.classList.add('is-dim'); });
        QZ.sound.buzzer();
        QZ.fx.shake($('#g-qcard'));
        $('#g-qcard').classList.add('is-bad');
        var text = timeout ? 'Tempo!' : 'Botola!';
        QZ.fx.stamp($('#g-qcard'), text, 'bad', {
            quiet: true, ms: 900, size: 44,
            say: (timeout ? 'Tempo scaduto' : 'Sbagliata') + '. Era ' + S.q.raw.ok + '. Si apre una botola' +
                (S.left - 1 > 1 ? ': ne restano ' + (S.left - 1) + '.' : S.left - 1 === 1 ? ': ne resta una sola.' : ', l\'ultima.')
        });
        later(function () {
            openTrap();
            paintTop();
            if (S.left === 0) { fall(); return; }
            if (S.left === 1) QZ.toast('Sei su un piede solo. Un altro errore e vai giù', { icon: 'flame', type: 'bad', ms: 1800 });
            next(900);
        }, QZ.reducedMotion() ? 150 : 450);
    }

    function pass() {
        if (!S.active || !S.passes) return;
        lock();
        S.passes--;
        S.streak = 0;
        S.log.push({ q: S.q.text, ok: S.q.raw.ok, given: null, kind: 'pass' });
        answerEls[S.q.correct].classList.add('is-correct');
        answerEls.forEach(function (x, j) { if (j !== S.q.correct) x.classList.add('is-dim'); });
        QZ.sound.whoosh();
        paintTop(true);
        QZ.say('Passo. Era ' + S.q.raw.ok + '. Ne restano ' + S.passes + '.');
        next(700);
    }

    /** In piedi fino in fondo: il pavimento si accende di verde e il concorrente esulta, poi i risultati. */
    function arrive() {
        S.done = true;
        S.active = false;
        if (QZ.reducedMotion()) { finish('safe'); return; }
        var pl = $('#g-player');
        pl.classList.remove('is-wobble');
        $('#g-stage').classList.add('is-win');
        QZ.fx.replay(pl, 'is-cheer');
        QZ.sound.levelUp();
        var g = S;
        setTimeout(function () { if (g === S) finish('safe'); }, 1500);
    }

    function fall() {
        S.done = true;
        S.active = false;
        var pl = $('#g-player');
        pl.classList.remove('is-wobble');
        $('#g-stage').classList.add('is-falling');
        QZ.fx.replay(pl, 'is-fall');
        sfxFall();
        QZ.vibrate([120, 60, 200]);
        QZ.say('Si è aperta l\'ultima botola. Sei caduto.', true);
        var g = S;
        setTimeout(function () { if (g === S) finish('fall'); }, QZ.reducedMotion() ? 400 : 1300);
    }

    function quit() {
        if (!S.running || S.done) return;
        // tra una domanda e l'altra (o mentre si apre una botola) la richiesta aspetta la prossima domanda
        if (!S.active) { S.quitAsk = true; return; }
        S.active = false;
        S.paused = true;
        if (timer) timer.pause();
        var g = S;
        var share = keepShare(S.i, S.len), take = Math.floor(S.bank * share / 100) * 100;
        var missing = toNextStep(S.i, S.len);
        var text = !S.bank
            ? 'Scendi a mani vuote: il montepremi è ancora a zero. Le domande che restano non le saprai mai.'
            : share === 1
                ? 'Scendi dalla botola e ti porti a casa ' + money(take) + ', tutto intero. Restando fino in fondo, invece, il premio arrivo lo porta a ' + money(Math.floor(S.bank * FINISH_BONUS / 100) * 100) + '.'
                : 'Adesso ti porti a casa il ' + pct(share) + ' del montepremi: ' + money(take) + ' su ' + money(S.bank) + '. ' +
                    'Ancora ' + missing + (missing === 1 ? ' domanda' : ' domande') + ' e scendendo ne tieni il ' + pct(keepShare(S.i + missing, S.len)) + '.';
        QZ.confirm(text, { title: 'Ti fermi qui?', okLabel: 'Mi fermo', cancelLabel: 'Resto su', danger: true }).then(function (ok) {
            if (g !== S || S.done) return;
            S.paused = false;
            if (ok) { finish('quit'); return; }
            if (S.pendingLoad) { S.pendingLoad = false; load(); return; }
            S.active = true;
            paintTop();
            timer.start();
            var a = document.activeElement;
            if (!a || a === document.body || a.offsetParent === null) answerEls[0].focus({ preventScroll: true });
        });
    }

    /* ---------- Fine partita ---------- */
    function reviewHTML() {
        if (!S.log.length) return '<p class="muted mt-3" style="text-align:center">Nessuna risposta sbagliata e nessun passo. Niente da ripassare.</p>';
        var tag = { wrong: 'Sbagliata', time: 'Tempo', pass: 'Passo' };
        return '<details class="cl-review"' + (S.log.length <= 4 ? ' open' : '') + '><summary>Da ripassare · ' + S.log.length + '</summary>' + S.log.map(function (l) {
            return '<div class="cl-review__row"><span class="cl-review__tag' + (l.kind === 'pass' ? ' is-pass' : '') + '">' + tag[l.kind] + '</span><div>' +
                '<div class="cl-review__q">' + QZ.esc(l.q) + '</div>' +
                '<div class="cl-review__a">Era <b>' + QZ.esc(l.ok) + '</b>' + (l.given ? ' · tu: <s>' + QZ.esc(l.given) + '</s>' : '') + '</div></div></div>';
        }).join('') + '</details>';
    }

    function shareText(how, won, seen) {
        var head = 'Caduta Libera su Quizzotti · ' + S.len + ' domande, ritmo ' + PACE_NAME[S.pace] + ', ' + S.floor + ' botole';
        var line = how === 'safe'
            ? (S.right === S.len ? 'Tutte giuste, pavimento intatto: ' : 'Ancora in piedi alla fine: ') + money(won) + ' portati a casa (' + S.right + '/' + S.len + ' giuste, serie migliore ' + S.bestStreak + ').'
            : how === 'fall'
                ? 'Sono caduto alla domanda ' + seen + ' con ' + S.right + ' risposte giuste: ' + money(won) + ' salvati dalla botola.'
                : 'Mi sono fermato dopo ' + seen + (seen === 1 ? ' domanda' : ' domande') + ' con ' + money(won) + ' in tasca.';
        return head + '\n' + line + '\n' + (how === 'safe' ? 'Fai di meglio?' : how === 'fall' ? 'Tu dove cadi?' : 'Tu quanto reggi?');
    }

    function finish(how) {
        if (S.finished) return;
        S.finished = true;
        S.done = true;
        S.active = false;
        S.running = false;
        if (timer) timer.pause();
        var fell = how === 'fall';
        var answered = S.i;
        var share = how === 'safe' ? FINISH_BONUS : fell ? FALL_KEEP : keepShare(answered, S.len);
        var won = Math.floor(S.bank * share / 100) * 100;

        // statistiche di carriera: domande davvero viste (quella su cui si cade conta, quella lasciata scendendo no)
        var ch = S.ch;
        var st = stats();
        var seen = fell ? Math.min(S.i + 1, S.len) : answered;
        var streakRecord = !ch && S.bestStreak > st.bestStreak && st.games > 0;
        if (!ch) {
            st.games++;
            st[how === 'safe' ? 'safe' : fell ? 'falls' : 'quits']++;
            st.right += S.right;
            st.asked += seen;
            st.bestStreak = Math.max(st.bestStreak, S.bestStreak);
            if (how === 'safe' && S.right === S.len) st.perfect++;
            QZ.store.set(STATS_KEY, st);
        }

        var floorXP = { 10: 1, 6: 1.2, 3: 1.4 }[S.floor] || 1;
        var xp = Math.round((S.right * 4 + S.bestStreak * 2 + (how === 'safe' ? 20 + S.len : 0)) * (PACE_XP[S.pace] || 1) * floorXP);
        // la partita di sfida da' meta' XP e non entra nei record
        var r = ch ? QZ.profile.record(GAME, { xp: Math.round(xp / 2), label: 'Sfida: ' + money(won) + ' contro ' + money(ch.score) }) : QZ.profile.record(GAME, {
            xp: xp,
            label: (how === 'safe' ? 'In piedi dopo ' + S.len + ' domande' : fell ? 'Caduto alla ' + Math.min(S.i + 1, S.len) + 'ª' : 'Sceso alla ' + (S.i + 1) + 'ª') + ' · ' + money(won),
            score: won,
            mode: recMode(S.len, S.pace)
        });
        var ratio = QZ.clamp(S.right / S.len, 0, 1) * (fell ? 0.85 : 1);
        var title = how === 'safe' ? (S.left === S.floor ? 'Pavimento intatto' : 'Ancora in piedi') : fell ? 'Caduta libera' : 'Sceso dalla botola';
        var sub = how === 'safe'
            ? S.len + ' domande e sei ancora lì, con ' + S.left + (S.left === 1 ? ' botola chiusa' : ' botole chiuse') + ' sotto i piedi.' +
                (S.bank ? ' Premio arrivo: il montepremi di ' + money(S.bank) + ' vale una volta e mezza.' : '')
            : fell ? 'L\'ultima botola si è aperta alla domanda ' + Math.min(S.i + 1, S.len) + (S.bank ? '. Del montepremi di ' + money(S.bank) + ' si salva la metà.' : ', col montepremi ancora a zero. Giù, e senza paracadute.')
                : answered ? 'Ti sei fermato dopo ' + answered + (answered === 1 ? ' domanda' : ' domande') + ': del montepremi di ' + money(S.bank) + ' tieni il ' + pct(share) + '.' : 'Sei sceso prima ancora di rispondere. Prudenza da vecchio libero.';

        QZ.show('s-end');
        QZ.results($('#end-host'), {
            win: !fell,
            icon: fell ? 'flag' : 'zap',
            title: title,
            subtitle: sub,
            big: won,
            bigPrefix: '€ ',
            record: { newRecord: r.newRecord, xp: r.xp },
            ratio: ratio,
            stats: [
                { label: 'Risposte giuste', value: S.right + '/' + S.len },
                { label: streakRecord ? 'Serie migliore · record' : 'Serie migliore', value: S.bestStreak },
                { label: 'Botole chiuse', value: S.left + '/' + S.floor },
                { label: 'Passi usati', value: (PASSES - S.passes) + '/' + PASSES }
            ],
            extraHTML: (ch ? SF.verdictHTML(ch, won, money) : '') + reviewHTML(),
            share: shareText(how, won, seen),
            retryLabel: ch ? 'Rigioca la sfida' : undefined,
            onRetry: ch ? playChallenge : start,
            secondary: ch ? { label: 'Partita normale', icon: 'list', onClick: function () { QZ.show('s-start'); } }
                : { label: 'Cambia regole', icon: 'list', onClick: function () { QZ.show('s-start'); } }
        });
        if (SF && S.src && seen) {
            var opt = S.len + '-' + S.pace + '-' + S.floor;
            var what = S.len + ' domande, ritmo ' + PACE_NAME[S.pace] + ', ' + S.floor + ' botole';
            SF.offer($('#end-host'), {
                game: GAME, title: 'Caduta Libera', seed: S.seed, opt: opt, src: S.src, score: won,
                text: function (name, url) {
                    return (ch ? 'Rilancio la sfida' : 'Ti sfido') + ' a Caduta Libera (' + what + '): ' + money(won) + ' portati a casa. ' +
                        'Le stesse domande per te, nello stesso ordine: riesci a battermi?\n' + url;
                }
            });
        }
        paintRecord();
    }

    /* ---------- Sfida un amico: il link arrivato ---------- */
    function playChallenge() { if (CH) start('sfida'); }
    if (CH && SF) {
        var chR = chRules(CH.opt);
        SF.intro({
            ch: CH, target: money(CH.score),
            rules: 'Caduta Libera, ' + chR.len + ' domande, ritmo ' + PACE_NAME[chR.pace] + ', ' + chR.floor + ' botole: le stesse domande, nello stesso ordine e con le risposte negli stessi posti. Niente record in palio, solo l\'onore.',
            onPlay: playChallenge
        });
    }

    // per i test automatici (node): regole del montepremi
    if (typeof window !== 'undefined' && window.__QZ_TEST__) {
        window.__QZ_TEST__.cadutalibera = { speedBonus: speedBonus, keepShare: keepShare, toNextStep: toNextStep, recMode: recMode, FINISH_BONUS: FINISH_BONUS, FALL_KEEP: FALL_KEEP };
    }
})();
