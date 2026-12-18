import {
  SPICE, PERSONAS, customPersona, roastSystem, roastUser, remixUser,
  debateSystem, DEBATE_OPEN, decodeParasSystem, judgeSystem, judgeUser, summarySystem,
} from '../prompts.js';
import { structured, testKey, getKey, SassError, MODELS, loadSettings, getModel, setModel, getRetryDemo, setRetryDemo } from './api.js';
import { SCHEMAS, decodeParasCheck, judgeCheck } from '../core/schemas.js';
import { fmtUSD } from '../core/pricing.js';
import { sfx, setMuted } from './sounds.js';
import { speak, setVoiceEnabled, isVoiceEnabled, stopSpeaking } from './voice.js';
import { downloadShareCard } from './share.js';

/* =========================================================
   State + helpers
   ========================================================= */
const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const state = {
  spice: 1,
  mode: 'idle',
  persona: null,
  busy: false,
  remixTabId: null,
  debate: null, // { article, messages, round }
};

const MOUTHS = [
  { d: 'M72 132 Q100 162 128 132', fill: 'none' }, // mild: big smile
  { d: 'M76 140 Q104 152 130 126', fill: 'none' }, // spicy: smirk
  { d: 'M70 128 Q100 172 130 128 Z', fill: '#15111d' }, // savage: evil grin
];
const HATS = { idle: '😏', roast: '🎤', debate: '⚖️' };
const IDLE_LINES = [
  'Pick a mode. I already have opinions.',
  "I've seen your tabs. We need to talk.",
  'Ready when you are. Emotionally? Never.',
];
const SPICE_LINES = [
  "Mild mode. I'll be nice. Ish.",
  'Spicy mode. Bring a glass of milk.',
  'Savage mode. No refunds. No therapy included.',
];

function setBubble(text) {
  const b = $('#bubble');
  b.textContent = text;
  b.classList.remove('flash');
  void b.offsetWidth;
  b.classList.add('flash');
}

function toast(msg, isErr = false) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.toggle('err', isErr);
  t.classList.remove('hidden');
  clearTimeout(toast._t);
  toast._t = setTimeout(() => t.classList.add('hidden'), isErr ? 6000 : 3500);
}

function mood(name, on = true) {
  document.body.classList.toggle(name, on);
}

function laugh() {
  mood('laughing', false);
  void document.body.offsetWidth;
  mood('laughing', true);
  setTimeout(() => mood('laughing', false), 1600);
}

function setHat(emoji) {
  const h = $('#hat');
  if (h.textContent === emoji) return;
  h.textContent = emoji;
  h.classList.remove('swap');
  void h.offsetWidth;
  h.classList.add('swap');
}

function savePrefs() {
  chrome.storage.local.set({
    prefs: { spice: state.spice, persona: state.persona, voice: isVoiceEnabled(), sound: $('#btnSound').getAttribute('aria-pressed') === 'true' },
  });
}

/* Runs a user action with a busy lock and friendly error handling. */
async function guard(fn) {
  if (state.busy) {
    toast("Hold on, I'm mid-sentence. 🎙️");
    return;
  }
  state.busy = true;
  $$('.primary, .showtime, .mode-btn').forEach((b) => (b.disabled = true));
  try {
    await fn();
  } catch (e) {
    handleError(e);
  } finally {
    state.busy = false;
    mood('talking', false);
    mood('thinking', false);
    $$('.primary, .showtime, .mode-btn').forEach((b) => (b.disabled = false));
  }
}

function handleError(e) {
  if (e?.name === 'AbortError') return;
  console.error(e);
  const msg = e instanceof SassError ? e.message : `Something broke: ${e?.message || e}`;
  toast(msg, true);
  setBubble('Ugh. Technical difficulties. Not my fault, obviously.');
  sfx.boo();
}

/* Wraps stream() so the mascot thinks, then talks while text arrives. */
/* Wraps a structured call: the mascot thinks, then talks while JSON streams in.
   After the reply, the stats strip shows validity, retries, latency, tokens and cost. */
async function ask(opts) {
  mood('thinking', true);
  hideStats();
  devStart();
  let started = false;
  try {
    const r = await structured({
      ...opts,
      onPartial: (partial, raw, attempt) => {
        devChunk(raw, attempt);
        if (!started) {
          started = true;
          mood('thinking', false);
          mood('talking', true);
        }
        opts.onPartial?.(partial, raw, attempt);
      },
      onRetry: (info) => {
        started = false;
        mood('talking', false);
        mood('thinking', true);
        setBubble('Hold on, my JSON came out wonky. Fixing it…');
        showRetryNotice(info.errors);
        devRetry(info.errors);
        opts.onRetry?.(info);
      },
    });
    showStats(r);
    devEnd(true);
    return r.data;
  } catch (e) {
    devEnd(false);
    if (e.result) showStats(e.result);
    throw e;
  } finally {
    mood('thinking', false);
    mood('talking', false);
  }
}

