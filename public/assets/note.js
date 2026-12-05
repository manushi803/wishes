'use strict';
/* =====================================================================
   wishes — the viewer. One page renders every note:
     /sorry/<slug>  /birthday/<slug>  /letter/<slug>   → loads from /api/note/<slug>
     /preview                                         → fed live by /admin (postMessage)
   ===================================================================== */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const rand = (a, b) => a + Math.random() * (b - a);
const pick = a => a[Math.floor(Math.random() * a.length)];
const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
const app = $('#app');
const parts = location.pathname.split('/').filter(Boolean);
const PREVIEW = parts[0] === 'preview';
let SLUG = PREVIEW ? '' : (parts[1] || '');
let RUN = 0, FINISHED = false;

/* timers that die when the note re-renders (live preview) */
function later(fn, ms) { const id = RUN; return setTimeout(() => id === RUN && fn(), ms); }
const html = (s) => { const t = document.createElement('template'); t.innerHTML = s.trim(); return t.content.firstElementChild; };
const today = (o = { day: 'numeric', month: 'long', year: 'numeric' }) => new Date().toLocaleDateString('en-IN', o);

/* ---------------- tracking ---------------- */
function track(ev, v = '') {
  if (PREVIEW || !SLUG) return;
  const body = JSON.stringify({ slug: SLUG, ev, v });
  try { if (navigator.sendBeacon && navigator.sendBeacon('/api/event', body)) return; } catch (e) {}
  fetch('/api/event', { method: 'POST', body, keepalive: true }).catch(() => {});
}
function done(offerDelay = 2400) {          // pass null to only log "read to the end"
  if (!FINISHED) { FINISHED = true; track('finish'); }
  if (offerDelay != null) Reply.offer(offerDelay);
}

/* ---------------- confetti / sparkles ---------------- */
const FX = (() => {
  const cv = $('#fx'), ctx = cv.getContext('2d');
  let W = 0, H = 0, ps = [], raf = 0;
  function size() { const d = Math.min(devicePixelRatio || 1, 2); W = innerWidth; H = innerHeight; cv.width = W * d; cv.height = H * d; ctx.setTransform(d, 0, 0, d, 0, 0); }
  addEventListener('resize', size); size();
  function star(z) { ctx.beginPath(); for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4, r = i % 2 ? z * .2 : z * .62; ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r); } ctx.closePath(); ctx.fill(); }
  function heart(z) { const s = z; ctx.beginPath(); ctx.moveTo(0, s * .25); ctx.bezierCurveTo(0, -s * .1, -s * .55, -s * .1, -s * .55, s * .25); ctx.bezierCurveTo(-s * .55, s * .55, 0, s * .7, 0, s * .9); ctx.bezierCurveTo(0, s * .7, s * .55, s * .55, s * .55, s * .25); ctx.bezierCurveTo(s * .55, -s * .1, 0, -s * .1, 0, s * .25); ctx.fill(); }
  function loop() {
    ctx.clearRect(0, 0, W, H);
    for (let i = ps.length - 1; i >= 0; i--) {
      const p = ps[i];
      p.vy += p.g; p.vx *= .985; p.vy *= .985; p.x += p.vx; p.y += p.vy; p.r += p.vr; p.life -= p.decay;
      if (p.life <= 0 || p.y > H + 50 || p.y < -120) { ps.splice(i, 1); continue; }
      ctx.save(); ctx.globalAlpha = Math.min(1, p.life * 2); ctx.translate(p.x, p.y); ctx.fillStyle = p.c;
      if (p.s === 'star') { ctx.rotate(p.r); star(p.z); }
      else if (p.s === 'heart') heart(p.z);
      else if (p.s === 'dot') { ctx.beginPath(); ctx.arc(0, 0, p.z / 2.6, 0, 7); ctx.fill(); }
      else { ctx.rotate(p.r); ctx.scale(1, Math.cos(p.r * 3)); ctx.fillRect(-p.z / 2, -p.z / 4, p.z, p.z / 2); }
      ctx.restore();
    }
    raf = ps.length ? requestAnimationFrame(loop) : 0;
  }
  function burst(x, y, n, o = {}) {
    if (reduce) n = Math.ceil(n / 5);
    const cols = o.colors || ['#ff5d8f', '#ffc145', '#5ad1c4', '#7b6cff', '#ff8a5b', '#ffffff'];
    const shapes = o.shapes || ['rect', 'rect', 'dot'], spread = o.spread ?? Math.PI * 2, [s0, s1] = o.speed || [4, 11];
    for (let i = 0; i < n; i++) {
      const a = (o.angle ?? -Math.PI / 2) + rand(-spread / 2, spread / 2), sp = rand(s0, s1);
      ps.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, g: o.g ?? .2, r: rand(0, 6.3), vr: rand(-.2, .2),
        z: rand(o.min || 6, o.max || 11), c: pick(cols), s: pick(shapes), life: 1, decay: rand(.005, .011) });
    }
    if (!raf) raf = requestAnimationFrame(loop);
  }
  const party = o => {
    burst(-10, H * .85, 110, { angle: -Math.PI / 3.2, spread: .9, speed: [10, 20], ...o });
    burst(W + 10, H * .85, 110, { angle: -Math.PI + Math.PI / 3.2, spread: .9, speed: [10, 20], ...o });
  };
  return { burst, party, clear: () => { ps = []; } };
})();

