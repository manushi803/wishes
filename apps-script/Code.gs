/**
 * Wishes — Google Sheet backend for wishes.manushichoksi.com
 *
 * The website (a Cloudflare Worker) talks to this script. Only the Worker knows the API secret,
 * so nobody can read or change your notes by calling this script directly.
 *
 * Tabs (created by 💌 Wishes → Set up / repair sheets):
 *   Notes    one row per person. Edit here or (easier) at wishes.manushichoksi.com/admin
 *   Replies  what people write back. Type in "Your reply" and they see it next time they open their link.
 *
 * Setup:
 *   1. Paste this file into Extensions → Apps Script, save, reload the sheet.
 *   2. 💌 Wishes → Set up / repair sheets (approve the permissions once).
 *   3. Deploy → New deployment → Web app → Execute as: Me · Who has access: Anyone → Deploy.
 *   4. Copy the web-app URL (ends in /exec) and the secret from 💌 Wishes → Show API secret
 *      into Cloudflare as APPS_SCRIPT_URL and APPS_SCRIPT_SECRET.
 *   After editing this code later: Deploy → Manage deployments → ✏️ → Version: New version → Deploy
 *   (that keeps the same URL).
 */

// Must match APPS_SCRIPT_SECRET in the website's src/worker.js. Keep it private.
const API_SECRET = 'c08ac7276c70ff49b7a42a73ba0b2cc51a7d3284b081c4e4';

const NOTES = 'Notes', REPLIES = 'Replies', MAXM = 6;
const NOTE_HEAD = ['Slug', 'Type', 'Design', 'To', 'From', 'Active']
  .concat(Array.from({ length: MAXM }, (_, i) => 'Message ' + (i + 1)))
  .concat(['Song', 'Start at', 'Replies on', 'Alerts on', 'Opens', 'Last opened', 'Last step', 'Choice', 'Created', 'Updated']);
const REP_HEAD = ['Sent at', 'Slug', 'To', 'Their message', 'Contact', 'Device', 'Your reply', 'Reply seen'];
const C = name => NOTE_HEAD.indexOf(name);       // 0-based note column
const R = name => REP_HEAD.indexOf(name);        // 0-based reply column
const CHECKS = ['Active', 'Replies on', 'Alerts on'];
const DESIGN_NAMES = {
  sorry: ['Kintsugi Heart', 'Sticky Notes'],
  birthday: ['Scratch Card', 'Sky Lanterns'],
  letter: ['Postcard', 'Journal']
};
const P_ = () => PropertiesService.getScriptProperties();
const site_ = () => (P_().getProperty('SITE_URL') || 'https://wishes.manushichoksi.com').replace(/\/+$/, '');

/* ===================== menu & setup ===================== */
function onOpen() {
  SpreadsheetApp.getUi().createMenu('💌 Wishes')
    .addItem('Set up / repair sheets', 'setup')
    .addItem('Show API secret', 'showSecret')
    .addSeparator()
    .addItem('Set alert email…', 'setAlertEmail')
    .addItem('Set site address…', 'setSiteUrl')
    .addItem('Send a test alert', 'testAlert')
    .addSeparator()
    .addItem('Make a new API secret', 'rotateSecret')
    .addToUi();
}

function setup() {
  ensureSheets_();
  if (!P_().getProperty('API_SECRET')) newSecret_();
  showSecret();
}