/* ---------- developer mode: live JSON stream ---------- */
// Always records, even while hidden, so switching DEV on mid-reply shows the stream so far.
const dev = { t0: 0, chunks: 0, head: '', chars: 0 };

function devRender(stateName, meta, text) {
  $('#devStream').dataset.state = stateName;
  $('#devMeta').textContent = meta;
  const pre = $('#devRaw');
  pre.textContent = text;
  pre.scrollTop = pre.scrollHeight;
}

const devCount = () => `${dev.chunks} chunks · ${dev.chars} chars · ${((performance.now() - dev.t0) / 1000).toFixed(1)}s`;

function devStart() {
  Object.assign(dev, { t0: performance.now(), chunks: 0, head: '', chars: 0 });
  devRender('live', `${MODELS[getModel()].label} · waiting for first token…`, '');
}

function devChunk(raw, attempt) {
  dev.chunks++;
  dev.chars = raw.length;
  devRender('live', `${attempt > 1 ? 'retry · ' : ''}${devCount()}`, dev.head + raw);
}

function devRetry(errors) {
  dev.head = `${$('#devRaw').textContent}\n\n// ❌ ${errors.join('; ')}\n// 🔁 retrying once\n\n`;
  devRender('live', 'retrying…', dev.head);
}

function devEnd(ok) {
  devRender(ok ? 'ok' : 'bad', `${ok ? '✅' : '❌'} ${devCount()}`, $('#devRaw').textContent);
}

function setDev(on) {
  document.body.classList.toggle('dev', on);
  $('#btnDev').setAttribute('aria-checked', String(on));
  // The retry demo checkbox is hidden outside developer mode, so don't leave it on.
  if (!on && getRetryDemo()) {
    setRetryDemo(false);
    $('#retryDemo').checked = false;
  }
}

/* ---------- stats strip ---------- */
function hideStats() {
  $('#stats').classList.add('hidden');
  $('#statsJson').classList.add('hidden');
}

function showRetryNotice(errors) {
  const el = $('#stats');
  el.classList.remove('hidden', 'ok', 'bad');
  el.classList.add('retrying');
  $('#statsLine').textContent = `🔁 Validation failed, retrying once: ${errors[0]}`;
  sfx.boo();
}

function showStats(r) {
  const el = $('#stats');
  el.classList.remove('hidden', 'retrying', 'ok', 'bad');
  el.classList.add(r.valid ? 'ok' : 'bad');
  const m = MODELS[r.model]?.label || r.model;
  const status = r.valid ? (r.retried ? '✅ Valid JSON after 1 retry' : '✅ Valid JSON, first try') : '❌ Invalid JSON after retry';
  const tok = r.usage.input_tokens + r.usage.output_tokens;
  $('#statsLine').textContent = `${status} · ${m} · ${(r.totalMs / 1000).toFixed(1)}s (first token ${(r.ttftMs / 1000).toFixed(1)}s) · ${tok} tok · ${fmtUSD(r.cost)}`;
  const parts = [];
  if (r.retried) {
    const a = r.attempts[0];
    parts.push(`// Attempt 1 failed validation:\n${a.errors.map((e) => `//   ${e}`).join('\n')}\n${a.raw.trim() || '(empty)'}\n`);
    parts.push(`// Attempt 2 ${r.valid ? 'passed' : 'failed'}:`);
  }
  parts.push(r.valid ? JSON.stringify(r.data, null, 2) : r.raw);
  $('#statsJson').textContent = parts.join('\n');
}

async function speakAndWait(text) {
  if (!isVoiceEnabled()) return;
  mood('talking', true);
  await Promise.race([speak(text, state.spice), sleep(30000)]);
  mood('talking', false);
}

/* ---------- tabs / content script ---------- */
async function activeTab() {
  const [t] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!t) throw new SassError('No active tab found. Click into a page and try again.');
  return t;
}

function canScript(url = '') {
  if (!/^(https?|file):/i.test(url)) return false;
  if (/^https:\/\/(chrome\.google\.com\/webstore|chromewebstore\.google\.com)/i.test(url)) return false;
  return true;
}

async function ensureContent(tab) {
  if (!canScript(tab.url)) {
    const where = (tab.url || 'this page').split('/').slice(0, 3).join('/');
    throw new SassError(`I can't read ${where}. Chrome keeps its own pages and the Web Store off-limits. Open a normal article and try again.`);
  }
  try {
    await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['content.js'] });
  } catch {
    throw new SassError("This page won't let me in. Try a regular website (file:// pages need 'Allow access to file URLs').");
  }
}

async function sendToTab(tabId, msg) {
  let r;
  try {
    r = await chrome.tabs.sendMessage(tabId, msg);
  } catch {
    throw new SassError('Lost contact with the page. Reload it and try again.');
  }
  if (!r?.ok) throw new SassError(r?.error || 'The page ignored me. Rude.');
  return r.data;
}

/* =========================================================
   Mode + spice
   ========================================================= */