/* ---------------- music (optional, starts on first tap) ---------------- */
function songUrl(u) {
  u = String(u || '').trim();
  const m = u.match(/drive\.google\.com\/(?:file\/d\/|open\?id=|uc\?(?:.*&)?id=)([\w-]{20,})/);
  return m ? `https://drive.usercontent.google.com/download?id=${m[1]}&export=download&confirm=t` : u;
}
function parseStart(v) {
  const s = String(v || '').trim(); if (!s) return 0;
  const p = s.split(':').map(Number);
  return p.some(isNaN) ? 0 : p.reduce((a, n) => a * 60 + n, 0);
}
const Music = (() => {
  const a = new Audio(); a.loop = true; a.preload = 'auto'; a.setAttribute('playsinline', '');
  let cur = '', start = 0, unlocked = false, fade = 0;
  const btn = html(`<button class="mute" aria-label="Sound on or off" hidden>♪</button>`);
  document.body.appendChild(btn);
  btn.onclick = e => { e.stopPropagation(); a.muted = !a.muted; btn.classList.toggle('off', a.muted); if (!a.muted && a.paused) go(); };
  a.addEventListener('loadedmetadata', () => { if (start && a.currentTime < 1) try { a.currentTime = start; } catch (e) {} });
  function go() {
    if (!cur) return;
    const p = a.play();
    if (p && p.then) p.then(() => { clearInterval(fade); a.volume = 0; fade = setInterval(() => { a.volume = Math.min(1, a.volume + .05); if (a.volume >= 1) clearInterval(fade); }, 90); btn.classList.add('on'); }).catch(() => {});
  }
  function unlock() { if (unlocked) return; unlocked = true; go(); }
  ['pointerdown', 'keydown'].forEach(ev => document.addEventListener(ev, unlock, { capture: true }));
  document.addEventListener('visibilitychange', () => { if (!cur || !unlocked) return; document.hidden ? a.pause() : (!a.muted && a.play().catch(() => {})); });
  return {
    set(url, s) {
      if (url === cur) return;
      cur = url; start = s || 0; btn.hidden = !url;
      if (!url) { a.pause(); a.removeAttribute('src'); return; }
      a.src = url; a.load(); if (unlocked) go();
    }
  };
})();

/* ---------------- write back (bottom sheet) ---------------- */
const Reply = (() => {
  let n = null, card, pill, rpill, offered = false, sent = 0;
  function build() {
    [card, pill, rpill].forEach(x => x && x.remove());
    const W = esc(n.from || 'them');
    card = html(`<div class="rs" role="dialog" aria-label="Write back">
      <button class="rs-x" aria-label="Close">×</button>
      <div class="rs-st" data-st="ask"><p class="rs-t">Want to say something back to ${W}?</p>
        <p class="rs-s">Only ${W} will see it.</p>
        <div class="rs-row"><button class="rs-b" data-go="form">Write back</button><button class="rs-b ghost" data-go="close">Not now</button></div></div>
      <div class="rs-st" data-st="form"><p class="rs-t">To ${W}</p>
        <textarea maxlength="1000" rows="4" placeholder="Say anything…"></textarea><div class="rs-count">0 / 1000</div>
        <input type="text" maxlength="150" placeholder="Where can ${W} reach you? (optional)">
        <p class="rs-err"></p>
        <div class="rs-row"><button class="rs-b" data-go="send">Send ✉</button><button class="rs-b ghost" data-go="close">Cancel</button></div></div>
      <div class="rs-st" data-st="sent"><div class="rs-big">✉</div><p class="rs-t">Sent.</p><p class="rs-s">${W} will see it soon. If they write back, it shows up right here on this link.</p></div>
      <div class="rs-st" data-st="reply"><p class="rs-t">${W} wrote back</p><p class="rs-q"></p><p class="rs-r"></p>
        <div class="rs-row"><button class="rs-b" data-go="form">Reply</button><button class="rs-b ghost" data-go="close">Close</button></div></div>
    </div>`);
    pill = html(`<button class="rs-pill">✉ Write back</button>`);
    rpill = html(`<button class="rs-rpill">✉ ${W} wrote back to you</button>`);
    document.body.append(card, pill, rpill);
    const ta = $('textarea', card);
    ta.oninput = () => { $('.rs-count', card).textContent = `${ta.value.length} / 1000`; };
    $('.rs-x', card).onclick = close;
    card.onclick = e => {
      const go = e.target.closest('[data-go]')?.dataset.go;
      if (go === 'form') { stage('form'); setTimeout(() => ta.focus(), 250); }
      if (go === 'close') close();
      if (go === 'send') send();
    };
    pill.onclick = () => { pill.classList.remove('show'); stage(sent ? 'form' : 'ask'); card.classList.add('open'); };
    rpill.onclick = showReply;
  }
  const stage = s => $$('.rs-st', card).forEach(x => x.classList.toggle('on', x.dataset.st === s));
  function close() { card.classList.remove('open'); if (offered) pill.classList.add('show'); }
  async function send() {
    const ta = $('textarea', card), err = $('.rs-err', card), btn = $('[data-go=send]', card);
    const text = ta.value.trim();
    if (!text) { err.textContent = 'Write something first 🙂'; return; }
    btn.disabled = true; btn.textContent = 'Sending…'; err.textContent = '';
    let res = { ok: true };
    if (!PREVIEW) {
      try {
        const r = await fetch('/api/message', { method: 'POST', headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ slug: SLUG, text, contact: $('input', card).value.trim() }) });
        res = await r.json();
      } catch (e) { res = { ok: false }; }
    }
    btn.disabled = false; btn.textContent = 'Send ✉';
    if (!res.ok) { err.textContent = res.error === 'limit' ? 'That’s a lot of messages — try again in a bit 💛' : 'Couldn’t send. Check your connection and try again.'; return; }
    sent++; ta.value = ''; ta.oninput();
    stage('sent'); FX.burst(innerWidth / 2, innerHeight * .75, 26, { shapes: ['heart'], colors: ['#ff7a9c', '#ffb3c6', '#ffffff'], g: -.03, speed: [2, 6], min: 10, max: 18 });
    setTimeout(close, 3400);
  }
  function showReply() {
    rpill.classList.remove('show');
    $('.rs-q', card).textContent = n.reply.msg ? `You wrote: “${n.reply.msg}”` : '';
    $('.rs-r', card).textContent = n.reply.text;
    stage('reply'); card.classList.add('open');
    if (!showReply.seen) { showReply.seen = true; track('replyseen', String(n.reply.row || '')); }
  }
  return {
    setup(note) {
      n = note; offered = false; sent = 0; showReply.seen = false;
      [card, pill, rpill].forEach(x => x && x.remove()); card = pill = rpill = null;
      if (!n.replies && !(n.reply && n.reply.text)) return;
      build();
      document.documentElement.style.setProperty('--rs', n.accent || '#b9475f');
      if (n.reply && n.reply.text) later(() => rpill.classList.add('show'), 1600);
    },
    offer(delay) {
      if (!n || !n.replies || offered || !card) return; offered = true;
      later(() => { if (card.classList.contains('open') || rpill.classList.contains('show')) return pill.classList.add('show'); stage('ask'); card.classList.add('open'); }, delay);
    }
  };
})();