function ensureSheets_() {
  const ss = SpreadsheetApp.getActive();
  const n = ss.getSheetByName(NOTES) || ss.insertSheet(NOTES, 0);
  const r = ss.getSheetByName(REPLIES) || ss.insertSheet(REPLIES, 1);
  const head = (sh, h, bg) => {
    sh.getRange(1, 1, 1, h.length).setValues([h]).setFontWeight('bold').setBackground(bg).setFontColor('#ffffff');
    sh.setFrozenRows(1);
  };
  head(n, NOTE_HEAD, '#3b1f2b');
  head(r, REP_HEAD, '#5a2a3c');
  n.getRange(1, C('Message 1') + 1, 1, MAXM).setBackground('#6b3348');
  n.getRange(1, C('Opens') + 1, 1, 6).setBackground('#2f4a4a');
  n.getRange(2, C('Start at') + 1, n.getMaxRows() - 1, 1).setNumberFormat('@');
  n.setColumnWidth(C('Slug') + 1, 150);
  for (let i = 0; i < MAXM; i++) n.setColumnWidth(C('Message 1') + 1 + i, 260);
  n.getRange(2, C('Message 1') + 1, n.getMaxRows() - 1, MAXM).setWrap(true).setVerticalAlignment('top');
  r.setColumnWidth(R('Their message') + 1, 380); r.setColumnWidth(R('Your reply') + 1, 380);
  r.getRange('A:A').setNumberFormat('d mmm yyyy, h:mm am/pm');
  r.getRange(2, R('Their message') + 1, r.getMaxRows() - 1, 1).setWrap(true);
  r.getRange(2, R('Your reply') + 1, r.getMaxRows() - 1, 1).setWrap(true);
  const s1 = ss.getSheetByName('Sheet1');
  if (s1 && s1.getLastRow() === 0 && ss.getSheets().length > 2) ss.deleteSheet(s1);
}

function newSecret_() {
  const s = (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, '');
  P_().setProperty('API_SECRET', s);
  return s;
}
function showSecret() {
  const s = API_SECRET || P_().getProperty('API_SECRET') || newSecret_();
  const html = HtmlService.createHtmlOutput(
    `<div style="font:14px/1.5 system-ui,sans-serif;color:#2b1a22">
      <p>Paste this into Cloudflare as <b>APPS_SCRIPT_SECRET</b>:</p>
      <input style="width:100%;padding:8px;font:13px monospace" value="${s}" onclick="this.select()" readonly>
      <p style="color:#7a6370;margin-top:12px">Keep it private. Anyone with this secret and your script URL could change your notes.</p>
    </div>`).setWidth(460).setHeight(190);
  SpreadsheetApp.getUi().showModalDialog(html, '💌 API secret');
}
function rotateSecret() {
  const ui = SpreadsheetApp.getUi();
  if (ui.alert('Make a new secret?', 'The website stops working until you paste the new secret into Cloudflare.', ui.ButtonSet.OK_CANCEL) !== ui.Button.OK) return;
  newSecret_(); showSecret();
}
function setAlertEmail() {
  const ui = SpreadsheetApp.getUi();
  const r = ui.prompt('Alert email', `Where should "just opened" alerts and messages go?\n(now: ${alertEmail_()})`, ui.ButtonSet.OK_CANCEL);
  if (r.getSelectedButton() === ui.Button.OK && /@/.test(r.getResponseText())) P_().setProperty('ALERT_EMAIL', r.getResponseText().trim());
}
function setSiteUrl() {
  const ui = SpreadsheetApp.getUi();
  const r = ui.prompt('Site address', `Used for links in emails.\n(now: ${site_()})`, ui.ButtonSet.OK_CANCEL);
  if (r.getSelectedButton() === ui.Button.OK && /^https?:\/\//.test(r.getResponseText().trim())) P_().setProperty('SITE_URL', r.getResponseText().trim());
}
const alertEmail_ = () => P_().getProperty('ALERT_EMAIL') || Session.getEffectiveUser().getEmail();

/* ===================== web app ===================== */
function doGet() {
  return out_({ ok: true, service: 'wishes' });
}

function doPost(e) {
  let res;
  try {
    const p = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    const secret = API_SECRET || P_().getProperty('API_SECRET');
    res = (!secret || p.secret !== secret) ? { ok: false, error: 'unauthorized' } : route_(p);
  } catch (err) {
    res = { ok: false, error: String((err && err.message) || err) };
  }
  return out_(res);
}
const out_ = o => ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);