function setMode(mode) {
  if (mode !== state.mode) hideStats();
  state.mode = mode;
  setSpice(mode === 'roast' ? 2 : 1, false);
  document.body.dataset.mode = mode;
  $$('.mode-btn').forEach((b) => b.classList.toggle('on', b.dataset.mode === mode));
  $$('.view').forEach((v) => v.classList.toggle('active', v.id === `view-${mode}`));
  setHat(mode === 'remix' ? currentPersona()?.emoji || '🎭' : HATS[mode]);
  const lines = {
    roast: 'Show me your tabs and I\u2019ll tell you who you are.',
    remix: 'Highlight something confusing. I\u2019ll make it make sense.',
    debate: 'Whatever this page says, I disagree. Fight me.',
  };
  if (lines[mode]) setBubble(lines[mode]);
}

function setSpice(level, announce = true) {
  state.spice = level;
  document.body.dataset.spice = String(level);
  const m = MOUTHS[level];
  const mouth = $('#mouth');
  mouth.setAttribute('d', m.d);
  mouth.style.fill = m.fill;
  if (announce) {
    setBubble(SPICE_LINES[level]);
    sfx.pop();
  }
  savePrefs();
}

/* =========================================================
   ROAST
   ========================================================= */
function makeLine(text, container) {
  const el = document.createElement('div');
  el.className = 'line';
  el.textContent = text;
  el.addEventListener('click', () => {
    container.querySelectorAll('.line').forEach((l) => l.classList.remove('picked'));
    el.classList.add('picked');
  });
  return el;
}

function domainOf(u) {
  try {
    return new URL(u).hostname.replace(/^www\./, '');
  } catch {
    return u;
  }
}

function normUrl(u) {
  try {
    const x = new URL(u);
    x.hash = '';
    return x.href;
  } catch {
    return u;
  }
}

async function runRoast() {
  const tab = await activeTab();
  await ensureContent(tab);
  const page = await sendToTab(tab.id, { type: 'ss-extract' });
  if (!page.text || page.text.length < 80) throw new SassError('This page has nothing to roast. Open a real page with some text.');

  const out = $('#roastOut');
  const linesEl = $('#roastLines');
  linesEl.innerHTML = '';
  out.classList.remove('hidden');
  const typing = document.createElement('div');
  typing.className = 'line typing';
  linesEl.append(typing);
  setBubble('Let me read this real quick…');

  let rendered = 0;
  const reset = () => {
    linesEl.querySelectorAll('.line:not(.typing)').forEach((l) => l.remove());
    typing.textContent = '';
    rendered = 0;
  };
  const data = await ask({
    schema: SCHEMAS.roast,
    system: roastSystem(state.spice),
    messages: [{ role: 'user', content: roastUser(page) }],
    maxTokens: 600,
    onRetry: reset,
    onPartial: (p) => {
      const jokes = Array.isArray(p.jokes) ? p.jokes.filter((j) => typeof j === 'string') : [];
      // Every joke except the last one is finished once the next one starts.
      while (rendered < jokes.length - 1) {
        linesEl.insertBefore(makeLine(jokes[rendered], linesEl), typing);
        rendered++;
        sfx.pop();
      }
      typing.textContent = jokes[jokes.length - 1] || '';
    },
  });

  const finalLines = data.jokes;
  typing.remove();
  linesEl.innerHTML = '';
  finalLines.forEach((j) => linesEl.append(makeLine(j, linesEl)));
  const meta = document.createElement('div');
  meta.className = 'roast-meta muted small';
  meta.textContent = `🔥 Burn level ${data.burn_level}/10 · Target: ${data.target}`;
  linesEl.append(meta);
  const last = [...linesEl.querySelectorAll('.line')].pop();
  if (last) last.classList.add('punch', 'picked');

  await sleep(250);
  sfx.rimshot();
  laugh();
  setBubble('Roasted. Scroll down for the damage.');
  out.scrollIntoView({ behavior: 'smooth', block: 'start' });
  await speakAndWait(finalLines.join('. '));
}

/* =========================================================
   REMIX
   ========================================================= */
function currentPersona() {
  const theme = ($('#customTheme')?.value || '').trim();
  if (theme) return customPersona(theme);
  return PERSONAS.find((p) => p.id === state.persona) || null;
}

function renderPersonas() {
  const box = $('#personas');
  box.innerHTML = '';
  for (const p of PERSONAS) {
    const b = document.createElement('button');
    b.className = 'persona' + (p.id === state.persona ? ' on' : '');
    b.dataset.id = p.id;
    const e = document.createElement('span');
    e.className = 'pe';
    e.textContent = p.emoji;
    b.append(e, document.createTextNode(p.name));
    b.addEventListener('click', () => {
      state.persona = p.id;
      $('#customTheme').value = '';
      $$('.persona').forEach((x) => x.classList.toggle('on', x.dataset.id === p.id));
      setHat(p.emoji);
      setBubble(`${p.name}, huh? Highlight something confusing.`);
      sfx.pop();
      savePrefs();
    });
    box.append(b);
  }
}