/* =====================================================================
   DESIGNS
   ===================================================================== */
const DESIGNS = {};
const swap = (el, markup) => { el.innerHTML = markup; el.classList.remove('swap'); void el.offsetWidth; el.classList.add('swap'); };
const paras = t => esc(t).replace(/\n/g, '<br>');

/* ---------- SORRY 1 · KINTSUGI HEART ----------
   A cracked ceramic heart. Every note you read fills one crack with gold. */
const HEART = 'M100 170 C40 130 8 95 8 58 C8 28 32 8 60 8 C78 8 92 18 100 32 C108 18 122 8 140 8 C168 8 192 28 192 58 C192 95 160 130 100 170Z';
const CRACKS = ['M100 32 L91 56 L106 73 L94 99 L104 124', 'M14 44 L50 60 L44 79 L66 92', 'M188 46 L151 62 L159 82 L136 94',
  'M104 124 L121 138 L110 160', 'M66 92 L94 99', 'M136 94 L106 73'];
DESIGNS['sorry-1'] = n => {
  const M = n.messages.length ? n.messages : ['I’m sorry.'];
  const cr = CRACKS.slice(0, Math.max(1, Math.min(M.length, CRACKS.length)));
  const root = html(`<div class="kin">
    <svg class="kin-heart" viewBox="0 0 200 180" role="button" aria-label="The heart">
      <defs>
        <clipPath id="khc"><path d="${HEART}"/></clipPath>
        <radialGradient id="kc" cx="34%" cy="28%" r="85%"><stop offset="0" stop-color="#fdf8ef"/><stop offset=".65" stop-color="#eadfcd"/><stop offset="1" stop-color="#c7b496"/></radialGradient>
        <linearGradient id="kg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff4b8"/><stop offset=".45" stop-color="#e6b445"/><stop offset="1" stop-color="#a7741a"/></linearGradient>
      </defs>
      <path d="${HEART}" fill="url(#kc)"/>
      <g clip-path="url(#khc)" fill="none" stroke-linecap="round" stroke-linejoin="round">
        ${cr.map(d => `<path d="${d}" stroke="#3d3027" stroke-width="2.4" opacity=".85"/>`).join('')}
        ${cr.map(d => `<path class="gold" d="${d}" pathLength="1" stroke="url(#kg)" stroke-width="4"/>`).join('')}
      </g>
      <ellipse cx="56" cy="44" rx="18" ry="9" fill="#fff" opacity=".45" transform="rotate(-30 56 44)"/>
    </svg>
    <div class="kin-stage"></div>
  </div>`);
  app.appendChild(root);
  const stage = $('.kin-stage', root), heart = $('.kin-heart', root), golds = $$('.gold', root);
  let i = -1;
  function intro() {
    root.className = 'kin'; i = -1;
    swap(stage, `<p class="eyebrow">for ${esc(n.to)}</p>
      <h1>Some things break.<br><i>Some are worth mending.</i></h1>
      <button class="btn" data-a="go">Begin</button><p class="hint">tap the heart</p>`);
  }
  function show(k) {
    i = k; root.className = 'kin small';
    if (golds[Math.min(k, golds.length - 1)]) golds[Math.min(k, golds.length - 1)].classList.add('on');
    track('step', `Read note ${k + 1} of ${M.length}`);
    swap(stage, `<p class="kin-msg">${paras(M[k])}</p><p class="kin-count">${k + 1} / ${M.length}</p>
      <div class="kin-nav"><button class="btn ghost" data-a="back" ${k ? '' : 'disabled'}>Back</button><button class="btn" data-a="next">${k === M.length - 1 ? 'Continue' : 'Next'}</button></div>`);
  }
  function end() {
    i = M.length; golds.forEach(g => g.classList.add('on'));
    root.className = 'kin whole';
    swap(stage, `<h1>I’m sorry, <i>${esc(n.to)}</i>.</h1>${n.from ? `<p class="sig">— ${esc(n.from)}</p>` : ''}
      <div class="kin-nav choices"><button class="btn" data-a="yes">I forgive you</button><button class="btn ghost" data-a="wait">I need a little time</button></div>
      <p class="kin-reply"></p><button class="link" data-a="again">Read it again</button>`);
    done(null);
  }
  function choose(yes) {
    $('.choices', stage).remove();
    $('.kin-reply', stage).textContent = yes ? 'Thank you. That means more than I can say.' : 'Of course. Take all the time you need. I’ll be here.';
    track('choice', yes ? 'Forgave you 🤍' : 'Needs some time');
    if (yes) { const r = heart.getBoundingClientRect(); FX.burst(r.left + r.width / 2, r.top + r.height / 2, 60, { shapes: ['star'], colors: ['#ffe9a3', '#e6b445', '#fff'], speed: [3, 9], g: .05, min: 8, max: 15 }); }
    Reply.offer(2600);
  }
  const next = () => i < 0 ? show(0) : i < M.length - 1 ? show(i + 1) : i === M.length - 1 ? end() : 0;
  heart.onclick = () => { if (i < M.length) next(); };
  stage.onclick = e => {
    const a = e.target.closest('[data-a]')?.dataset.a;
    if (a === 'go' || a === 'next') next();
    if (a === 'back' && i > 0) show(i - 1);
    if (a === 'yes' || a === 'wait') choose(a === 'yes');
    if (a === 'again') { golds.forEach(g => g.classList.remove('on')); intro(); }
  };
  addKeys(() => i >= 0 && i < M.length && next(), () => i > 0 && i < M.length && show(i - 1));
  intro();
};