function route_(p) {
  switch (p.action) {
    case 'get': return getNote_(p.slug);
    case 'event': return event_(p);
    case 'message': return message_(p);
    case 'list': return { ok: true, notes: rows_().reverse().map(r => toNote_(r.v)) };
    case 'save': return save_(p.note, p.originalSlug);
    case 'remove': return remove_(p.slug);
    case 'replies': return replies_();
    case 'reply': return reply_(p.row, p.text);
  }
  return { ok: false, error: 'unknown action' };
}

/* ===================== data helpers ===================== */
function notesSheet_() {
  const ss = SpreadsheetApp.getActive();
  if (!ss.getSheetByName(NOTES)) ensureSheets_();
  return ss.getSheetByName(NOTES);
}
function repliesSheet_() {
  const ss = SpreadsheetApp.getActive();
  if (!ss.getSheetByName(REPLIES)) ensureSheets_();
  return ss.getSheetByName(REPLIES);
}
function rows_() {
  const sh = notesSheet_(), last = sh.getLastRow();
  if (last < 2) return [];
  return sh.getRange(2, 1, last - 1, NOTE_HEAD.length).getValues()
    .map((v, i) => ({ row: i + 2, v }))
    .filter(r => String(r.v[C('Slug')]).trim());
}
const slugOf_ = r => String(r.v[C('Slug')]).trim().toLowerCase();
function find_(slug) {
  slug = String(slug || '').trim().toLowerCase();
  return slug ? rows_().find(r => slugOf_(r) === slug) || null : null;
}
const normType_ = t => { t = String(t || '').trim().toLowerCase(); return (t === 'birthday' || t === 'letter') ? t : 'sorry'; };
const cap_ = s => s.charAt(0).toUpperCase() + s.slice(1);
const iso_ = v => v instanceof Date ? v.toISOString() : '';
const startText_ = v => v instanceof Date ? `${v.getHours() * 60 + v.getMinutes()}:${String(v.getSeconds()).padStart(2, '0')}` : String(v || '').trim();
const safe_ = (v, n) => { const s = String(v == null ? '' : v).replace(/\u0000/g, '').trim().slice(0, n || 500); return /^[=+\-@]/.test(s) ? "'" + s : s; };
const plain_ = v => String(v == null ? '' : v);

function toNote_(v) {
  const messages = [];
  for (let i = 0; i < MAXM; i++) { const m = plain_(v[C('Message ' + (i + 1))]).trim(); if (m) messages.push(m); }
  return {
    slug: plain_(v[C('Slug')]).trim(), type: normType_(v[C('Type')]), design: Number(v[C('Design')]) === 2 ? 2 : 1,
    to: plain_(v[C('To')]).trim(), from: plain_(v[C('From')]).trim(), active: v[C('Active')] === true, messages,
    song: plain_(v[C('Song')]).trim(), start: startText_(v[C('Start at')]),
    replies: v[C('Replies on')] === true, alerts: v[C('Alerts on')] === true,
    opens: Number(v[C('Opens')]) || 0, lastOpened: iso_(v[C('Last opened')]),
    lastStep: plain_(v[C('Last step')]), choice: plain_(v[C('Choice')]),
    created: iso_(v[C('Created')]), updated: iso_(v[C('Updated')])
  };
}

/* ===================== public ===================== */
function getNote_(slug) {
  const r = find_(slug);
  if (!r || r.v[C('Active')] !== true) return { ok: false };
  const n = toNote_(r.v);
  return { ok: true, note: {
    type: n.type, design: n.design, to: n.to, from: n.from, messages: n.messages,
    song: n.song, start: n.start, replies: n.replies, reply: n.replies ? latestReply_(n.slug) : null
  } };
}

