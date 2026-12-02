/* ==========================================================================
   QUIZZOTTI — Passaparola (la ruota delle lettere del calcio)
   Dati: assets/db-passaparola.js (`passaparolaData`: {l, t, d, q, a, alt}).
   t = 'inizia' (la risposta comincia con la lettera) o 'contiene';
   d = 1 facile, 2 media, 3 difficile.
   Da 1 a 4 giocatori, ognuno con la sua ruota e il suo tempo. Giusta: verde e
   si va avanti. Sbagliata: rossa. Passo: la lettera torna in coda. Con più
   giocatori sbagliata e passo passano il turno (il tempo di chi aspetta è
   fermo). Si risponde a voce (un presentatore tocca Giusta/Sbagliata/Passo)
   o scrivendo (il gioco controlla da solo, con un errore di battitura
   perdonato). La ruota è un anello 3D che gira portando avanti la lettera.
   La logica pura sta in `core` ed è esportata per i test con Node.
   ========================================================================== */
(function () {
    'use strict';

    var ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
    // probabilita' di facile/media/difficile per livello
    var WEIGHTS = { 1: [0.7, 0.3, 0], 2: [0.3, 0.5, 0.2], 3: [0, 0.45, 0.55] };

    var core = {
        /** Minuscole, senza accenti, solo lettere e cifre. */
        norm: function (s) {
            return String(s == null ? '' : s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
                .replace(/[øØ]/g, 'o').replace(/ł/g, 'l').replace(/ß/g, 'ss').replace(/[^a-z0-9]/g, '');
        },
        /** Distanza di Levenshtein (per perdonare un errore di battitura). */
        lev: function (a, b) {
            if (a === b) return 0;
            var prev = [], cur = [], i, j;
            for (j = 0; j <= b.length; j++) prev[j] = j;
            for (i = 1; i <= a.length; i++) {
                cur = [i];
                for (j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
                prev = cur;
            }
            return prev[b.length];
        },
        /** La risposta scritta va bene? Uguale alla risposta o a una forma accettata, con un po' di tolleranza. */
        check: function (entry, guess) {
            var g = core.norm(guess);
            if (g.length < 2) return false;
            return [entry.a].concat(entry.alt || []).some(function (c) {
                var n = core.norm(c);
                if (!n) return false;
                if (g === n) return true;
                var tol = n.length >= 9 ? 2 : n.length >= 5 ? 1 : 0;
                return tol > 0 && Math.abs(g.length - n.length) <= tol && core.lev(g, n) <= tol;
            });
        },
        /** Le lettere della ruota, in ordine alfabetico, prese dal database. */
        letters: function (data) {
            var have = {};
            data.forEach(function (x) { have[x.l] = true; });
            return ALPHABET.split('').filter(function (l) { return have[l]; });
        },
        /** La difficoltà da pescare per un livello, dato un numero tra 0 e 1. */
        pickLevel: function (level, r) {
            var w = WEIGHTS[level] || WEIGHTS[2];
            return r < w[0] ? 1 : r < w[0] + w[1] ? 2 : 3;
        },
        /** La prossima lettera ancora da giocare dopo `from` (giro della ruota compreso), o -1. */
        next: function (wheel, from) {
            for (var k = 1; k <= wheel.length; k++) {
                var i = (from + k) % wheel.length;
                if (wheel[i].st === 'todo' || wheel[i].st === 'pass') return i;
            }
            return -1;
        },
        /** Classifica: più giuste, poi meno errori, poi più tempo avanzato. */
        rank: function (players) {
            return players.slice().sort(function (a, b) { return b.ok - a.ok || a.ko - b.ko || b.time - a.time; });
        },
        /** Il prossimo giocatore che non ha finito, dopo `from`; -1 se nessun altro. */
        nextPlayer: function (players, from) {
            for (var k = 1; k < players.length; k++) {
                var i = (from + k) % players.length;
                if (!players[i].done) return i;
            }
            return -1;
        },
        /** Partita salvata valida? */
        validSave: function (d, letters) {
            if (!d || d.v !== 1 || !Array.isArray(d.players) || !d.players.length || d.players.length > 4) return false;
            if (!(d.active >= 0 && d.active < d.players.length)) return false;
            return d.players.every(function (p) {
                return p && typeof p.name === 'string' && Array.isArray(p.wheel) && p.wheel.length === letters.length &&
                    typeof p.time === 'number' && p.time >= 0 && p.at >= 0 && p.at < p.wheel.length &&
                    p.wheel.every(function (c, i) { return c && c.l === letters[i] && typeof c.q === 'string' && typeof c.a === 'string' && /^(todo|pass|ok|ko)$/.test(c.st); });
            });
        }
    };
    if (typeof module !== 'undefined' && module.exports) { module.exports = core; return; }

    var QZ = window.QZ;
    var $ = QZ.$;
    var DATA = typeof passaparolaData !== 'undefined' ? passaparolaData : [];
    var LETTERS = core.letters(DATA);
    var STEP = 360 / LETTERS.length;
    var SAVE_KEY = 'passaparola.partita';
    var OPT_KEY = 'passaparola.opzioni';
    var deck = new QZ.Deck('passaparola', DATA, function (x) { return x.l + '|' + x.q; });

    function plural(n, one, many) { return QZ.fmt(n) + ' ' + (n === 1 ? one : many); }

    /* ---------- Opzioni ---------- */
    var opts = Object.assign({ mode: 'voce', time: 150, level: 2 }, QZ.store.get(OPT_KEY, {}) || {});
    if (['voce', 'scrivi'].indexOf(opts.mode) < 0) opts.mode = 'voce';
    if ([100, 150, 200].indexOf(opts.time) < 0) opts.time = 150;
    if ([1, 2, 3].indexOf(opts.level) < 0) opts.level = 2;
    function saveOpts() { QZ.store.set(OPT_KEY, opts); }

    /* ---------- Markup statico ---------- */
    $('#start-btn').innerHTML = 'Gira la ruota' + QZ.icon('arrow');
    $('#medal').innerHTML = QZ.icon('shuffle');
    $('#rules').innerHTML = [
        ['Una lettera alla volta:', 'l\'indizio porta a una risposta che inizia con quella lettera, o che la contiene.'],
        ['Giusta, verde.', 'Sbagliata, rossa. «Passo» e la lettera torna alla fine del giro.'],
        ['Ognuno ha la sua ruota e il suo tempo:', 'con più giocatori, se sbagli o passi tocca all\'altro e il tuo tempo si ferma.'],
        ['Vince chi fa più verdi.', 'A pari verdi conta chi ha sbagliato meno.']
    ].map(function (r, i) { return '<li><span class="rules__n">' + (i + 1) + '</span><span><b>' + r[0] + '</b> ' + r[1] + '</span></li>'; }).join('');
    $('#ok-btn').innerHTML = QZ.icon('check') + 'Giusta';
    $('#ko-btn').innerHTML = QZ.icon('x') + 'Sbagliata';
    $('#pass-btn').innerHTML = 'Passo';
    $('#pass-btn2').innerHTML = 'Passo';
    $('#send-btn').innerHTML = 'Rispondi';
    $('#go-btn').innerHTML = 'Via!' + QZ.icon('arrow');
    $('#end-btn').innerHTML = QZ.icon('flag') + 'Chiudi la partita';
    $('#resume-btn').innerHTML = QZ.icon('arrow') + 'Riprendi la partita';

    function paintRecord() {
        var rec = QZ.profile.best('passaparola');
        var played = (QZ.profile.get().gamesPlayed || {}).passaparola || 0;
        var bits = [];
        if (rec != null) bits.push('record: ' + rec + ' lettere verdi su ' + LETTERS.length);
        if (played) bits.push(plural(played, 'partita giocata', 'partite giocate'));
        $('#start-record').textContent = bits.join(' · ');
    }
    paintRecord();

    var playersList = QZ.playerList($('#players-host'), { key: 'passaparola', min: 1, max: 4, initial: 1, label: 'Giocatore', title: 'Giocatori (1-4)' });
    QZ.segmented($('#opt-mode'), [{ label: 'A voce', value: 'voce' }, { label: 'Scrivendo', value: 'scrivi' }], opts.mode, function (v) { opts.mode = v; saveOpts(); paintModeHint(); });
    function paintModeHint() {
        $('#mode-hint').textContent = opts.mode === 'voce'
            ? 'Uno fa il presentatore: legge l\'indizio, sbircia la risposta e tocca Giusta, Sbagliata o Passo. Perfetto sulla TV.'
            : 'Scrivi la risposta e il gioco controlla da solo (un errore di battitura è perdonato). Perfetto da soli.';
    }
    paintModeHint();
    QZ.segmented($('#opt-time'), [100, 150, 200].map(function (n) { return { label: n + ' s', value: n }; }), opts.time, function (v) { opts.time = v; saveOpts(); });
    QZ.segmented($('#opt-level'), [{ label: 'Facili', value: 1 }, { label: 'Miste', value: 2 }, { label: 'Difficili', value: 3 }], opts.level, function (v) { opts.level = v; saveOpts(); });

    /* ---------- La ruota 3D ---------- */
    var ring = $('#ring');
    var rot = 0;
    function renderRing(p) {
        ring.innerHTML = p.wheel.map(function (c, i) {
            return '<span class="pp-ball' + (c.st === 'ok' ? ' is-ok' : c.st === 'ko' ? ' is-ko' : c.st === 'pass' ? ' is-pass' : '') + '" style="--a:' + (i * STEP) + 'deg" data-i="' + i + '">' + c.l + '</span>';
        }).join('');
    }
    function ball(i) { return ring.querySelector('[data-i="' + i + '"]'); }
    /** Gira l'anello in avanti finché la lettera `i` è davanti; le lettere dietro sbiadiscono. */
    function spinTo(i, instant) {
        var target = -i * STEP;
        while (target > rot + 0.01) target -= 360;
        while (target <= rot - 360) target += 360;
        rot = target;
        if (instant || QZ.reducedMotion()) {
            ring.style.transition = 'none';
            ring.style.setProperty('--rot', rot + 'deg');
            void ring.offsetWidth;
            ring.style.transition = '';
        } else ring.style.setProperty('--rot', rot + 'deg');
        QZ.$$('.pp-ball', ring).forEach(function (b, k) {
            var rel = ((k * STEP + rot) % 360 + 360) % 360;
            var f = 0.3 + 0.7 * (Math.cos(rel * Math.PI / 180) + 1) / 2;
            b.style.setProperty('--f', f.toFixed(2));
            b.classList.toggle('is-now', k === i);
        });
    }
    function paintBall(i, st) {
        var b = ball(i);
        if (!b) return;
        b.classList.remove('is-ok', 'is-ko', 'is-pass', 'is-now');
        if (st !== 'todo') b.classList.add('is-' + st);
        QZ.fx.replay(b, 'is-pop');
    }

    /* ---------- Il tempo ---------- */
    var timer = new QZ.Timer({
        seconds: 150,
        onTick: function (r) { paintTime(r); },
        onSecond: function (s) {
            if (S.phase !== 'play') return;
            if (s <= 10 && s > 0) QZ.sound.tick();
            if (s === 30) QZ.say('Trenta secondi.');
        },
        onExpire: function () { if (S.phase === 'play' || S.phase === 'wait') timeUp(); }
    });
    function paintTime(r) {
        var el = $('#time-led');
        el.textContent = String(Math.ceil(r)).padStart(3, '0');
        el.classList.toggle('led--red', r <= 15);
    }

    /* ---------- Stato ---------- */
    var S = { phase: 'idle' };
    function cur() { return S.players[S.active]; }
    function cell() { var p = cur(); return p.wheel[p.at]; }

    function snapshot() {
        return { v: 1, o: S.o, active: S.active, players: S.players.map(function (p) {
            return { name: p.name, color: p.color, ok: p.ok, ko: p.ko, time: p.time, at: p.at, done: p.done, wheel: p.wheel };
        }) };
    }
    function save() { if (S.players) QZ.store.set(SAVE_KEY, snapshot()); }
    /** Il tempo di chi sta giocando, preso dal cronometro: senza, la partita ripresa ridarebbe i secondi del turno. */
    function syncTime() {
        if (S.players && (S.phase === 'play' || S.phase === 'wait') && !cur().done) cur().time = Math.max(0, timer.remaining);
    }
    // si chiude la scheda o si spegne lo schermo a meta' turno: si salva anche il tempo
    function saveNow() { if (S.phase === 'play' || S.phase === 'wait') { syncTime(); save(); } }
    window.addEventListener('pagehide', saveNow);
    document.addEventListener('visibilitychange', function () { if (document.hidden) saveNow(); });
    function loadSave() { var d = QZ.store.get(SAVE_KEY, null); return core.validSave(d, LETTERS) ? d : null; }
    function paintResume() {
        var d = loadSave();
        var b = $('#resume-btn');
        b.hidden = !d;
        if (d) b.setAttribute('aria-label', 'Riprendi la partita di ' + d.players.map(function (p) { return p.name; }).join(', '));
    }
    paintResume();

    /** Pesca la domanda per ogni lettera, secondo il livello; mai la stessa due volte nella partita. */
    function buildWheel(level, taken) {
        return LETTERS.map(function (l) {
            var d = core.pickLevel(level, Math.random());
            var free = function (x) { return x.l === l && !taken[x.l + '|' + x.q]; };
            var x = deck.draw(function (y) { return free(y) && y.d === d; }) ||
                deck.draw(function (y) { return free(y) && Math.abs(y.d - d) === 1; }) ||
                deck.draw(free) || deck.draw(function (y) { return y.l === l; });
            taken[x.l + '|' + x.q] = true;
            return { l: l, t: x.t, d: x.d, q: x.q, a: x.a, alt: x.alt || [], st: 'todo', said: '' };
        });
    }

    $('#start-btn').addEventListener('click', start);
    $('#resume-btn').addEventListener('click', resume);
    $('#go-btn').addEventListener('click', beginTurn);
    $('#ok-btn').addEventListener('click', function () { judge('ok'); });
    $('#ko-btn').addEventListener('click', function () { judge('ko'); });
    $('#pass-btn').addEventListener('click', function () { judge('pass'); });
    $('#pass-btn2').addEventListener('click', function () { judge('pass'); });
    $('#peek-btn').addEventListener('click', function () { peek(!S.peek); });
    $('#acts-write').addEventListener('submit', function (e) {
        e.preventDefault();
        if (S.phase !== 'play') return;
        var g = $('#guess').value;
        if (!core.norm(g)) { $('#guess').focus(); return; }
        cell().said = g.trim();
        judge(core.check(cell(), g) ? 'ok' : 'ko');
    });
    $('#end-btn').addEventListener('click', function () {
        if ((S.phase !== 'play' && S.phase !== 'wait') || cur().done) return;
        var was = timer.running, p = cur();
        timer.pause();
        QZ.confirm('Si chiude qui e si guarda la classifica con le lettere fatte finora.', { title: 'Chiudere la partita?', okLabel: 'Classifica', cancelLabel: 'Si gioca ancora' }).then(function (ok) {
            if (S.phase === 'done') return;
            // il tempo e' di chi giocava quando si e' aperta la domanda (nel frattempo il turno puo' essere passato)
            if (ok) { if (!p.done) p.time = Math.max(0, timer.remaining); finish(); } else if (was && S.phase === 'play' && cur() === p) timer.start();
        });
    });
    document.addEventListener('keydown', function (e) {
        if (S.phase !== 'play' || S.o.mode !== 'voce' || e.ctrlKey || e.metaKey || e.altKey) return;
        if (document.querySelector('.qz-modal')) return;   // con «Chiudere la partita?» aperta le frecce non giudicano
        if (e.target && /^(input|textarea|select)$/i.test(e.target.tagName)) return;
        var k = e.key.toLowerCase();
        if (k === 'arrowright' || k === 'g') { e.preventDefault(); judge('ok'); }
        else if (k === 'arrowleft' || k === 's') { e.preventDefault(); judge('ko'); }
        else if (k === 'arrowdown' || k === 'p') { e.preventDefault(); judge('pass'); }
        else if (k === 'r') { e.preventDefault(); peek(!S.peek); }
    });

    function start() {
        var names = playersList.get();
        var taken = {};
        S = {
            phase: 'hand', o: { mode: opts.mode, time: opts.time, level: opts.level }, active: 0,
            players: names.map(function (n, i) {
                return { name: n, color: QZ.TEAM_COLORS[i % QZ.TEAM_COLORS.length], ok: 0, ko: 0, time: opts.time, at: 0, done: false, wheel: buildWheel(opts.level, taken) };
            })
        };
        save();
        QZ.wake.on();
        QZ.sound.start();
        if (S.players.length > 1) showHand('Il primo turno. Gli altri non sbircino le risposte.');
        else beginTurn();
    }

    function resume() {
        var d = loadSave();
        if (!d) { paintResume(); return; }
        S = { phase: 'hand', o: d.o || { mode: 'voce', time: 150, level: 2 }, active: d.active, players: d.players };
        QZ.wake.on();
        showHand('Partita ripresa.');
    }

    /** Passa il telefono (o la parola) al giocatore di turno: il suo tempo parte quando tocca Via. */
    function showHand(txt) {
        S.phase = 'hand';
        var p = cur();
        $('#hand').style.setProperty('--c', p.color);
        $('#hand-name').textContent = p.name;
        var left = p.wheel.filter(function (c) { return c.st === 'todo' || c.st === 'pass'; }).length;
        $('#hand-txt').textContent = (txt ? txt + ' ' : '') + plural(left, 'lettera da fare', 'lettere da fare') + ', ' + Math.ceil(p.time) + ' secondi.';
        QZ.show('s-hand');
    }

    function beginTurn() {
        if (S.phase !== 'hand') return;
        var p = cur();
        S.phase = 'play';
        QZ.show('s-game');
        $('#who').textContent = p.name;
        $('#who-cell').style.setProperty('--c', p.color);
        $('#acts-voice').hidden = S.o.mode !== 'voce';
        $('#acts-write').hidden = S.o.mode !== 'scrivi';
        $('#peek-btn').hidden = S.o.mode !== 'voce';
        $('#hint').innerHTML = S.o.mode === 'voce'
            ? 'Da tastiera: <span class="kbd">→</span> giusta · <span class="kbd">←</span> sbagliata · <span class="kbd">↓</span> passo · <span class="kbd">R</span> risposta'
            : 'Scrivi e premi <span class="kbd">Invio</span>. Non la sai? Passo.';
        paintOthers();
        renderRing(p);
        rot = 0;
        spinTo(p.at, true);
        paintCounts();
        timer.reset(p.time);
        paintTime(p.time);
        showLetter();
        QZ.sound.whistle();
        setTimeout(function () { if (S.phase === 'play' && cur() === p) timer.start(); }, QZ.reducedMotion() ? 0 : 500);
    }

    function paintOthers() {
        var box = $('#others');
        box.hidden = S.players.length < 2;
        box.innerHTML = S.players.map(function (p, i) {
            if (i === S.active) return '';
            return '<span class="pp-other" style="--c:' + p.color + '"><span class="team__dot" aria-hidden="true"></span>' + QZ.esc(p.name) + ' <b>' + p.ok + '</b>' + (p.done ? ' · finito' : '') + '</span>';
        }).join('');
    }
    function paintCounts() {
        var p = cur();
        $('#ok-led').textContent = String(p.ok).padStart(2, '0');
        $('#ko-led').textContent = String(p.ko).padStart(2, '0');
    }

    function showLetter() {
        var c = cell();
        $('#rule').innerHTML = (c.t === 'contiene' ? 'Contiene la' : 'Inizia con') + ' <b>' + c.l + '</b>';
        var q = $('#clue');
        q.textContent = c.q;
        QZ.fx.replay(q);
        $('#ans').hidden = true;
        $('#ans-text').textContent = c.a;
        peek(false);
        spinTo(cur().at);
        if (S.o.mode === 'scrivi') {
            var g = $('#guess');
            g.value = '';
            g.disabled = false;
            setTimeout(function () { if (S.phase === 'play') g.focus({ preventScroll: true }); }, 60);
        }
        QZ.say((c.t === 'contiene' ? 'Contiene la ' : 'Con la ') + c.l + '. ' + c.q);
    }

    /** Il presentatore sbircia la risposta (a voce): nascosta a chi gioca finché non la tocca. */
    function peek(on) {
        S.peek = !!on;
        if (S.phase === 'play') {
            $('#ans').hidden = !on;
            $('#ans-label').textContent = 'La risposta';
        }
        $('#peek-btn').innerHTML = QZ.icon('eye') + (on ? 'Nascondi la risposta' : 'Mostra la risposta');
    }

    function judge(kind) {
        if (S.phase !== 'play' || cur().done) return;
        var p = cur(), c = cell(), i = p.at;
        c.st = kind;
        paintBall(i, kind);
        if (kind === 'ok') {
            p.ok++;
            QZ.sound.correct();
            QZ.vibrate(30);
            QZ.fx.stamp($('#card'), QZ.pick(['Giusta!', 'Verde!', 'Esatto!']), 'ok', { size: 30, say: 'Giusta! ' + c.a + '.' });
        } else if (kind === 'ko') {
            p.ko++;
            QZ.sound.wrong();
            QZ.vibrate([50, 30, 50]);
            QZ.fx.shake($('#card'));
        } else {
            QZ.sound.whoosh();
        }
        paintCounts();
        var nxt = core.next(p.wheel, i);
        if (nxt >= 0) p.at = nxt;
        syncTime();
        save();

        if (kind === 'ok') {
            if (nxt < 0) { endPlayer('Ruota tutta fatta!'); return; }
            S.phase = 'wait';
            // se intanto e' scaduto il tempo (timeUp -> endPlayer) la lettera dopo non si mostra piu'
            setTimeout(function () { if (S.phase === 'wait' && cur() === p && !p.done) { S.phase = 'play'; showLetter(); } }, QZ.reducedMotion() ? 150 : 650);
            return;
        }
        // sbagliata o passo: si vede la risposta (se sbagliata), poi tocca a un altro o si continua
        S.phase = 'wait';
        timer.pause();
        p.time = timer.remaining;
        if (kind === 'ko') {
            $('#ans').hidden = false;
            $('#ans-label').textContent = c.said ? 'Hai scritto «' + c.said + '». Era' : 'Era';
            if (S.o.mode === 'scrivi') $('#guess').disabled = true;
            QZ.say('Sbagliata. Era ' + c.a + '.');
        }
        var other = S.players.length > 1 ? core.nextPlayer(S.players, S.active) : -1;
        setTimeout(function () {
            if (S.phase !== 'wait' || cur() !== p) return;
            if (nxt < 0) { endPlayer('Lettere finite.'); return; }
            if (other >= 0) {
                S.active = other;
                save();
                showHand(kind === 'pass' ? p.name + ' ha passato.' : p.name + ' ha sbagliato.');
                return;
            }
            S.phase = 'play';
            showLetter();
            timer.start();
        }, kind === 'ko' ? 1900 : (QZ.reducedMotion() ? 150 : 500));
    }

    function timeUp() {
        var p = cur();
        timer.pause();
        p.time = 0;
        QZ.sound.whistle();
        QZ.fx.stamp($('#card'), 'Tempo!', 'bad', { size: 32, say: 'Tempo scaduto.' });
        endPlayer('Tempo scaduto.');
    }

    /** Il giocatore di turno ha finito (lettere fatte o tempo scaduto). */
    function endPlayer(why) {
        var p = cur();
        S.phase = 'wait';
        timer.pause();
        p.time = Math.max(0, timer.remaining);
        p.done = true;
        save();
        var other = core.nextPlayer(S.players, S.active);
        setTimeout(function () {
            if (S.phase === 'done') return;   // chiusa a mano nel frattempo
            if (other < 0) { finish(); return; }
            S.active = other;
            save();
            showHand(why + ' ' + p.name + ' chiude con ' + plural(p.ok, 'verde', 'verdi') + '.');
        }, 1300);
    }

    function reviewHTML(p) {
        return '<details class="pp-sum card mt-3"><summary>La ruota di ' + QZ.esc(p.name) + ' (' + p.ok + ' su ' + p.wheel.length + ')</summary><ol>' +
            p.wheel.map(function (c) {
                return '<li class="' + (c.st === 'ok' ? 'is-ok' : c.st === 'ko' ? 'is-ko' : '') + '"><span class="pp-sum__l">' + c.l + '</span><div>' +
                    '<div class="pp-sum__q">' + (c.t === 'contiene' ? 'Contiene la ' : 'Con la ') + c.l + ': ' + QZ.esc(c.q) + '</div>' +
                    '<div class="pp-sum__a">' + QZ.esc(c.a) + '</div>' +
                    (c.said && c.st === 'ko' ? '<div class="pp-sum__said">Scritto: ' + QZ.esc(c.said) + '</div>' : '') +
                    (c.st === 'todo' || c.st === 'pass' ? '<div class="pp-sum__said">Non arrivata</div>' : '') + '</div></li>';
            }).join('') + '</ol></details>';
    }

    function finish() {
        if (S.phase === 'done') return;
        S.phase = 'done';
        timer.pause();
        QZ.wake.off();
        QZ.store.remove(SAVE_KEY);
        var ranked = core.rank(S.players);
        var top = ranked[0], n = LETTERS.length;
        var solo = S.players.length === 1;
        var tie = !solo && ranked[1].ok === top.ok && ranked[1].ko === top.ko;
        var best = S.players.reduce(function (m, p) { return Math.max(m, p.ok); }, 0);
        var r = QZ.profile.record('passaparola', {
            xp: Math.min(150, 10 + best * 5),
            label: solo ? top.ok + ' verdi su ' + n : (tie ? 'Pareggio a ' : 'Vince ' + top.name + ' con ') + top.ok + ' verdi',
            score: best
        });
        paintRecord();
        paintResume();
        var full = top.ok === n;
        QZ.show('s-end');
        QZ.results($('#end-host'), {
            win: solo ? top.ok >= n / 2 : true,
            icon: full ? 'crown' : 'trophy',
            title: full ? 'Ruota tutta verde!' : solo ? (top.ok >= n * 0.75 ? 'Che ruota!' : top.ok >= n / 2 ? 'Mezza ruota verde' : 'La ruota gira storta') : tie ? 'Pareggio' : 'Vince ' + top.name,
            subtitle: solo ? plural(top.ok, 'verde', 'verdi') + ', ' + plural(top.ko, 'rossa', 'rosse') + ', ' + (top.time > 0 ? Math.ceil(top.time) + ' secondi avanzati.' : 'tempo finito.') :
                tie ? 'Stesse verdi e stessi errori: rigiocatela.' : QZ.pick(['Dalla A alla Z, senza mollare.', 'La ruota ha deciso.', 'Lettera dopo lettera, coppa meritata.']),
            big: top.ok, bigSuffix: '/' + n,
            ratio: top.ok / n,
            record: r,
            stats: [
                { label: 'Verdi', value: top.ok },
                { label: 'Rosse', value: top.ko },
                { label: 'Tempo avanzato', value: Math.ceil(top.time) + ' s' },
                { label: 'Domande', value: S.o.level === 1 ? 'Facili' : S.o.level === 3 ? 'Difficili' : 'Miste' }
            ],
            extraHTML: (solo ? '' : '<div class="mt-3">' + QZ.podiumHTML(ranked.map(function (p) {
                return { name: p.name, score: p.ok, color: p.color, sub: plural(p.ko, 'rossa', 'rosse') + ' · ' + Math.ceil(p.time) + ' s avanzati' };
            }), function (s) { return s + ' verdi'; }) + '</div>') + S.players.map(reviewHTML).join(''),
            share: solo
                ? 'Passaparola del calcio su Quizzotti: ' + top.ok + ' lettere verdi su ' + n + '. Fai meglio?'
                : 'Passaparola del calcio su Quizzotti: ' + ranked.map(function (p) { return p.name + ' ' + p.ok; }).join(', ') + ' (su ' + n + ').',
            onRetry: start,
            secondary: { label: 'Cambia impostazioni', icon: 'users', onClick: function () { QZ.show('s-start'); } }
        });
        if (full) QZ.fx.confetti({ count: 140 });
    }
})();
