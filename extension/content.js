// Sassy Sidekick content script. Injected on demand by the side panel.
(() => {
  if (window.__sassySidekick) return;
  window.__sassySidekick = true;

  const MIN_LEN = 60;
  const MAX_PARAS = 20;
  let paras = []; // { el, original, remixed }
  let showing = 'original';
  let pill = null;

  function findRoot() {
    const candidates = [
      ...document.querySelectorAll('article, main, [role="main"], .post-content, .entry-content, #content, .content'),
    ];
    let best = null;
    let bestScore = 0;
    for (const c of candidates) {
      const score = [...c.querySelectorAll('p')].reduce((n, p) => n + p.innerText.trim().length, 0);
      if (score > bestScore) {
        best = c;
        bestScore = score;
      }
    }
    return best && bestScore > 400 ? best : document.body;
  }

  function isVisible(el) {
    const r = el.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) return false;
    const s = getComputedStyle(el);
    return s.visibility !== 'hidden' && s.display !== 'none';
  }

  function readableParagraphs() {
    const root = findRoot();
    const nodes = [...root.querySelectorAll('p, blockquote, li')].filter((el) => {
      if (el.closest('nav, footer, header, aside, form, [aria-hidden="true"], .ss-pill')) return false;
      if (el.tagName === 'LI' && el.querySelector('p')) return false;
      if (el.tagName !== 'P' && el.closest('p')) return false;
      if (paras.some((p) => p.el === el)) return true;
      const t = el.innerText.trim();
      return t.length >= MIN_LEN && isVisible(el);
    });
    return nodes;
  }

  function extract() {
    const nodes = readableParagraphs();
    // If the page is currently remixed, read the ORIGINAL text so debates and roasts stay on topic.
    const origText = (n) => {
      const hit = paras.find((p) => p.el === n);
      if (!hit) return n.innerText.trim();
      const d = document.createElement('div');
      d.innerHTML = hit.original;
      return d.textContent.trim();
    };
    let text = nodes.map(origText).join('\n\n');
    if (text.length < 300) text = (findRoot().innerText || '').trim();
    return {
      title: document.title,
      url: location.href,
      text: text.replace(/\n{3,}/g, '\n\n').slice(0, 12000),
    };
  }

  function selectedBlocks() {
    const sel = getSelection();
    if (!sel || sel.rangeCount === 0 || sel.isCollapsed) return [];
    const blocks = [...document.querySelectorAll('p, li, blockquote, h1, h2, h3, h4')].filter(
      (el) => !el.closest('.ss-pill, nav, header, footer') && sel.containsNode(el, true) && el.innerText.trim().length >= 15
    );
    // Drop wrappers that contain other chosen blocks (e.g. li > p) so we never overwrite twice.
    const leaf = blocks.filter((el) => !blocks.some((o) => o !== el && el.contains(o)));
    if (leaf.length) return leaf.slice(0, 12);
    // Selection sits inside some other element: use its closest block.
    let n = sel.anchorNode;
    n = n && n.nodeType === 3 ? n.parentElement : n;
    const blk = n && n.closest ? n.closest('p, li, blockquote, h1, h2, h3, h4, div') : null;
    return blk ? [blk] : [];
  }

  function prepareRemix(selectionOnly) {
    const nodes = selectionOnly ? selectedBlocks() : readableParagraphs().slice(0, MAX_PARAS);
    restore();
    paras = nodes.map((el) => ({ el, original: el.innerHTML, remixed: null }));
    paras.forEach((p) => p.el.classList.add('ss-pending'));
    injectStyles();
    return paras.map((p) => p.el.innerText.trim().slice(0, 1200));
  }

  function setPara(idx, text, done) {
    const p = paras[idx];
    if (!p) return;
    p.remixed = text;
    p.el.textContent = text;
    p.el.classList.remove('ss-pending');
    p.el.classList.add('ss-remixed');
    if (done) p.el.classList.add('ss-done');
    if (idx === 0 || !p.scrolled) {
      p.scrolled = true;
      const r = p.el.getBoundingClientRect();
      if (r.top < 0 || r.bottom > innerHeight) p.el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
    showing = 'remixed';
  }

  function finish(personaLabel) {
    paras.forEach((p) => p.el.classList.remove('ss-pending'));
    showPill(personaLabel);
  }

  function toggle(mode) {
    showing = mode;
    for (const p of paras) {
      if (!p.remixed) continue;
      if (mode === 'original') {
        p.el.innerHTML = p.original;
        p.el.classList.remove('ss-remixed');
      } else {
        p.el.textContent = p.remixed;
        p.el.classList.add('ss-remixed');
      }
    }
    if (pill) pill.querySelector('button').textContent = mode === 'original' ? 'Show remix' : 'Show original';
    return showing;
  }

  function restore() {
    for (const p of paras) {
      p.el.innerHTML = p.original;
      p.el.classList.remove('ss-remixed', 'ss-pending', 'ss-done');
    }
    paras = [];
    if (pill) pill.remove();
    pill = null;
  }

  function showPill(label) {
    if (pill) pill.remove();
    pill = document.createElement('div');
    pill.className = 'ss-pill';
    const span = document.createElement('span');
    span.textContent = `🔮 Decoded: ${label}`;
    const btn = document.createElement('button');
    btn.textContent = 'Show original';
    btn.addEventListener('click', () => {
      const next = showing === 'original' ? 'remixed' : 'original';
      toggle(next);
      chrome.runtime.sendMessage({ type: 'ss-toggled', mode: next }).catch(() => {});
    });
    pill.append(span, btn);
    document.documentElement.appendChild(pill);
  }

  function injectStyles() {
    if (document.getElementById('ss-styles')) return;
    const s = document.createElement('style');
    s.id = 'ss-styles';
    s.textContent = `
      .ss-pending { opacity: .45; transition: opacity .4s; filter: blur(.4px); }
      .ss-remixed { background: linear-gradient(90deg, rgba(255,159,67,.14), rgba(255,77,109,.08)); border-left: 3px solid #ff9f43; padding-left: 10px !important; border-radius: 4px; transition: background .6s; animation: ss-pop .5s ease; }
      @keyframes ss-pop { from { background: rgba(255,159,67,.45); } }
      .ss-pill { position: fixed; z-index: 2147483647; right: 18px; bottom: 18px; display: flex; gap: 10px; align-items: center;
        background: #17171f; color: #fff; font: 600 14px/1.2 system-ui, sans-serif; padding: 10px 12px 10px 16px; border-radius: 999px;
        box-shadow: 0 10px 30px rgba(0,0,0,.35); border: 1px solid #ff9f43; animation: ss-in .4s ease; }
      .ss-pill button { all: unset; cursor: pointer; background: #ff9f43; color: #17171f; padding: 6px 12px; border-radius: 999px; font-weight: 700; }
      @keyframes ss-in { from { transform: translateY(20px); opacity: 0; } }
    `;
    document.documentElement.appendChild(s);
  }

  chrome.runtime.onMessage.addListener((msg, _sender, reply) => {
    try {
      switch (msg.type) {
        case 'ss-extract':
          reply({ ok: true, data: extract() });
          break;
        case 'ss-prepare-remix':
          reply({ ok: true, data: prepareRemix(!!msg.selectionOnly) });
          break;
        case 'ss-set-para':
          setPara(msg.idx, msg.text, msg.done);
          reply({ ok: true });
          break;
        case 'ss-finish-remix':
          finish(msg.label);
          reply({ ok: true });
          break;
        case 'ss-toggle':
          reply({ ok: true, data: toggle(msg.mode) });
          break;
        case 'ss-restore':
          restore();
          reply({ ok: true });
          break;
        case 'ss-ping':
          reply({ ok: true });
          break;
        default:
          return false;
      }
    } catch (e) {
      reply({ ok: false, error: String(e && e.message ? e.message : e) });
    }
    return false;
  });
})();