function event_(p) {
  const ev = String(p.ev || '');
  let alertFor = null, opens = 0;
  const lock = LockService.getScriptLock(); lock.waitLock(10000);
  try {
    const r = find_(p.slug);
    if (!r || r.v[C('Active')] !== true) return { ok: false };
    if (ev === 'replyseen') { markSeen_(slugOf_(r), p.v); return { ok: true }; }
    const sh = notesSheet_(), set = (name, val) => sh.getRange(r.row, C(name) + 1).setValue(val);
    if (ev === 'open') {
      opens = (Number(r.v[C('Opens')]) || 0) + 1;
      set('Opens', opens); set('Last opened', new Date());
      if (!r.v[C('Last step')]) set('Last step', 'Opened');
      if (r.v[C('Alerts on')] === true) alertFor = toNote_(r.v);
    } else if (ev === 'step') set('Last step', safe_(p.v, 80));
    else if (ev === 'finish') set('Last step', 'Read to the end ✓');
    else if (ev === 'choice') set('Choice', safe_(p.v, 60));
  } finally { lock.releaseLock(); }
  if (alertFor) try { alertOpen_(alertFor, opens, p.dev); } catch (e) {}
  return { ok: true };
}

function message_(p) {
  const r = find_(p.slug);
  if (!r || r.v[C('Active')] !== true || r.v[C('Replies on')] !== true) return { ok: false, error: 'off' };
  const text = String(p.text || '').trim().slice(0, 1000);
  if (!text) return { ok: false, error: 'empty' };
  const cache = CacheService.getScriptCache(), ck = 'msg_' + slugOf_(r), n = Number(cache.get(ck) || 0);
  if (n >= 6) return { ok: false, error: 'limit' };
  cache.put(ck, String(n + 1), 3600);
  const note = toNote_(r.v), now = new Date(), contact = String(p.contact || '').trim().slice(0, 150);
  const lock = LockService.getScriptLock(); lock.waitLock(10000);
  try {
    repliesSheet_().appendRow([now, note.slug, safe_(note.to, 80), safe_(text, 1000), safe_(contact, 150), safe_(p.dev, 60), '', '']);
  } finally { lock.releaseLock(); }
  try { messageEmail_(note, text, contact, p.dev); } catch (e) {}
  return { ok: true };
}

function latestReply_(slug) {
  const sh = repliesSheet_();
  if (sh.getLastRow() < 2) return null;
  const v = sh.getRange(2, 1, sh.getLastRow() - 1, REP_HEAD.length).getValues();
  for (let i = v.length - 1; i >= 0; i--) {
    if (String(v[i][R('Slug')]).trim().toLowerCase() === slug && String(v[i][R('Your reply')]).trim())
      return { text: String(v[i][R('Your reply')]).trim(), msg: String(v[i][R('Their message')]), row: i + 2 };
  }
  return null;
}
function markSeen_(slug, row) {
  const sh = repliesSheet_(), r = parseInt(row, 10);
  if (!(r >= 2) || r > sh.getLastRow()) return;
  if (String(sh.getRange(r, R('Slug') + 1).getValue()).trim().toLowerCase() !== slug) return;
  const cell = sh.getRange(r, R('Reply seen') + 1);
  if (!cell.getValue()) cell.setValue(new Date());
}