/* ---------- SORRY 2 · STICKY NOTES ----------
   A pad of sticky notes left on the desk. Peel them off one by one. */
DESIGNS['sorry-2'] = n => {
  const M = n.messages.length ? n.messages : ['I’m sorry.'];
  const cols = ['#ffe46b', '#ffb4c8', '#b6e8c9', '#a9d6ff', '#ffc890', '#d6c4ff'];
  const cards = [
    `<p class="sn-big">hey ${esc(n.to)} ♡</p><p>I wrote you a few notes.<br>peel them off, one at a time →</p>`,
    ...M.map(m => `<p>${paras(m)}</p>`),
    `<p class="sn-big">I’m really sorry, ${esc(n.to)}.</p>${n.from ? `<p class="sn-from">— ${esc(n.from)}</p>` : ''}
     <div class="sn-choices"><button data-a="yes">I forgive you ♡</button><button data-a="wait">I need some time</button></div><p class="sn-reply"></p>`
  ];
  const root = html(`<div class="stk">
    <p class="stk-top">left on your desk, ${esc(n.to)}</p>
    <div class="stk-pad">${cards.map((c, k) => `<div class="sn" style="--c:${cols[k % cols.length]};--r:${(k % 2 ? 1 : -1) * rand(1, 4).toFixed(1)}deg;z-index:${100 - k}"><div class="sn-in">${c}</div></div>`).join('')}</div>
    <div class="stk-foot"><button class="link" data-a="back">↶ stick it back</button><span class="stk-count"></span></div>
  </div>`);
  app.appendChild(root);
  const notes = $$('.sn', root);
  let i = 0;
  const upd = () => {
    $('.stk-count', root).textContent = i === 0 ? 'tap the note to peel it' : i < notes.length - 1 ? `note ${i} of ${M.length}` : '';
    $('[data-a=back]', root).style.visibility = i > 0 ? 'visible' : 'hidden';
  };
  function peel() {
    if (i >= notes.length - 1) return;
    notes[i].classList.add('off'); i++;
    if (i <= M.length) track('step', i === notes.length - 1 ? 'Reached the last note' : `Read note ${i} of ${M.length}`);
    if (i === notes.length - 1) done(null);
    upd();
  }
  function back() { if (i === 0) return; i--; notes[i].classList.remove('off'); upd(); }
  $('.stk-pad', root).onclick = e => {
    const a = e.target.closest('[data-a]')?.dataset.a;
    if (a === 'yes' || a === 'wait') {
      const last = notes[notes.length - 1];
      $('.sn-choices', last).remove();
      $('.sn-reply', last).textContent = a === 'yes' ? 'thank you. truly. ♡' : 'take your time. I’ll be right here.';
      track('choice', a === 'yes' ? 'Forgave you 🤍' : 'Needs some time');
      if (a === 'yes') { const r = last.getBoundingClientRect(); FX.burst(r.left + r.width / 2, r.top + r.height / 2, 40, { shapes: ['heart'], colors: ['#ff7a9c', '#ffb4c8', '#ffe46b'], speed: [3, 8], g: -.03, min: 12, max: 22 }); }
      Reply.offer(2600);
      return;
    }
    peel();
  };
  $('[data-a=back]', root).onclick = back;
  swipe(root, peel, back);
  addKeys(peel, back);
  upd();
};