function needPersona() {
  if (!state.persona && !currentPersona()) {
    const p = PERSONAS[Math.floor(Math.random() * PERSONAS.length)];
    state.persona = p.id;
    renderPersonas();
    setHat(p.emoji);
    toast(`No world picked, so I chose ${p.name}.`);
  }
  return currentPersona();
}

async function runRemix() {
  const persona = needPersona();
  const tab = await activeTab();
  await ensureContent(tab);
  let selected = '';
  try {
    const [res] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: () => window.getSelection().toString() });
    selected = (res?.result || '').trim();
  } catch {
    throw new SassError("Couldn't read this page.");
  }
  const selectionOnly = selected.length > 0;
  const paras = await sendToTab(tab.id, { type: 'ss-prepare-remix', selectionOnly });
  if (!paras.length) throw new SassError(selectionOnly ? "I couldn't find a paragraph around your selection." : "I couldn't find readable paragraphs here. Highlight one, or try an article.");
  state.remixTabId = tab.id;

  $('#remixSel').classList.add('hidden');
  $('#remixToggle').classList.add('hidden');
  const status = $('#remixStatus');
  status.classList.remove('hidden');
  status.innerHTML = '';
  const label = document.createElement('div');
  label.textContent = `${persona.emoji} Translating ${selectionOnly ? `${paras.length} selected paragraph${paras.length > 1 ? 's' : ''}` : `${paras.length} paragraphs`} into ${persona.name}…`;
  const prog = document.createElement('div');
  prog.className = 'progress';
  const fill = document.createElement('div');
  prog.append(fill);
  status.append(label, prog);
  setBubble(`Translating this mess into ${persona.name}…`);
  sfx.whoosh();

  const sent = {};
  let lastFlush = 0;
  // Pushes streamed paragraphs onto the page. A paragraph is done once the next one starts.
  const flush = (list, final) => {
    const items = (Array.isArray(list) ? list : []).filter((p) => p && Number.isInteger(p.i) && p.i < paras.length && typeof p.text === 'string');
    items.forEach((p, k) => {
      const text = p.text.trim();
      const done = final || k + 1 < items.length;
      if (!text || sent[p.i] === text + done) return;
      sent[p.i] = text + done;
      chrome.tabs.sendMessage(tab.id, { type: 'ss-set-para', idx: p.i, text, done }).catch(() => {});
    });
    fill.style.width = `${Math.min(100, (items.length / paras.length) * 100)}%`;
  };

  const data = await ask({
    schema: SCHEMAS.decodeParas,
    extraCheck: decodeParasCheck(paras.length),
    system: decodeParasSystem(persona.name, state.spice),
    messages: [{ role: 'user', content: remixUser(paras) }],
    maxTokens: 6000,
    onRetry: () => {
      for (const k of Object.keys(sent)) delete sent[k];
      fill.style.width = '0%';
    },
    onPartial: (p) => {
      const now = performance.now();
      if (now - lastFlush > 120) {
        lastFlush = now;
        flush(p.paragraphs, false);
      }
    },
  });
  flush(data.paragraphs, true);
  await sendToTab(tab.id, { type: 'ss-finish-remix', label: persona.name });

  fill.style.width = '100%';
  label.textContent = `${persona.emoji} Done. Rewritten on the page in ${persona.name}.`;
  $('#remixToggle').classList.remove('hidden');
  $$('#remixToggle button').forEach((b) => b.classList.toggle('on', b.dataset.show === 'remixed'));
  sfx.ding();
  laugh();
  setBubble('There. Was that so hard? Flip the toggle for the original.');
  if (data.paragraphs[0]) await speakAndWait(data.paragraphs[0].text.slice(0, 400));
}

async function toggleRemix(show) {
  if (!state.remixTabId) return;
  await sendToTab(state.remixTabId, { type: 'ss-toggle', mode: show });
  $$('#remixToggle button').forEach((b) => b.classList.toggle('on', b.dataset.show === show));
  sfx.pop();
}

/* =========================================================
   DEBATE
   ========================================================= */
// Sidekick turns are stored as their validated JSON, so the model sees a consistent format.
const turnText = (m) => {
  if (m.role !== 'assistant') return m.content;
  try {
    return JSON.parse(m.content).reply;
  } catch {
    return m.content;
  }
};

function addMsg(who, text) {
  const el = document.createElement('div');
  el.className = `msg ${who}`;
  const w = document.createElement('span');
  w.className = 'who';
  w.textContent = who === 'ai' ? 'Sidekick' : 'You';
  const body = document.createElement('span');
  body.className = 'body';
  body.textContent = text;
  el.append(w, body);
  if (who === 'ai') {
    el.classList.add('clickable');
    el.addEventListener('click', () => {
      $$('.msg.ai').forEach((m) => m.classList.remove('picked'));
      el.classList.add('picked');
    });
  }
  $('#chat').append(el);
  el.scrollIntoView({ behavior: 'smooth', block: 'end' });
  return body;
}