/* ===================== admin ===================== */
function save_(n, orig) {
  if (!n) return { ok: false, error: 'missing' };
  const slug = String(n.slug || '').trim().toLowerCase();
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) || slug.length < 2 || slug.length > 60) return { ok: false, error: 'bad-slug' };
  if (!String(n.to || '').trim()) return { ok: false, error: 'missing-name' };
  const lock = LockService.getScriptLock(); lock.waitLock(10000);
  try {
    const all = rows_(), o = String(orig || '').trim().toLowerCase();
    const origRow = o ? all.find(r => slugOf_(r) === o) || null : null;
    if (all.some(r => slugOf_(r) === slug && r !== origRow)) return { ok: false, error: 'slug-taken' };
    const sh = notesSheet_(), now = new Date();
    const msgs = (n.messages || []).map(s => String(s).trim()).filter(Boolean).slice(0, MAXM);
    const v = origRow ? origRow.v.slice() : NOTE_HEAD.map(() => '');
    v[C('Slug')] = slug;
    v[C('Type')] = cap_(normType_(n.type));
    v[C('Design')] = Number(n.design) === 2 ? 2 : 1;
    v[C('To')] = safe_(n.to, 80);
    v[C('From')] = safe_(n.from, 80);
    v[C('Active')] = n.active !== false;
    for (let i = 0; i < MAXM; i++) v[C('Message ' + (i + 1))] = safe_(msgs[i] || '', 3000);
    v[C('Song')] = safe_(n.song, 500);
    v[C('Start at')] = safe_(n.start, 12);
    v[C('Replies on')] = !!n.replies;
    v[C('Alerts on')] = !!n.alerts;
    if (!origRow) { v[C('Opens')] = 0; v[C('Created')] = now; }
    v[C('Updated')] = now;
    const row = origRow ? origRow.row : sh.getLastRow() + 1;
    sh.getRange(row, C('Start at') + 1).setNumberFormat('@');
    CHECKS.forEach(k => sh.getRange(row, C(k) + 1).insertCheckboxes());
    sh.getRange(row, 1, 1, NOTE_HEAD.length).setValues([v]);
    if (origRow && o !== slug) renameReplies_(o, slug);
    return { ok: true, note: toNote_(sh.getRange(row, 1, 1, NOTE_HEAD.length).getValues()[0]) };
  } finally { lock.releaseLock(); }
}

function renameReplies_(from, to) {
  const sh = repliesSheet_();
  if (sh.getLastRow() < 2) return;
  const rng = sh.getRange(2, R('Slug') + 1, sh.getLastRow() - 1, 1);
  rng.setValues(rng.getValues().map(([s]) => [String(s).trim().toLowerCase() === from ? to : s]));
}

function remove_(slug) {
  const lock = LockService.getScriptLock(); lock.waitLock(10000);
  try {
    const r = find_(slug);
    if (!r) return { ok: false, error: 'not-found' };
    notesSheet_().deleteRow(r.row);
    return { ok: true };
  } finally { lock.releaseLock(); }
}

function replies_() {
  const sh = repliesSheet_();
  if (sh.getLastRow() < 2) return { ok: true, replies: [] };
  const v = sh.getRange(2, 1, sh.getLastRow() - 1, REP_HEAD.length).getValues();
  const list = v.map((x, i) => ({
    row: i + 2, at: iso_(x[R('Sent at')]), slug: plain_(x[R('Slug')]), to: plain_(x[R('To')]),
    text: plain_(x[R('Their message')]), contact: plain_(x[R('Contact')]), device: plain_(x[R('Device')]),
    reply: plain_(x[R('Your reply')]), seen: iso_(x[R('Reply seen')])
  })).filter(x => x.text);
  return { ok: true, replies: list.reverse() };
}

function reply_(row, text) {
  const sh = repliesSheet_(), r = parseInt(row, 10);
  if (!(r >= 2) || r > sh.getLastRow()) return { ok: false, error: 'not-found' };
  const old = String(sh.getRange(r, R('Your reply') + 1).getValue());
  const t = String(text || '').trim();
  sh.getRange(r, R('Your reply') + 1).setValue(safe_(t, 2000));
  if (t !== old.trim()) sh.getRange(r, R('Reply seen') + 1).setValue('');
  return { ok: true };
}