/* ---------- BIRTHDAY 1 · SCRATCH CARD ---------- */
DESIGNS['birthday-1'] = n => {
  const M = n.messages.length ? n.messages : [`Wishing you the happiest of birthdays, ${n.to}. May this year be your best one yet.`];
  const root = html(`<div class="scr">
    <p class="eyebrow">${esc(today({ day: 'numeric', month: 'long' }))}</p>
    <h1>It’s your day,<br><span>${esc(n.to)}!</span></h1>
    <p class="scr-lead">Scratch the card to see what’s inside ↓</p>
    <div class="scr-card">
      <div class="scr-body">
        <p class="scr-tag">★ one birthday wish · for ${esc(n.to)} ★</p>
        ${M.map(m => `<p class="scr-p">${paras(m)}</p>`).join('')}
        ${n.from ? `<p class="scr-from">love, ${esc(n.from)}</p>` : ''}
      </div>
      <canvas class="scr-cv" aria-label="Scratch area"></canvas>
    </div>
    <button class="link" data-a="all">Reveal it all</button>
    <button class="btn scr-more" hidden>More confetti 🎉</button>
  </div>`);
  app.appendChild(root);
  const card = $('.scr-card', root), cv = $('.scr-cv', root), ctx = cv.getContext('2d');
  let revealed = false, moves = 0, last = null;
  function paint() {
    const r = card.getBoundingClientRect(), d = Math.min(devicePixelRatio || 1, 2);
    cv.width = r.width * d; cv.height = r.height * d; ctx.setTransform(d, 0, 0, d, 0, 0);
    const g = ctx.createLinearGradient(0, 0, r.width, r.height);
    g.addColorStop(0, '#d7d2e6'); g.addColorStop(.5, '#f4f1fb'); g.addColorStop(1, '#bdb6d3');
    ctx.fillStyle = g; ctx.fillRect(0, 0, r.width, r.height);
    ctx.fillStyle = 'rgba(120,100,170,.18)';
    for (let y = 14; y < r.height; y += 26) for (let x = (y / 26 % 2) * 13 + 10; x < r.width; x += 26) { ctx.beginPath(); ctx.arc(x, y, 2.2, 0, 7); ctx.fill(); }
    ctx.fillStyle = '#5b4a86'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.font = '800 26px "Bricolage Grotesque", sans-serif'; ctx.fillText('✦ SCRATCH ME ✦', r.width / 2, r.height / 2 - 12);
    ctx.font = '500 15px Manrope, sans-serif'; ctx.fillText('use your finger or mouse', r.width / 2, r.height / 2 + 20);
    ctx.globalCompositeOperation = 'destination-out'; ctx.lineCap = ctx.lineJoin = 'round'; ctx.lineWidth = 46;
  }
  function pos(e) { const r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; }
  function check() {
    const d = ctx.getImageData(0, 0, cv.width, cv.height).data; let clear = 0, tot = 0;
    for (let k = 3; k < d.length; k += 4 * 40) { tot++; if (d[k] < 40) clear++; }
    if (clear / tot > .5) reveal();
  }
  function reveal() {
    if (revealed) return; revealed = true;
    cv.classList.add('gone'); track('step', 'Scratched the card');
    FX.party(); later(() => FX.party(), 900);
    $('.scr-more', root).hidden = false; $('[data-a=all]', root).hidden = true;
    done(3200);
  }
  cv.addEventListener('pointerdown', e => { if (revealed) return; cv.setPointerCapture(e.pointerId); last = pos(e); ctx.beginPath(); ctx.arc(...last, 23, 0, 7); ctx.fill(); });
  cv.addEventListener('pointermove', e => {
    if (!last || revealed) return;
    const p = pos(e); ctx.beginPath(); ctx.moveTo(...last); ctx.lineTo(...p); ctx.stroke(); last = p;
    if (++moves % 10 === 0) check();
  });
  ['pointerup', 'pointercancel'].forEach(ev => cv.addEventListener(ev, () => { last = null; if (!revealed) check(); }));
  $('[data-a=all]', root).onclick = reveal;
  $('.scr-more', root).onclick = () => FX.party();
  (document.fonts ? document.fonts.ready : Promise.resolve()).then(() => requestAnimationFrame(paint));
};