function setMeter(userScore) {
  // userScore: 100 = user winning (needle left, green side)
  const left = 100 - userScore;
  $('#meterNeedle').style.left = `${Math.max(2, Math.min(98, left))}%`;
}

async function articleFromTab() {
  const tab = await activeTab();
  await ensureContent(tab);
  const data = await sendToTab(tab.id, { type: 'ss-extract' });
  if (!data.text || data.text.length < 200) throw new SassError('Not enough here to argue with. Find a juicy article or opinion piece.');
  return data;
}

async function startDebate(article) {
  article = article || (await articleFromTab());
  state.debate = { article, messages: [{ role: 'user', content: DEBATE_OPEN }], round: 0 };

  $('#chat').innerHTML = '';
  $('#judgeCard').classList.add('hidden');
  $('#btnJudge').classList.add('hidden');
  $('#debateEnd').classList.add('hidden');
  $('#summaryCard').classList.add('hidden');
  const topic = $('#debateTopic');
  topic.innerHTML = '';
  const b = document.createElement('b');
  b.textContent = article.title || 'Untitled';
  topic.append('Debating: ', b);
  topic.classList.remove('hidden');
  $('#meterWrap').classList.remove('hidden');
  $('#roundLabel').textContent = 'Opening';
  setMeter(50);
  setBubble('Oh, you believe this? Let me fix that.');
  sfx.whoosh();

  await aiTurn();
  $('#debateForm').classList.remove('hidden');
  $('#roundLabel').textContent = 'Round 1 / 3';
  $('#debateInput').focus();
}

async function aiTurn() {
  const d = state.debate;
  const body = addMsg('ai', '');
  body.parentElement.classList.add('typing-cursor');
  const data = await ask({
    schema: SCHEMAS.debate,
    system: debateSystem(state.spice, d.article),
    messages: d.messages,
    maxTokens: 450,
    onRetry: () => (body.textContent = ''),
    onPartial: (p) => {
      if (typeof p.reply === 'string') body.textContent = p.reply;
      body.parentElement.scrollIntoView({ block: 'end' });
    },
  });
  body.parentElement.classList.remove('typing-cursor');
  body.textContent = data.reply;
  const tag = document.createElement('span');
  tag.className = 'tactic';
  tag.textContent = data.tactic;
  body.parentElement.append(tag);
  d.messages.push({ role: 'assistant', content: JSON.stringify(data) });
  setMeter(data.user_winning);
  await speakAndWait(data.reply);
  return data.reply;
}

async function sendRebuttal(text) {
  const d = state.debate;
  if (!d || d.round >= 3) return;
  addMsg('me', text);
  d.messages.push({ role: 'user', content: text });
  d.round++;
  $('#debateForm').classList.add('hidden');
  await aiTurn();
  if (d.round >= 3) {
    $('#roundLabel').textContent = 'Final';
    $('#btnJudge').classList.remove('hidden');
    $('#debateEnd').classList.remove('hidden');
    setBubble("That's three rounds. Let's see who the judge loves more. (Me.)");
  } else {
    $('#roundLabel').textContent = `Round ${d.round + 1} / 3`;
    $('#debateForm').classList.remove('hidden');
    $('#debateInput').focus();
  }
}

async function runJudge() {
  const d = state.debate;
  if (!d) return;
  $('#btnJudge').classList.add('hidden');
  setBubble('The judge is deliberating… 🧑‍⚖️');
  const j = await ask({
    schema: SCHEMAS.judge,
    extraCheck: judgeCheck,
    system: judgeSystem(),
    messages: [{ role: 'user', content: judgeUser(d.article, debateTranscript('USER')) }],
    maxTokens: 700,
  });
  d.judge = j;
  renderJudge(j);
}