/* ===================== emails ===================== */
const h_ = s => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const ord_ = n => n + (n % 100 >= 11 && n % 100 <= 13 ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' }[n % 10] || 'th'));
const what_ = t => ({ sorry: 'sorry note', birthday: 'birthday wish', letter: 'letter' })[t];
const link_ = n => `${site_()}/${n.type}/${n.slug}`;
const page_ = n => `${cap_(n.type)} · ${(DESIGN_NAMES[n.type] || [])[n.design - 1] || 'Design ' + n.design}`;

function shell_(o) {
  const rows = (o.meta || []).map(([k, v]) => `<tr><td style="padding:4px 0;color:#8f7884;font-size:13px;width:96px">${k}</td><td style="padding:4px 0;font-size:14px">${v}</td></tr>`).join('');
  return `<div style="background:#f6efe9;padding:26px 12px;font-family:Helvetica,Arial,sans-serif;color:#2b1a22">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:540px;margin:0 auto;background:#fff;border-radius:18px;overflow:hidden">
      <tr><td style="background:#2b1a22;padding:24px 26px;color:#fff">
        <div style="font-size:11px;letter-spacing:3px;text-transform:uppercase;color:#e7b6c4">${o.kicker}</div>
        <div style="font-family:Georgia,serif;font-size:25px;margin-top:6px">${o.title}</div></td></tr>
      <tr><td style="padding:24px 26px">${o.body || ''}<table role="presentation" style="width:100%;margin-top:14px">${rows}</table>
        <div style="margin-top:22px"><a href="${site_()}/admin" style="display:inline-block;background:#b9475f;color:#fff;text-decoration:none;padding:12px 22px;border-radius:999px;font-weight:bold;font-size:14px">Open your dashboard</a></div></td></tr>
    </table></div>`;
}

function alertOpen_(n, count, dev) {
  const again = count > 1;
  MailApp.sendEmail({
    to: alertEmail_(), name: 'Wishes',
    subject: again ? `👀 ${n.to} opened your ${what_(n.type)} again (${ord_(count)} time)` : `👀 ${n.to} just opened your ${what_(n.type)}`,
    htmlBody: shell_({
      kicker: again ? 'Opened again' : 'Opened just now',
      title: again ? `${h_(n.to)} is back` : `${h_(n.to)} is reading it`,
      body: `<p style="font-size:16px;line-height:1.6;margin:0">${again ? `That’s the <b>${ord_(count)}</b> time they’ve opened it.` : 'They just opened it for the first time.'}</p>`,
      meta: [['Page', h_(page_(n))], ['Link', `<a href="${h_(link_(n))}" style="color:#b9475f">${h_(link_(n))}</a>`], ['Device', h_(dev || '—')]]
    })
  });
}

function messageEmail_(n, text, contact, dev) {
  const email = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contact) ? contact : '';
  const o = {
    to: alertEmail_(), name: 'Wishes',
    subject: `💌 ${n.to} wrote back to your ${what_(n.type)}`,
    htmlBody: shell_({
      kicker: 'New message', title: `From ${h_(n.to)}`,
      body: `<div style="border-left:4px solid #b9475f;background:#fbf3f5;padding:14px 16px;border-radius:10px;font-size:16px;line-height:1.6;white-space:pre-wrap">${h_(text)}</div>
        ${contact ? `<p style="margin:14px 0 0;font-size:14px">Reach them at: <b>${h_(contact)}</b></p>` : ''}
        <p style="font-size:13px;color:#8f7884;margin:14px 0 0">Reply from the dashboard (Replies tab) and they’ll see it the next time they open their link.</p>`,
      meta: [['Page', h_(page_(n))], ['Device', h_(dev || '—')]]
    })
  };
  if (email) o.replyTo = email;
  MailApp.sendEmail(o);
}

function testAlert() {
  MailApp.sendEmail({ to: alertEmail_(), name: 'Wishes', subject: '✅ Wishes alerts are working',
    htmlBody: shell_({ kicker: 'All set', title: 'Alerts are working', body: `<p style="font-size:16px;margin:0">Open alerts and messages will arrive at <b>${h_(alertEmail_())}</b>.</p>` }) });
  SpreadsheetApp.getActive().toast('Test alert sent to ' + alertEmail_(), '💌 Wishes', 5);
}