/* ---------- BIRTHDAY 2 · SKY LANTERNS ---------- */
DESIGNS['birthday-2'] = n => {
  const M = n.messages.length ? n.messages : [`Happy birthday, ${n.to}. May every wish you make this year find its way home.`];
  const stars = Array.from({ length: 70 }, () => `${rand(0, 100).toFixed(1)}vw ${rand(0, 62).toFixed(1)}vh 0 ${rand(0, 1.4).toFixed(1)}px rgba(255,255,255,${rand(.3, .9).toFixed(2)})`).join(',');
  const root = html(`<div class="lan">
    <div class="lan-stars" style="box-shadow:${stars}"></div>
    <svg class="lan-hills" viewBox="0 0 1200 200" preserveAspectRatio="none"><path d="M0 120 Q150 60 300 110 T600 100 T900 90 T1200 110 V200 H0Z" fill="#1c1838"/><path d="M0 160 Q200 110 420 150 T820 140 T1200 150 V200 H0Z" fill="#120f26"/></svg>
    <div class="lan-sky"></div>
    <div class="lan-c">
      <div class="lan-intro">
        <p class="eyebrow">make a wish</p>
        <h1>Happy Birthday,<br><i>${esc(n.to)}</i></h1>
        <p class="lan-lead">Close your eyes, make a wish,<br>then let your lantern go.</p>
      </div>
      <div class="lan-wish" hidden>
        <h1>Happy Birthday, <i>${esc(n.to)}</i></h1>
        <div class="lan-card">${M.map(m => `<p class="rv">${paras(m)}</p>`).join('')}${n.from ? `<p class="rv lan-from">with love, ${esc(n.from)}</p>` : ''}</div>
        <p class="hint">tap the sky to send up more</p>
      </div>
      <div class="lan-main"><div class="lantern big"></div></div>
      <button class="btn lan-go">Let it go ✨</button>
    </div>
  </div>`);
  app.appendChild(root);
  const sky = $('.lan-sky', root);
  let live = 0, released = false;
  function spawn(x, big) {
    if (live > 36) return; live++;
    const w = big ? rand(34, 48) : rand(14, 30);
    const el = html(`<div class="lantern fly" style="left:${x ?? rand(2, 94)}vw;--w:${w}px;--d:${rand(11, 19).toFixed(1)}s;--sx:${rand(-40, 40).toFixed(0)}px;opacity:${(w / 48 * .6 + .4).toFixed(2)}"></div>`);
    el.addEventListener('animationend', () => { el.remove(); live--; });
    sky.appendChild(el);
  }
  function release() {
    if (released) return; released = true;
    const main = $('.lan-main .lantern', root), r = main.getBoundingClientRect();
    main.classList.add('rise'); $('.lan-go', root).remove();
    FX.burst(r.left + r.width / 2, r.top + r.height / 2, 40, { shapes: ['star', 'dot'], colors: ['#ffd27a', '#ffb347', '#fff3c4'], g: -.02, speed: [1, 5], min: 5, max: 10 });
    track('step', 'Released the lantern');
    for (let k = 0; k < 14; k++) later(() => spawn(), k * 260);
    const id = RUN, loop = () => { if (id !== RUN) return; spawn(); setTimeout(loop, 1500); };
    later(loop, 4000);
    later(() => {
      $('.lan-intro', root).remove(); $('.lan-main', root).remove();
      const w = $('.lan-wish', root); w.hidden = false; w.classList.add('swap');
      const rv = $$('.rv', w);
      rv.forEach((p, k) => later(() => { p.classList.add('in'); if (k === rv.length - 1) done(3000); }, 700 + k * 900));
    }, 2600);
  }
  $('.lan-go', root).onclick = release;
  $('.lan-main', root).onclick = release;
  root.addEventListener('click', e => { if (released && !e.target.closest('button,.lan-card')) spawn(e.clientX / innerWidth * 100 - 2, true); });
};

/* ---------- LETTER 1 · POSTCARD ---------- */
const STAMP = `<svg viewBox="0 0 60 74"><rect width="60" height="74" fill="#fff8ea"/><rect x="4" y="4" width="52" height="66" fill="#f4a988"/>
  <circle cx="30" cy="30" r="10" fill="#ffe1a6"/><path d="M4 50 Q18 38 30 48 T56 44 V70 H4Z" fill="#5f8f7a"/><path d="M4 58 Q22 50 36 58 T56 56 V70 H4Z" fill="#3f6b5c"/>
  <text x="30" y="14" text-anchor="middle" font-size="7" font-family="Georgia,serif" fill="#7a2e2e" letter-spacing="1">₹ 5</text></svg>`;