function renderJudge(j) {
  const card = $('#judgeCard');
  card.innerHTML = '';
  card.classList.remove('hidden');

  const h = document.createElement('h3');
  h.textContent = '⚖️ The Verdict';
  card.append(h);

  const grid = document.createElement('div');
  grid.className = 'scores';
  ['', '🙋 You', '😈 Sidekick'].forEach((t) => {
    const c = document.createElement('div');
    c.className = 'hd';
    c.textContent = t;
    grid.append(c);
  });
  const bars = [];
  for (const k of ['logic', 'facts', 'sass']) {
    const lab = document.createElement('div');
    lab.textContent = k[0].toUpperCase() + k.slice(1);
    grid.append(lab);
    for (const side of ['user', 'sidekick']) {
      const v = Math.max(0, Math.min(10, Number(j?.[side]?.[k]) || 0));
      const wrap = document.createElement('div');
      const bar = document.createElement('div');
      bar.className = `bar ${side === 'user' ? 'me' : 'ai'}`;
      const fill = document.createElement('div');
      bar.append(fill);
      const num = document.createElement('div');
      num.className = 'bar-num';
      num.textContent = `${v}/10`;
      wrap.append(bar, num);
      grid.append(wrap);
      bars.push([fill, v]);
    }
  }
  card.append(grid);
  requestAnimationFrame(() => setTimeout(() => bars.forEach(([f, v]) => (f.style.width = `${v * 10}%`)), 50));

  const win = document.createElement('div');
  win.className = 'winner';
  const w = String(j.winner || '').toLowerCase();
  win.textContent = w === 'user' ? '🏆 You win!' : w === 'tie' ? '🤝 It\u2019s a tie' : '😈 Sidekick wins';
  card.append(win);

  if (j.verdict) {
    const v = document.createElement('p');
    v.className = 'verdict';
    v.textContent = `\u201C${j.verdict}\u201D`;
    card.append(v);
  }

  if (Array.isArray(j.blind_spots) && j.blind_spots.length) {
    const bs = document.createElement('div');
    bs.className = 'blind';
    const h4 = document.createElement('h4');
    h4.textContent = '🔦 Blind spots the article missed';
    const ul = document.createElement('ul');
    j.blind_spots.slice(0, 5).forEach((s) => {
      const li = document.createElement('li');
      li.textContent = s;
      ul.append(li);
    });
    bs.append(h4, ul);
    card.append(bs);
  }

  const actions = document.createElement('div');
  actions.className = 'out-actions';
  const hint = document.createElement('span');
  hint.className = 'muted small';
  hint.textContent = 'Click a Sidekick message to pick the share line';
  const share = document.createElement('button');
  share.className = 'ghost small';
  share.textContent = '🖼 Share card';
  share.addEventListener('click', () => {
    const picked = $('.msg.ai.picked .body');
    downloadShareCard({ quote: picked ? picked.textContent : j.verdict || win.textContent, mode: 'Debate', spice: state.spice });
    toast('Share card downloaded. Go flex. 🖼');
  });
  actions.append(hint, share);
  card.append(actions);

  sfx.gavel();
  if (w === 'user') {
    setTimeout(() => {
      sfx.fanfare();
      confetti();
    }, 700);
    setBubble('Fine. You win. I\u2019ll be thinking about this at 3 a.m.');
  } else if (w === 'tie') {
    setBubble('A tie. We\u2019re both geniuses. Obviously.');
  } else {
    setTimeout(laugh, 600);
    setBubble('Victory. As foretold by literally me.');
  }
  card.scrollIntoView({ behavior: 'smooth', block: 'start' });
  speakAndWait(`${win.textContent}. ${j.verdict || ''}`);
}

function debateTranscript(you = 'YOU') {
  const d = state.debate;
  return d.messages
    .slice(1)
    .map((m) => `${m.role === 'user' ? you : 'SIDEKICK'}: ${turnText(m)}`)
    .join('\n\n');
}

async function runSummary() {
  const d = state.debate;
  if (!d) return;
  const card = $('#summaryCard');
  card.classList.remove('hidden');
  card.textContent = '';
  const body = document.createElement('div');
  body.className = 'lines typing-cursor';
  body.style.whiteSpace = 'pre-wrap';
  card.append(body);
  const LABELS = [
    ['topic', 'Topic'],
    ['sidekick_best_point', "Sidekick's best point"],
    ['user_best_point', 'Your best point'],
    ['where_it_landed', 'Where it landed'],
    ['takeaway', 'Takeaway'],
  ];
  const fmt = (p) => LABELS.filter(([k]) => typeof p[k] === 'string').map(([k, l]) => `${l}: ${p[k]}`).join('\n');
  const data = await ask({
    schema: SCHEMAS.summary,
    system: summarySystem(),
    messages: [{ role: 'user', content: `ARTICLE: ${d.article.title}\n\nDEBATE:\n${debateTranscript()}` }],
    maxTokens: 400,
    onPartial: (p) => (body.textContent = fmt(p)),
  });
  body.classList.remove('typing-cursor');
  body.textContent = fmt(data);
  card.scrollIntoView({ behavior: 'smooth', block: 'start' });
  sfx.ding();
}

