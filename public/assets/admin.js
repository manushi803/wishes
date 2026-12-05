'use strict';
/* wishes · admin — list, edit, live-preview and reply */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ORIGIN = location.origin;
const MAXM = 6;

const DESIGNS = {
  sorry: [
    { n: 1, name: 'Kintsugi Heart', desc: 'A cracked ceramic heart. Each note fills a crack with gold.', sw: ['#17120f', '#eadfcd', '#e6b445'] },
    { n: 2, name: 'Sticky Notes', desc: 'A pad of sticky notes on a desk. They peel them off one by one.', sw: ['#c9a37a', '#ffe46b', '#ffb4c8'] }
  ],
  birthday: [
    { n: 1, name: 'Scratch Card', desc: 'Bright and playful. They scratch the card to reveal your wish.', sw: ['#fff1e0', '#ff3f7f', '#7b4dff'] },
    { n: 2, name: 'Sky Lanterns', desc: 'Dusk sky. They release a lantern, then your wish appears.', sw: ['#14112b', '#5b3566', '#f0a24a'] }
  ],
  letter: [
    { n: 1, name: 'Postcard', desc: 'An illustrated postcard that flips over to your handwriting.', sw: ['#efe6d6', '#ffa48f', '#2f3e63'] },
    { n: 2, name: 'Journal', desc: 'A leather journal. One paragraph per page, with page turns.', sw: ['#1d2420', '#6e2533', '#e8c478'] }
  ]
};
const ICON = { sorry: '🤍', birthday: '🎂', letter: '✉️' };
const MSG_HELP = {
  sorry: ['Notes', 'Each note is shown one at a time. Up to 6.'],
  birthday: ['The wish', 'All of these show together as your wish. Usually 1–2 short paragraphs.'],
  letter: ['Paragraphs', 'Each one is a paragraph (a page in the Journal design). Up to 6.']
};

let NOTES = [], cur = null, orig = '', dirty = false, slugTouched = false, filter = 'all';

/* ---------------- api ---------------- */
async function api(action, data = {}) {
  const r = await fetch('/api/admin/' + action, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(data) });
  if (r.status === 401) { showLogin(); throw new Error('auth'); }
  const d = await r.json().catch(() => ({ ok: false, error: 'bad response' }));
  if (d.error === 'not-configured') toast('The site can’t reach your Sheet. Open /api/health to see why.');
  return d;
}
function toast(t) { const el = $('#toast'); el.textContent = t; el.classList.add('show'); clearTimeout(toast.t); toast.t = setTimeout(() => el.classList.remove('show'), 2600); }