DESIGNS['letter-1'] = n => {
  const P = n.messages.length ? n.messages : ['Just a few words to say that you matter, more than you probably know.'];
  const front = html(`<div class="pc scene-in">
    <p class="eyebrow">mail for ${esc(n.to)}</p>
    <div class="pc-card pc-front" role="button" tabindex="0" aria-label="Turn the postcard over">
      <svg class="pc-art" viewBox="0 0 300 200" preserveAspectRatio="xMidYMid slice">
        <defs><linearGradient id="pcs" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffcf9e"/><stop offset=".6" stop-color="#ffa48f"/><stop offset="1" stop-color="#f6b9a8"/></linearGradient></defs>
        <rect width="300" height="200" fill="url(#pcs)"/>
        <circle cx="210" cy="104" r="34" fill="#fff0c7"/>
        <path d="M0 120 Q60 92 120 116 T240 108 T300 112 V200 H0Z" fill="#e98a7c"/>
        <path d="M0 132 H300 V200 H0Z" fill="#5d9aa3"/>
        <path d="M0 140 Q75 134 150 140 T300 140" stroke="#8cc3c4" stroke-width="2" fill="none"/>
        <path d="M0 156 Q75 150 150 156 T300 156" stroke="#8cc3c4" stroke-width="2" fill="none" opacity=".7"/>
        <g transform="translate(70 104)"><path d="M0 26 L36 26 L30 34 L6 34Z" fill="#7a3b3b"/><path d="M17 0 V25 L4 25Z" fill="#fff"/><path d="M19 4 V25 L33 25Z" fill="#ffe9d6"/></g>
        <path d="M150 44 q5 -5 10 0 q5 -5 10 0 M178 30 q4 -4 8 0 q4 -4 8 0" stroke="#7a3b3b" stroke-width="1.6" fill="none"/>
      </svg>
      <div class="pc-title"><span>thinking of you,</span><b>${esc(n.to)}</b></div>
    </div>
    <button class="btn" data-a="flip">Turn it over</button>
  </div>`);
  const back = html(`<div class="pc">
    <div class="pc-card pc-back">
      <div class="pc-msg">
        <p class="pc-dear">Dear ${esc(n.to)},</p>
        ${P.map(p => `<p class="rv">${paras(p)}</p>`).join('')}
        <p class="rv pc-sign">${n.from ? `love,<br><b>${esc(n.from)}</b>` : 'with love'}</p>
      </div>
      <div class="pc-side">
        <div class="pc-stamp">${STAMP}</div>
        <svg class="pc-mark" viewBox="0 0 90 90"><circle cx="45" cy="45" r="36" fill="none" stroke="#7a2e2e" stroke-width="2"/><circle cx="45" cy="45" r="28" fill="none" stroke="#7a2e2e" stroke-width="1"/>
          <text x="45" y="42" text-anchor="middle" font-size="8" fill="#7a2e2e" font-family="Georgia,serif" letter-spacing="1">SENT WITH</text><text x="45" y="54" text-anchor="middle" font-size="8" fill="#7a2e2e" font-family="Georgia,serif" letter-spacing="1">LOVE</text></svg>
        <div class="pc-addr"><span>${esc(n.to)}</span><span></span><span>${esc(today({ day: 'numeric', month: 'short', year: 'numeric' }))}</span></div>
      </div>
    </div>
    <button class="link" data-a="front">↺ see the front again</button>
  </div>`);
  app.appendChild(front);
  let flipping = false;
  function flip() {
    if (flipping) return; flipping = true;
    track('step', 'Turned the postcard over');
    $('.pc-front', front).classList.add('flip-out');
    later(() => {
      front.replaceWith(back); back.classList.add('scene-in');
      $('.pc-back', back).classList.add('flip-in');
      app.scrollTop = 0;
      const rv = $$('.rv', back);
      rv.forEach((p, k) => later(() => { p.classList.add('in'); if (k === rv.length - 1) done(2400); }, 900 + k * 750));
    }, 480);
  }
  $('[data-a=flip]', front).onclick = flip;
  $('.pc-front', front).onclick = flip;
  $('.pc-front', front).onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); flip(); } };
  $('[data-a=front]', back).onclick = () => {
    back.replaceWith(front); flipping = false;
    $('.pc-front', front).classList.remove('flip-out'); $$('.rv', back).forEach(p => p.classList.remove('in'));
  };
};

/* ---------- LETTER 2 · JOURNAL ---------- */
DESIGNS['letter-2'] = n => {
  const P = n.messages.length ? n.messages : ['Just a few words to say that you matter, more than you probably know.'];
  const pages = P.map((p, k) => `${k === 0 ? `<p class="jr-dear">Dear ${esc(n.to)},</p>` : ''}<p>${paras(p)}</p>
    ${k === P.length - 1 ? `<p class="jr-sign">${n.from ? `always,<br><b>${esc(n.from)}</b>` : 'always.'}</p>` : ''}`);
  const root = html(`<div class="jr">
    <div class="jr-closed">
      <p class="eyebrow">something to read slowly</p>
      <div class="jr-book" role="button" tabindex="0" aria-label="Open the journal">
        <div class="jr-cover"><div class="jr-frame"><span class="jr-orn">❦</span><b>for ${esc(n.to)}</b>${n.from ? `<small>from ${esc(n.from)}</small>` : ''}</div></div>
        <div class="jr-edge"></div>
      </div>
      <button class="btn" data-a="open">Open it</button>
    </div>
    <div class="jr-open" hidden>
      <div class="jr-stack">${pages.map((p, k) => `<article class="jr-page" style="z-index:${50 - k}"><div class="jr-text">${p}</div><span class="jr-no">${k + 1}</span></article>`).join('')}</div>
      <div class="jr-nav"><button class="btn ghost" data-a="prev">‹</button><span class="jr-count"></span><button class="btn ghost" data-a="next">›</button></div>
      <button class="link" data-a="close">close the book</button>
    </div>
  </div>`);
  app.appendChild(root);
  const pg = $$('.jr-page', root);
  let i = 0;
  function at(k) {
    i = Math.max(0, Math.min(pg.length - 1, k));
    pg.forEach((p, j) => p.classList.toggle('turned', j < i));
    $('.jr-count', root).textContent = `${i + 1} of ${pg.length}`;
    $('[data-a=prev]', root).disabled = i === 0;
    $('[data-a=next]', root).disabled = i === pg.length - 1;
    track('step', `Read page ${i + 1} of ${pg.length}`);
    if (i === pg.length - 1) done(3200);
  }
  function open() {
    const book = $('.jr-book', root);
    if (book.classList.contains('opening')) return;
    book.classList.add('opening');
    later(() => { $('.jr-closed', root).hidden = true; const o = $('.jr-open', root); o.hidden = false; o.classList.remove('swap'); void o.offsetWidth; o.classList.add('swap'); at(0); }, 1100);
  }
  root.onclick = e => {
    const a = e.target.closest('[data-a]')?.dataset.a;
    if (a === 'open') open();
    if (a === 'next') at(i + 1);
    if (a === 'prev') at(i - 1);
    if (a === 'close') { $('.jr-open', root).hidden = true; $('.jr-closed', root).hidden = false; $('.jr-book', root).classList.remove('opening'); }
  };
  $('.jr-book', root).onclick = open;
  $('.jr-book', root).onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); } };
  $('.jr-stack', root).onclick = e => { const r = e.currentTarget.getBoundingClientRect(); e.clientX - r.left > r.width * .4 ? at(i + 1) : at(i - 1); };
  swipe($('.jr-stack', root), () => at(i + 1), () => at(i - 1));
  addKeys(() => !$('.jr-open', root).hidden && at(i + 1), () => !$('.jr-open', root).hidden && at(i - 1));
};