function downloadDebate() {
  const d = state.debate;
  if (!d) return;
  let out = `# Debate: ${d.article.title}\n${d.article.url || ''}\n\n${debateTranscript()}\n`;
  if (d.judge) {
    const j = d.judge;
    out += `\n## Verdict\nWinner: ${j.winner}\n${j.verdict || ''}\n`;
    out += `You: logic ${j.user?.logic}, facts ${j.user?.facts}, sass ${j.user?.sass}\n`;
    out += `Sidekick: logic ${j.sidekick?.logic}, facts ${j.sidekick?.facts}, sass ${j.sidekick?.sass}\n`;
    if (j.blind_spots?.length) out += `\nBlind spots:\n${j.blind_spots.map((b) => `- ${b}`).join('\n')}\n`;
  }
  const url = URL.createObjectURL(new Blob([out], { type: 'text/markdown' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = `debate-${Date.now()}.md`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
  toast('Debate downloaded.');
}

function confetti() {
  const box = $('#confetti');
  const colors = ['#3ddc97', '#ff9f43', '#ff4d6d', '#ffd166', '#2bc0e4'];
  for (let i = 0; i < 90; i++) {
    const c = document.createElement('i');
    c.style.left = `${Math.random() * 100}%`;
    c.style.background = colors[i % colors.length];
    c.style.animationDuration = `${1.6 + Math.random() * 1.8}s`;
    c.style.animationDelay = `${Math.random() * 0.4}s`;
    c.style.transform = `rotate(${Math.random() * 360}deg)`;
    box.append(c);
    setTimeout(() => c.remove(), 4200);
  }
}

/* =========================================================
   SHOWTIME
   ========================================================= */
async function actCard(n, title) {
  $('#actNum').textContent = `Act ${n}`;
  $('#actTitle').textContent = title;
  const card = $('#actCard');
  card.classList.remove('hidden');
  const inner = card.querySelector('.act-inner');
  inner.style.animation = 'none';
  void inner.offsetWidth;
  inner.style.animation = '';
  sfx.whoosh();
  await sleep(1300);
  card.classList.add('hidden');
}

async function showtime() {
  setBubble('Ladies, gentlemen, and tab hoarders…');
  await actCard(1, 'The Debate');
  setMode('debate');
  try {
    await startDebate();
  } catch (e) {
    handleError(e);
  }
  await sleep(2500);

  await actCard(2, 'The Remix');
  setMode('remix');
  try {
    await runRemix();
  } catch (e) {
    handleError(e);
  }
  await sleep(1800);

  await actCard(3, 'The Roast');
  setMode('roast');
  await runRoast();
  sfx.fanfare();
}

/* =========================================================
   Context menu hand-off
   ========================================================= */
async function handlePending(p) {
  if (!p || Date.now() - p.ts > 60000) return;
  await chrome.storage.session.remove('pending');
  if (!(await getKey())) return;
  if (p.action === 'remix') {
    setMode('remix');
    guard(runRemix);
  } else {
    setMode('debate');
    guard(() => startDebate({ title: `Your selection from "${p.title}"`, url: p.url, text: p.text }));
  }
}

/* =========================================================
   Onboarding + settings
   ========================================================= */
async function saveKey(inputSel, errSel, btn) {
  const key = $(inputSel).value.trim();
  const err = $(errSel);
  err.classList.add('hidden');
  if (!key) {
    err.textContent = 'Paste a key first. I run on API credits, not vibes.';
    err.classList.remove('hidden');
    return false;
  }
  const label = btn.textContent;
  btn.disabled = true;
  btn.textContent = 'Testing…';
  try {
    await testKey(key);
    await chrome.storage.session.set({ apiKey: key });
    chrome.storage.local.remove('apiKey'); // clean up any key saved by an older version
    return true;
  } catch (e) {
    err.textContent = e.message || String(e);
    err.classList.remove('hidden');
    return false;
  } finally {
    btn.disabled = false;
    btn.textContent = label;
  }
}

/* =========================================================
   Wire up
   ========================================================= */
function renderModel() {
  $$('#modelToggle button').forEach((b) => b.classList.toggle('on', b.dataset.model === getModel()));
  $('#modelName').textContent = getModel();
}

function bind() {
  $$('#modelToggle button').forEach((b) =>
    b.addEventListener('click', async () => {
      await setModel(b.dataset.model);
      renderModel();
      setBubble(b.dataset.model.includes('haiku') ? 'Haiku mode. Fast, cheap, still sassy.' : 'Sonnet mode. Bigger brain, bigger bill.');
      sfx.pop();
    })
  );
  $('#btnDev').addEventListener('click', () => {
    const on = !document.body.classList.contains('dev');
    setDev(on);
    chrome.storage.local.set({ devMode: on });
    toast(on ? 'Developer mode on: live JSON stream, models and stats.' : 'Developer mode off.');
    sfx.pop();
  });
  $('#retryDemo').addEventListener('change', (e) => {
    setRetryDemo(e.target.checked);
    toast(e.target.checked ? 'Retry demo on: my first JSON reply will be broken on purpose.' : 'Retry demo off.');
  });
  $('#btnStatsJson').addEventListener('click', () => $('#statsJson').classList.toggle('hidden'));
  $('#btnLab').addEventListener('click', () => chrome.tabs.create({ url: chrome.runtime.getURL('bench/bench.html') }));
  $$('.mode-btn').forEach((b) =>
    b.addEventListener('click', () => {
      setMode(b.dataset.mode);
      sfx.pop();
    })
  );

  $('#btnRoast').addEventListener('click', () => guard(runRoast));

  $('#btnRemix').addEventListener('click', () => guard(runRemix));
  $$('#remixToggle button').forEach((b) => b.addEventListener('click', () => toggleRemix(b.dataset.show).catch(handleError)));
  $('#btnCopySel').addEventListener('click', async () => {
    await navigator.clipboard.writeText($('#remixSelText').textContent);
    toast('Copied. Use it wisely.');
  });

  $('#btnDebate').addEventListener('click', () => guard(() => startDebate()));
  $('#debateForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const text = $('#debateInput').value.trim();
    if (!text) return;
    $('#debateInput').value = '';
    guard(() => sendRebuttal(text));
  });
  $('#debateInput').addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      $('#debateForm').requestSubmit();
    }
  });
  $('#btnJudge').addEventListener('click', () => guard(runJudge));
  $('#btnSummarize').addEventListener('click', () => guard(runSummary));
  $('#btnDownload').addEventListener('click', downloadDebate);

  $$('.share-btn').forEach((b) =>
    b.addEventListener('click', () => {
      const box = document.getElementById(b.dataset.target);
      const line = box.querySelector('.line.picked') || box.querySelector('.line:last-child');
      if (!line || !line.textContent.trim()) return toast('Nothing to share yet.');
      downloadShareCard({ quote: line.textContent.trim(), mode: b.dataset.mode, spice: state.spice });
      toast('Share card downloaded. Go flex. 🖼');
      sfx.ding();
    })
  );

  $('#btnVoice').addEventListener('click', () => {
    const on = !isVoiceEnabled();
    setVoiceEnabled(on);
    $('#btnVoice').textContent = on ? '🔊' : '🔇';
    $('#btnVoice').setAttribute('aria-pressed', String(on));
    toast(on ? 'Voice on. Prepare for drama.' : 'Voice off. I\u2019ll sulk quietly.');
    savePrefs();
  });
  $('#btnSound').addEventListener('click', () => {
    const on = $('#btnSound').getAttribute('aria-pressed') !== 'true';
    $('#btnSound').setAttribute('aria-pressed', String(on));
    $('#btnSound').textContent = on ? '🔔' : '🔕';
    setMuted(!on);
    if (on) sfx.ding();
    savePrefs();
  });

  $('#btnSettings').addEventListener('click', async () => {
    $('#settings').classList.remove('hidden');
  });
  $('#btnCloseSettings').addEventListener('click', () => $('#settings').classList.add('hidden'));
  $('#btnLogout').addEventListener('click', async () => {
    await chrome.storage.session.remove('apiKey');
    await chrome.storage.local.remove('apiKey');
    $('#keyInput').value = '';
    $('#settings').classList.add('hidden');
    $('#onboarding').classList.remove('hidden');
    setBubble('Key forgotten. I have no memory of this.');
  });

  $('#btnSaveKey').addEventListener('click', async (e) => {
    if (await saveKey('#keyInput', '#keyError', e.currentTarget)) {
      $('#onboarding').classList.add('hidden');
      sfx.fanfare();
      laugh();
      setBubble("I'm awake. And I already judged your tabs. Pick a mode.");
      const { pending } = await chrome.storage.session.get('pending');
      handlePending(pending);
    }
  });
  $('#keyInput').addEventListener('keydown', (e) => e.key === 'Enter' && $('#btnSaveKey').click());

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'session' && changes.pending?.newValue) handlePending(changes.pending.newValue);
  });
  chrome.runtime.onMessage.addListener((msg) => {
    if (msg?.type === 'ss-toggled') $$('#remixToggle button').forEach((b) => b.classList.toggle('on', b.dataset.show === msg.mode));
  });
  window.addEventListener('beforeunload', stopSpeaking);
}