/* ---------------- auth ---------------- */
function showLogin() { $('#appShell').hidden = true; $('#login').hidden = false; setTimeout(() => $('#pw').focus(), 50); }
$('#loginForm').onsubmit = async e => {
  e.preventDefault();
  $('#loginErr').textContent = '';
  const r = await fetch('/api/admin/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password: $('#pw').value }) });
  if (!r.ok) {
    const d = await r.json().catch(() => ({}));
    $('#loginErr').textContent = d.error === 'wrong' ? 'That’s not it. Try again.'
      : d.error === 'locked' ? 'Too many tries. Wait 15 minutes.'
      : d.error === 'no-password-set' ? 'ADMIN_PASSWORD isn’t set on the Worker yet.'
      : 'The site isn’t set up yet. Open /api/health to see what’s missing.';
    return;
  }
  $('#pw').value = ''; start();
};
$('#logout').onclick = async () => { await fetch('/api/admin/logout', { method: 'POST' }); showLogin(); };

/* ---------------- helpers ---------------- */
const CH = 'abcdefghjkmnpqrstuvwxyz23456789';
const randBit = (n = 4) => Array.from(crypto.getRandomValues(new Uint8Array(n)), b => CH[b % CH.length]).join('');
const slugify = s => String(s || '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 24) || 'note';
const linkOf = n => `${ORIGIN}/${n.type}/${n.slug}`;
const ago = iso => {
  if (!iso) return ''; const s = (Date.now() - new Date(iso)) / 1000;
  if (s < 60) return 'just now'; if (s < 3600) return Math.floor(s / 60) + 'm ago'; if (s < 86400) return Math.floor(s / 3600) + 'h ago';
  if (s < 86400 * 7) return Math.floor(s / 86400) + 'd ago';
  return new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
};
const blank = () => ({
  slug: '', type: 'sorry', design: 1, to: '', from: localStorage.getItem('wishes_from') || 'Manushi',
  messages: [''], song: '', start: '', active: true, replies: true, alerts: true
});

/* ---------------- list ---------------- */
function renderList() {
  const q = $('#search').value.trim().toLowerCase();
  const list = NOTES.filter(n => (filter === 'all' || n.type === filter) && (!q || n.to.toLowerCase().includes(q) || n.slug.includes(q)));
  $('#items').innerHTML = list.length ? list.map(n => `
    <button class="item ${n.slug === orig ? 'on' : ''} ${n.active ? '' : 'off'}" data-slug="${esc(n.slug)}">
      <span class="ic">${ICON[n.type]}</span>
      <span><b>${esc(n.to)}</b><small>${esc(n.choice || n.lastStep || (n.active ? 'Not opened yet' : 'Switched off'))}</small></span>
      <span class="op">${n.opens ? `👀 ${n.opens}<br>${ago(n.lastOpened)}` : ''}</span>
    </button>`).join('') : `<p class="empty">${NOTES.length ? 'No matches.' : 'No notes yet.<br>Make your first one →'}</p>`;
}
$('#items').onclick = e => { const b = e.target.closest('.item'); if (b) open(b.dataset.slug); };
$('#search').oninput = renderList;
$('#filters').onclick = e => { const c = e.target.closest('.chip'); if (!c) return; filter = c.dataset.f; $$('.chip').forEach(x => x.classList.toggle('on', x === c)); renderList(); };

async function load() {
  const d = await api('list');
  if (d.ok) { NOTES = d.notes; renderList(); }
  else $('#items').innerHTML = `<p class="empty">Couldn’t load notes.<br>${esc(d.error || '')}</p>`;
}

/* ---------------- editor ---------------- */
function confirmLeave() { return !dirty || confirm('You have unsaved changes. Discard them?'); }
function open(slug) {
  if (!confirmLeave()) return;
  const n = NOTES.find(x => x.slug === slug); if (!n) return;
  cur = JSON.parse(JSON.stringify(n)); if (!cur.messages.length) cur.messages = [''];
  orig = n.slug; slugTouched = true; fill(); setDirty(false); renderList();
  if (innerWidth < 760) $('#editor').scrollIntoView({ behavior: 'smooth' });
}
function newNote() {
  if (!confirmLeave()) return;
  cur = blank(); orig = ''; slugTouched = false; cur.slug = 'note-' + randBit();
  fill(); setDirty(false); renderList(); $('#to').focus();
}
$('#newBtn').onclick = newNote;

function fill() {
  $('#edTitle').innerHTML = orig ? `${esc(cur.to)} <i>· ${cur.type}</i>` : 'New <i>note</i>';
  $('#to').value = cur.to; $('#from').value = cur.from; $('#slug').value = cur.slug;
  $('#song').value = cur.song; $('#start').value = cur.start;
  $('#active').checked = cur.active; $('#replies').checked = cur.replies; $('#alerts').checked = cur.alerts;
  $('#delBtn').hidden = !orig;
  ['#copyBtn', '#waBtn', '#openBtn'].forEach(s => $(s).hidden = !orig);
  $('#stats').innerHTML = orig ? [
    `<span class="stat">Opened <b>${cur.opens || 0}×</b>${cur.lastOpened ? ` · last ${ago(cur.lastOpened)}` : ''}</span>`,
    cur.lastStep ? `<span class="stat">Got to: <b>${esc(cur.lastStep)}</b></span>` : '',
    cur.choice ? `<span class="stat">Chose: <b>${esc(cur.choice)}</b></span>` : '',
    `<span class="stat">Created ${cur.created ? new Date(cur.created).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '—'}</span>`
  ].join('') : '';
  renderType(); renderMsgs(); updLink(); sendPreview(true);
}
function renderType() {
  $$('#typeSeg button').forEach(b => b.classList.toggle('on', b.dataset.t === cur.type));
  $('#designs').innerHTML = DESIGNS[cur.type].map(d => `
    <button class="dz ${d.n === cur.design ? 'on' : ''}" data-d="${d.n}">
      <span class="sw">${d.sw.map(c => `<i style="background:${c}"></i>`).join('')}</span>
      <b>${d.name}</b><small>${d.desc}</small></button>`).join('');
  const [lbl, help] = MSG_HELP[cur.type];
  $('#msgLabel').textContent = lbl; $('#msgHelp').textContent = help;
}
function renderMsgs() {
  $('#msgs').innerHTML = cur.messages.map((m, i) => `
    <div class="msg"><span class="n">${i + 1}</span>
      <textarea class="f" data-i="${i}" rows="3" maxlength="3000" placeholder="${i === 0 ? 'Write from the heart…' : ''}">${esc(m)}</textarea>
      ${cur.messages.length > 1 ? `<button class="x" data-x="${i}" title="Remove">×</button>` : ''}</div>`).join('');
  $('#addMsg').hidden = cur.messages.length >= MAXM;
}
function updLink() {
  $('#slugBase').textContent = `${location.host}/${cur.type}/`;
  const ok = /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(cur.slug) && cur.slug.length >= 2;
  const taken = NOTES.some(n => n.slug === cur.slug && n.slug !== orig);
  const h = $('#slugHelp');
  h.classList.toggle('bad', !ok || taken);
  h.textContent = !ok ? 'Only lowercase letters, numbers and single dashes.' : taken ? 'Another note already uses this link.' : 'Lowercase letters, numbers and dashes. The random ending keeps links hard to guess.';
  const link = linkOf(cur);
  $('#openBtn').href = link;
  const intro = { sorry: 'I made something for you. Open it when you have a quiet minute 🤍', birthday: 'Happy birthday!! 🎂 I made you a little something. Sound on 🔊', letter: 'I wrote you a letter ✉️ Find a quiet corner.' }[cur.type];
  $('#waBtn').href = 'https://wa.me/?text=' + encodeURIComponent(`${intro}\n${link}`);
}
function setDirty(v) { dirty = v; $('#dirty').hidden = !v; }

function changed() { setDirty(true); updLink(); sendPreview(); }

$('#typeSeg').onclick = e => { const b = e.target.closest('button'); if (!b || b.dataset.t === cur.type) return; cur.type = b.dataset.t; cur.design = 1; renderType(); changed(); };
$('#designs').onclick = e => { const b = e.target.closest('.dz'); if (!b) return; cur.design = Number(b.dataset.d); renderType(); changed(); };
$('#to').oninput = e => {
  cur.to = e.target.value;
  if (!slugTouched && !orig) { const tail = cur.slug.split('-').pop(); cur.slug = `${slugify(cur.to)}-${/^[a-z0-9]{4}$/.test(tail) ? tail : randBit()}`; $('#slug').value = cur.slug; }
  changed();
};
$('#from').oninput = e => { cur.from = e.target.value; localStorage.setItem('wishes_from', cur.from); changed(); };
$('#slug').oninput = e => {
  slugTouched = true;
  const v = e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '-').replace(/-{2,}/g, '-');
  if (v !== e.target.value) e.target.value = v;
  cur.slug = v; changed();
};
$('#slug').onblur = e => { cur.slug = e.target.value.replace(/^-+|-+$/g, ''); e.target.value = cur.slug; updLink(); };
$('#slugNew').onclick = () => { cur.slug = `${slugify(cur.to || 'note')}-${randBit()}`; $('#slug').value = cur.slug; slugTouched = true; changed(); };
$('#msgs').oninput = e => { const t = e.target.closest('textarea'); if (!t) return; cur.messages[+t.dataset.i] = t.value; changed(); };
$('#msgs').onclick = e => { const x = e.target.closest('[data-x]'); if (!x) return; cur.messages.splice(+x.dataset.x, 1); renderMsgs(); changed(); };
$('#addMsg').onclick = () => { if (cur.messages.length >= MAXM) return; cur.messages.push(''); renderMsgs(); changed(); $$('#msgs textarea').pop().focus(); };
$('#song').oninput = e => { cur.song = e.target.value.trim(); changed(); };
$('#start').oninput = e => { cur.start = e.target.value.trim(); changed(); };
['active', 'replies', 'alerts'].forEach(k => $('#' + k).onchange = e => { cur[k] = e.target.checked; changed(); });

$('#saveBtn').onclick = save;
addEventListener('keydown', e => { if ((e.metaKey || e.ctrlKey) && e.key === 's') { e.preventDefault(); save(); } });
async function save() {
  if (!cur.to.trim()) { toast('Add their name first.'); $('#to').focus(); return; }
  if (!cur.messages.some(m => m.trim())) { toast('Write at least one message.'); return; }
  if ($('#slugHelp').classList.contains('bad')) { toast('Fix the link first.'); $('#slug').focus(); return; }
  const btn = $('#saveBtn'); btn.disabled = true; btn.textContent = 'Saving…';
  try {
    const d = await api('save', { note: { ...cur, messages: cur.messages.filter(m => m.trim()) }, originalSlug: orig });
    if (!d.ok) { toast({ 'slug-taken': 'That link is already used.', 'bad-slug': 'That link isn’t valid.', 'missing-name': 'Add their name first.' }[d.error] || 'Couldn’t save: ' + (d.error || 'unknown')); return; }
    const isNew = !orig;
    NOTES = [d.note, ...NOTES.filter(n => n.slug !== orig && n.slug !== d.note.slug)];
    cur = JSON.parse(JSON.stringify(d.note)); if (!cur.messages.length) cur.messages = [''];
    orig = cur.slug; slugTouched = true;
    fill(); setDirty(false); renderList();
    if (isNew) { try { await navigator.clipboard.writeText(linkOf(cur)); toast('Saved. The link is copied 💌'); } catch (e) { toast('Saved 💌'); } }
    else toast('Saved ✓');
  } catch (e) { if (e.message !== 'auth') toast('Couldn’t save. Check your connection.'); }
  finally { btn.disabled = false; btn.textContent = 'Save'; }
}
$('#delBtn').onclick = async () => {
  if (!orig || !confirm(`Delete the note for ${cur.to}? The link stops working. Replies stay in your sheet.`)) return;
  const d = await api('remove', { slug: orig });
  if (!d.ok) return toast('Couldn’t delete.');
  NOTES = NOTES.filter(n => n.slug !== orig); setDirty(false); toast('Deleted.');
  NOTES.length ? open(NOTES[0].slug) : newNote();
};
$('#copyBtn').onclick = async () => { try { await navigator.clipboard.writeText(linkOf(cur)); toast('Link copied'); } catch (e) { prompt('Copy this link:', linkOf(cur)); } };
addEventListener('beforeunload', e => { if (dirty) { e.preventDefault(); e.returnValue = ''; } });

/* ---------------- live preview ---------------- */
const frame = $('#frame');
let ready = false, pvT = 0;
addEventListener('message', e => { if (e.origin === ORIGIN && e.data?.type === 'preview-ready') { ready = true; sendPreview(true); } });
function sendPreview(now) {
  clearTimeout(pvT);
  const go = () => { if (ready && cur) frame.contentWindow.postMessage({ type: 'preview', note: { ...cur, messages: cur.messages.filter(m => m.trim()), reply: null } }, ORIGIN); };
  now ? go() : (pvT = setTimeout(go, 450));
}
$('#replay').onclick = () => sendPreview(true);
$('#sizeBtn').onclick = () => { const w = $('#phone').classList.toggle('wide'); $('#sizeBtn').textContent = w ? 'Phone' : 'Desktop'; };

/* ---------------- tabs & replies ---------------- */
$('.tabs').onclick = e => {
  const b = e.target.closest('[data-tab]'); if (!b) return;
  $$('.tabs button').forEach(x => x.classList.toggle('on', x === b));
  $('#tab-notes').hidden = b.dataset.tab !== 'notes';
  $('#tab-replies').hidden = b.dataset.tab !== 'replies';
  if (b.dataset.tab === 'replies') loadReplies();
};
let REPLIES = [];
async function loadReplies() {
  const d = await api('replies');
  if (!d.ok) { $('#repList').innerHTML = `<p class="empty">Couldn’t load replies.</p>`; return; }
  REPLIES = d.replies;
  const waiting = REPLIES.filter(r => !r.reply).length;
  $('#repCount').textContent = waiting ? `(${waiting})` : '';
  $('#repList').innerHTML = REPLIES.length ? REPLIES.map(r => `
    <article class="panel rc" data-row="${r.row}">
      <div class="rc-h"><b>${esc(r.to || r.slug)}</b><small>${esc(ago(r.at))} · ${esc(r.device || '')}</small>
        ${r.reply ? (r.seen ? '<span class="badge g">They saw your reply</span>' : '<span class="badge g">Replied</span>') : '<span class="badge">Waiting for you</span>'}</div>
      <div class="rc-m">${esc(r.text)}</div>
      ${r.contact ? `<p class="rc-c">Reach them at: <b>${esc(r.contact)}</b></p>` : ''}
      <textarea class="f" rows="3" maxlength="2000" placeholder="Write a reply. They’ll see it the next time they open their link.">${esc(r.reply)}</textarea>
      <div class="rc-a"><button class="b acc sm" data-send>${r.reply ? 'Update reply' : 'Send reply'}</button><a class="b line sm" href="${esc(ORIGIN + '/sorry/' + r.slug)}" target="_blank" rel="noopener">Their link ↗</a></div>
    </article>`).join('') : '<p class="empty">No replies yet. When someone writes back, it shows up here (and in your email).</p>';
}
$('#repList').onclick = async e => {
  const b = e.target.closest('[data-send]'); if (!b) return;
  const card = b.closest('.rc'), text = $('textarea', card).value.trim();
  b.disabled = true;
  const d = await api('reply', { row: Number(card.dataset.row), text });
  b.disabled = false;
  if (d.ok) { toast(text ? 'Reply saved. They’ll see it on their link 💌' : 'Reply removed.'); loadReplies(); } else toast('Couldn’t save the reply.');
};

/* ---------------- boot ---------------- */
async function start() {
  $('#login').hidden = true; $('#appShell').hidden = false;
  newNoteSilent();
  await load();
  if (NOTES.length) open(NOTES[0].slug);
  api('replies').then(d => { if (d.ok) { const w = d.replies.filter(r => !r.reply).length; $('#repCount').textContent = w ? `(${w})` : ''; } }).catch(() => {});
}
function newNoteSilent() { cur = blank(); cur.slug = 'note-' + randBit(); orig = ''; fill(); setDirty(false); }
(async () => {
  const me = await fetch('/api/admin/me').then(r => r.json()).catch(() => ({ ok: false }));
  me.ok ? start() : showLogin();
})();