/* ---------- input helpers ---------- */
function addKeys(next, prev) {
  const id = RUN;
  const h = e => {
    if (id !== RUN) return removeEventListener('keydown', h);
    if (e.target.closest && e.target.closest('textarea,input')) return;
    if (e.key === 'ArrowRight') next(); if (e.key === 'ArrowLeft') prev();
  };
  addEventListener('keydown', h);
}
function swipe(el, left, right) {
  let x = null;
  el.addEventListener('touchstart', e => { x = e.touches[0].clientX; }, { passive: true });
  el.addEventListener('touchend', e => {
    if (x === null) return; const dx = e.changedTouches[0].clientX - x; x = null;
    if (Math.abs(dx) > 50) { e.preventDefault(); dx < 0 ? left() : right(); }
  });
}

/* =====================================================================
   RENDER + BOOT
   ===================================================================== */
const THEME = { 'sorry-1': ['#17120f', '#d9a63c'], 'sorry-2': ['#c9a37a', '#e2557a'], 'birthday-1': ['#fff1e0', '#7b4dff'],
  'birthday-2': ['#14112b', '#f0a24a'], 'letter-1': ['#efe6d6', '#b4513f'], 'letter-2': ['#1d2420', '#8a2d3b'] };
const TITLE = { sorry: n => `For ${n.to} 🤍`, birthday: n => `Happy Birthday, ${n.to}! 🎂`, letter: n => `A letter for ${n.to} ✉️` };

function normalize(d) {
  const type = ['sorry', 'birthday', 'letter'].includes(d.type) ? d.type : 'sorry';
  return {
    type, design: Number(d.design) === 2 ? 2 : 1,
    to: String(d.to || '').trim() || 'you', from: String(d.from || '').trim(),
    messages: (d.messages || []).map(s => String(s).trim()).filter(Boolean).slice(0, 6),
    song: d.song || '', start: d.start || '', replies: !!d.replies, reply: d.reply || null
  };
}
function render(raw) {
  RUN++; FINISHED = false; FX.clear(); app.innerHTML = ''; app.scrollTop = 0;
  const n = normalize(raw), id = `${n.type}-${n.design}`;
  document.body.className = 'd-' + id;
  const [bg, acc] = THEME[id]; n.accent = acc;
  $('meta[name=theme-color]').content = bg;
  document.title = TITLE[n.type](n);
  Music.set(songUrl(n.song), parseStart(n.start));
  Reply.setup(n);
  DESIGNS[id](n);
}
function rest(msg) {
  document.body.className = 'd-rest';
  app.innerHTML = `<section class="scene"><p class="eyebrow">shh</p><h1 class="rest-h">Nothing here <i>just yet</i></h1>
    <p class="hint">${esc(msg || 'This little page is resting. Check back soon.')}</p></section>`;
}

(async function boot() {
  if (PREVIEW) {
    addEventListener('message', e => { if (e.origin === location.origin && e.data && e.data.type === 'preview') render(e.data.note || {}); });
    if (parent !== window) parent.postMessage({ type: 'preview-ready' }, location.origin);
    else render({ type: 'sorry', to: 'Preview', from: 'Manushi', messages: ['Open /admin to edit and preview notes.'] });
    return;
  }
  try {
    const r = await fetch('/api/note/' + encodeURIComponent(SLUG), { cache: 'no-store' });
    const d = await r.json();
    if (!d.ok) return rest();
    if (d.note.type !== parts[0]) history.replaceState(null, '', `/${d.note.type}/${SLUG}`);
    render(d.note);
    track('open');
  } catch (e) { rest('Couldn’t reach the note right now. Try refreshing in a moment.'); }
})();