async function init() {
  await loadSettings();
  renderModel();
  $('#retryDemo').checked = getRetryDemo();
  const { prefs = {}, devMode = false } = await chrome.storage.local.get(['prefs', 'devMode']);
  setDev(devMode);
  const apiKey = await getKey();
  chrome.storage.local.remove('apiKey'); // clean up any key saved by an older version
  state.persona = prefs.persona || null;
  setSpice(1, false);
  if (prefs.voice) {
    setVoiceEnabled(true);
    $('#btnVoice').textContent = '🔊';
    $('#btnVoice').setAttribute('aria-pressed', 'true');
  }
  if (prefs.sound === false) {
    setMuted(true);
    $('#btnSound').textContent = '🔕';
    $('#btnSound').setAttribute('aria-pressed', 'false');
  }
  renderPersonas();
  bind();
  $('#customTheme').addEventListener('input', () => {
    const typed = $('#customTheme').value.trim();
    $$('.persona').forEach((x) => x.classList.toggle('on', !typed && x.dataset.id === state.persona));
  });
  setBubble(IDLE_LINES[Math.floor(Math.random() * IDLE_LINES.length)]);

  if (!apiKey) {
    $('#onboarding').classList.remove('hidden');
    $('#keyInput').focus();
  } else {
    const { pending } = await chrome.storage.session.get('pending');
    handlePending(pending);
  }
}

init();
