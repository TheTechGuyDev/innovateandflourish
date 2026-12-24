import { createSite, slugOk } from './render.mjs';

// ---- Small helpers -------------------------------------------------------------
const $ = (s, r = document) => r.querySelector(s);
function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class' || k.includes('-') || k === 'for' || k === 'role' || k === 'list') el.setAttribute(k, v === true ? '' : v);
    else el[k] = v;
  }
  el.append(...kids.flat(9).filter(x => x !== null && x !== undefined && x !== false));
  return el;
}
const clone = o => JSON.parse(JSON.stringify(o));
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const slugify = s => s.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 70).replace(/-+$/, '');
let uid = 0;
const id = () => `f${++uid}`;

function toast(text, kind = '', action) {
  const t = h('div', { class: `toast ${kind}` }, h('span', {}, text), action && h('button', { type: 'button', onclick: () => { action.run(); t.remove(); } }, action.label));
  $('#toasts').append(t);
  if (kind !== 'wait') setTimeout(() => t.remove(), action ? 9000 : kind === 'bad' ? 9000 : 4500);
  return t;
}

let csrf = '';
async function api(action, body, query = '') {
  const opt = { headers: { 'X-CSRF': csrf }, credentials: 'same-origin' };
  if (body instanceof FormData) Object.assign(opt, { method: 'POST', body });
  else if (body) { opt.method = 'POST'; opt.headers['Content-Type'] = 'application/json'; opt.body = JSON.stringify(body); }
  let res, data;
  try { res = await fetch(`api.php?a=${action}${query}`, opt); } catch { throw new Error('The server did not answer. Check your connection and try again.'); }
  try { data = await res.json(); } catch { throw new Error('The server sent an answer the admin could not read. Try again.'); }
  if (res.status === 401 && action !== 'login' && S.draft) { signInAgain(); }
  if (!res.ok) throw new Error(data.error || 'That did not work. Try again.');
  return data;
}

// ---- State ---------------------------------------------------------------------
const S = { draft: null, live: null, base: '', images: {}, added: {}, removed: [], icons: {}, me: null, at: { kind: 'page', slug: '' }, width: 'desktop' };
const KEY = 'iaf-admin-draft';
const dirty = () => S.live !== null && (!same(S.draft, S.live) || Object.keys(S.added).length > 0 || S.removed.length > 0);
let saveTimer, viewTimer;
function changed() {
  clearTimeout(saveTimer); clearTimeout(viewTimer);
  saveTimer = setTimeout(keep, 400); viewTimer = setTimeout(drawView, 150);
  drawState();
}
function keep() {
  try {
    if (dirty()) localStorage.setItem(KEY, JSON.stringify({ base: S.base, draft: S.draft, added: S.added, removed: S.removed, sizes: Object.fromEntries(Object.keys(S.added).map(n => [n, S.images[n]?.size])) }));
    else localStorage.removeItem(KEY);
  } catch { /* private window: the draft just isn't remembered */ }
}
addEventListener('beforeunload', e => { if (dirty()) { keep(); e.preventDefault(); } });

/** Does something that can be taken back from the message at the bottom. */
function undoable(text, act) {
  const before = clone(S.draft), extra = [{ ...S.added }, [...S.removed]];
  act(); changed(); drawForm(); drawNav();
  toast(text, '', { label: 'Undo', run: () => { S.draft = before; [S.added, S.removed] = extra; changed(); drawForm(); drawNav(); } });
}

const imageUrl = n => S.images[n] ? (S.images[n].live ? `/images/${n.includes('.') ? n : n + '.webp'}` : `api.php?a=image&sha=${S.images[n].sha}`) : '';
const absolute = n => new URL(imageUrl(n), location.href).href;
const IMAGE_KEYS = ['image', 'logoLight', 'logoDark', 'icon', 'share'];
function eachImage(node, fn, where = '') {
  if (Array.isArray(node)) node.forEach((x, i) => typeof x === 'object' && x && eachImage(x, fn, where));
  else for (const [k, v] of Object.entries(node)) {
    if (typeof v === 'string' && IMAGE_KEYS.includes(k) && v && !(k === 'icon' && S.icons[v])) fn(v, x => { node[k] = x; });
    else if (v && typeof v === 'object') eachImage(v, fn, where);
  }
}
const uses = name => { let n = 0; eachImage(S.draft, x => { if (x === name) n++; }); return n; };

// ---- What can be edited --------------------------------------------------------
const T = (key, label, hint) => ({ key, label, hint, type: 'text' });
const A = (key, label, hint) => ({ key, label, hint, type: 'area' });
const IMG = (key = 'image', label = 'Picture') => ({ key, label, type: 'image' });
const ALT = T('alt', 'Picture description', 'Read out to people who cannot see it, and used by Google.');
const ICON = { key: 'icon', label: 'Icon', type: 'icon' };
const LIST = (label, one, fields, fresh, name = x => x.title || x.name || x.alt || '') => ({ key: 'items', label, one, type: 'list', fields, fresh, name });
const HEAD = [T('title', 'Heading'), A('text', 'Text under the heading')];
const PARAS = { key: 'text', label: 'Text', hint: 'Leave an empty line to start a new paragraph.', type: 'paras' };
const BTN = (a = 'button', b = 'link', n = 'Button') => [T(a, n, 'Leave empty for no button.'), { key: b, label: `${n} goes to`, type: 'page' }];

const BLOCKS = {
  hero: { name: 'Main header', fields: [T('title', 'Headline'), { ...PARAS }, ...BTN(), ...BTN('button2', 'link2', 'Second button'), IMG(), ALT], fresh: () => ({ title: 'New headline', text: '', button: '', link: 'booking', button2: '', link2: 'about', image: '', alt: '' }) },
  banner: { name: 'Page header', fields: [T('title', 'Page title'), A('text', 'Text')], fresh: () => ({ title: 'New page', text: '' }) },
  services: { name: 'Services', fields: [...HEAD, { key: 'style', label: 'Layout', type: 'select', options: [['list', 'Names with one picture beside them'], ['cards', 'A picture for each service']] }], fresh: () => ({ style: 'cards', title: 'Our Services', text: '' }), note: 'The words and pictures come from each service page. Edit them there, under Service card.' },
  points: { name: 'Points with icons', fields: [...HEAD, LIST('Points', 'point', [T('title', 'Heading'), A('text', 'Text'), ICON], () => ({ icon: 'star', title: 'New point', text: '' }))], fresh: () => ({ title: 'New heading', text: '', items: [] }) },
  intro: { name: 'Picture beside text, with numbers', fields: [T('title', 'Heading'), PARAS, IMG(), ALT, { key: 'stats', label: 'Numbers', one: 'number', type: 'list', fields: [T('number', 'Number', 'For example 15+'), T('label', 'What it counts')], fresh: () => ({ number: '1', label: 'New number' }), name: x => `${x.number} ${x.label}` }], fresh: () => ({ title: 'New heading', text: [''], image: '', alt: '', stats: [] }) },
  values: { name: 'Values', fields: [...HEAD, LIST('Values', 'value', [T('title', 'Heading'), A('text', 'Text')], () => ({ title: 'New value', text: '' }))], fresh: () => ({ title: 'Our Values', text: '', items: [] }) },
  text: { name: 'Text', fields: [T('title', 'Heading'), PARAS], fresh: () => ({ title: 'New heading', text: [''] }) },
  detail: { name: 'Service text and side menu', fields: [IMG(), ALT, PARAS, T('listTitle', 'Heading above the other services'), T('helpTitle', 'Help box: heading', 'Leave empty to remove the box.'), A('helpText', 'Help box: text'), ...BTN('button', 'link', 'Help box: button')], fresh: () => ({ image: '', alt: '', text: [''], listTitle: 'Other Services', helpTitle: 'How can we help you?', helpText: '', button: 'Contact Us', link: 'contact' }), note: 'The other services are listed beside the text by themselves.' },
  related: { name: 'Featured services', fields: [...HEAD, { key: 'pages', label: 'Services to show', type: 'pages' }], fresh: () => ({ title: 'Featured Thinking', pages: [] }) },
  contact: { name: 'Contact form and details', fields: [T('title', 'Heading above the form'), { key: 'form', label: 'Form labels', type: 'part', fields: [T('name', 'Name'), T('email', 'Email'), T('message', 'Message'), T('button', 'Button')] }, T('hoursTitle', 'Hours: heading'), T('hours', 'Hours', 'Leave empty to hide them.'), T('hoursText', 'Hours: small text'), T('emailTitle', 'Email: heading'), T('emailText', 'Email: small text'), T('phoneTitle', 'Phone: heading'), T('phoneText', 'Phone: small text')], fresh: () => ({ title: 'Get in touch', form: {}, hoursTitle: 'Business Hours', hours: '', hoursText: '', emailTitle: 'Mail Us', emailText: '', phoneTitle: 'Call Us', phoneText: '' }), note: 'The phone number and email are set under Contact details in the menu.' },
  booking: { name: 'Booking calendar', fields: [T('url', 'Calendly link', 'Starts with https://calendly.com/'), T('button', 'Link under the calendar')], fresh: () => ({ url: 'https://calendly.com/innovateandflourish', button: 'Open the calendar in a new tab' }) },
  cta: { name: 'Blue box with a button', fields: [T('title', 'Heading'), A('text', 'Text'), ...BTN()], fresh: () => ({ title: 'New heading', text: '', button: 'Book a Session', link: 'booking' }) },
};
const CORE = ['', 'services', 'contact', 'booking'];
const isService = p => p.parent === 'services';
const page = slug => S.draft.pages.find(p => p.slug === slug);

// ---- Form fields ---------------------------------------------------------------
function fields(list, obj) { return list.map(f => field(f, obj)); }
function field(f, obj) {
  const fid = id(), set = v => { if (v === undefined) delete obj[f.key]; else obj[f.key] = v; changed(); };
  const lab = (...x) => h('label', { for: fid }, f.label, f.hint && h('span', { class: 'hint' }, f.hint), ...x);
  const v = obj[f.key];
  switch (f.type) {
    case 'text': return lab(h('input', { id: fid, value: v ?? '', type: f.input || 'text', maxLength: 400, oninput: e => set(e.target.value) }));
    case 'area': return lab(h('textarea', { id: fid, value: v ?? '', rows: 3, oninput: e => set(e.target.value) }));
    case 'lines': return lab(h('textarea', { id: fid, value: [].concat(v ?? []).join('\n'), rows: 3, oninput: e => set(e.target.value.split('\n').filter(x => x.trim())) }));
    case 'paras': return lab(h('textarea', { id: fid, value: [].concat(v ?? []).join('\n\n'), rows: 6, oninput: e => set(e.target.value.split(/\n\s*\n/).map(x => x.trim()).filter(Boolean)) }));
    case 'date': return lab(h('input', { id: fid, type: 'date', value: v ?? '', oninput: e => e.target.value && set(e.target.value) }));
    case 'color': return lab(h('input', { id: fid, type: 'color', value: v ?? '#000000', oninput: e => set(e.target.value) }));
    case 'check': return h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: f.invert ? !v : !!v, onchange: e => { const on = f.invert ? !e.target.checked : e.target.checked; set(on || (f.keep ? false : undefined)); f.after?.(); } }), h('span', {}, f.label, f.hint && h('span', { class: 'hint' }, f.hint)));
    case 'select': return lab(h('select', { id: fid, onchange: e => { set(e.target.value || (f.keepEmpty ? '' : undefined)); f.after?.(); } }, f.options.map(([val, name]) => h('option', { value: val, selected: val === (v ?? '') }, name))));
    case 'page': return field({ ...f, type: 'select', options: S.draft.pages.map(p => [p.slug, p.nav]), keepEmpty: true }, obj);
    case 'icon': {
      const box = h('div', { class: 'icons' });
      const usable = Object.keys(S.icons).filter(n => !/^(menu|x|pause|play|chevron|arrow)/.test(n));
      const draw = () => box.replaceChildren(...usable.map(n => { const b = h('button', { type: 'button', title: n.replace(/-/g, ' '), 'aria-label': n.replace(/-/g, ' '), 'aria-pressed': String(obj[f.key] === n), onclick: () => { set(n); draw(); } }); b.innerHTML = S.icons[n]; return b; }));
      draw();
      return h('details', { class: 'item' }, h('summary', {}, h('span', { class: 'name' }, `${f.label}: ${(v || 'none').replace(/-/g, ' ')}`)), h('div', { class: 'body' }, box));
    }
    case 'image': {
      const box = h('div', { class: 'pick' });
      const draw = () => { const n = obj[f.key]; box.replaceChildren(n && S.images[n] ? h('img', { src: imageUrl(n), alt: '', class: f.dark ? 'dark' : undefined }) : h('span', { class: 'none' }, n ? 'Missing' : 'No picture'), h('div', { class: 'acts' }, h('button', { type: 'button', class: 'btn', onclick: () => pickImage(x => { set(x); draw(); f.after?.(); }) }, n ? 'Change picture' : 'Choose picture'))); };
      draw();
      return h('div', {}, h('span', { class: 'label' }, f.label, f.hint && h('span', { class: 'hint' }, f.hint)), box);
    }
    case 'list': return listField(f, obj);
    case 'part': { obj[f.key] ??= {}; return h('div', { class: 'group' }, h('h3', {}, f.label), fields(f.fields, obj[f.key])); }
    case 'pages': {
      const box = h('div', { class: 'stack' });
      const draw = () => {
        const cur = [].concat(obj[f.key] ?? []).filter(k => page(k)), rest = S.draft.pages.filter(p => isService(p) && !cur.includes(p.slug));
        box.replaceChildren(...cur.map((k, i) => h('div', { class: 'item' }, h('div', { style: 'display:flex;align-items:center;gap:8px;padding:8px 12px' }, h('span', { class: 'name', style: 'white-space:normal' }, page(k).nav), mini(i, cur.length, (a, b) => { cur.splice(b, 0, cur.splice(a, 1)[0]); set(cur); draw(); }, h('button', { type: 'button', 'aria-label': `Take out: ${page(k).nav}`, onclick: () => { cur.splice(i, 1); set(cur); draw(); } }, 'Take out'))))),
          ...(rest.length ? [h('select', { 'aria-label': 'Add a service', onchange: e => { set([...cur, e.target.value]); draw(); } }, h('option', { value: '' }, 'Add a service…'), rest.map(p => h('option', { value: p.slug }, p.nav)))] : []));
      };
      draw();
      return h('div', {}, h('span', { class: 'label' }, f.label), box);
    }
  }
}
const mini = (i, n, move, ...more) => h('span', { class: 'mini' },
  h('button', { type: 'button', disabled: i === 0, 'aria-label': 'Move up', title: 'Move up', onclick: e => { e.preventDefault(); move(i, i - 1); } }, '↑'),
  h('button', { type: 'button', disabled: i === n - 1, 'aria-label': 'Move down', title: 'Move down', onclick: e => { e.preventDefault(); move(i, i + 1); } }, '↓'), ...more);

/** A list the person can add to, reorder, hide and remove from. */
function listField(f, obj) {
  const box = h('div', { class: 'stack' }), open = new Set();
  const get = () => obj[f.key] ??= [];
  const draw = () => {
    const arr = get();
    box.replaceChildren(...arr.map((x, i) => {
      const pic = f.scalar ? x : x.image || x.images?.[0]?.image;
      const body = h('div', { class: 'body' }), key = f.scalar ? i : x;
      const fill = () => { if (!body.childElementCount) body.append(...(f.scalar ? [field({ ...IMG(i, 'Picture'), after: draw }, arr)] : [...fields(f.fields.map(q => q.type === 'image' ? { ...q, after: draw } : q), x), h('div', { class: 'acts' }, h('button', { type: 'button', class: 'btn', onclick: () => { arr.splice(i + 1, 0, clone(x)); changed(); draw(); } }, 'Duplicate'))])); };
      const d = h('details', { class: `item${x.hidden ? ' off' : ''}`, open: open.has(key), ontoggle: () => { if (d.open) { open.add(key); fill(); } else open.delete(key); } },
        h('summary', {}, pic !== undefined ? (S.images[pic] ? h('img', { class: 'tiny', src: imageUrl(pic), alt: '', loading: 'lazy' }) : null) : null,
          h('span', { class: 'name' }, (f.scalar ? `Picture ${i + 1}` : f.name(x)) || `Untitled ${f.one}`, x.hidden ? h('small', {}, 'Hidden') : null),
          mini(i, arr.length, (a, b) => { arr.splice(b, 0, arr.splice(a, 1)[0]); changed(); draw(); },
            !f.scalar && h('button', { type: 'button', onclick: e => { e.preventDefault(); if (x.hidden) delete x.hidden; else x.hidden = true; changed(); draw(); } }, x.hidden ? 'Show' : 'Hide'),
            h('button', { type: 'button', 'aria-label': `Remove this ${f.one}`, onclick: e => { e.preventDefault(); undoable(`Removed the ${f.one}.`, () => arr.splice(i, 1)); } }, 'Remove'))), body);
      if (!f.scalar) body.addEventListener('input', () => { d.querySelector('summary .name').firstChild.textContent = f.name(x) || `Untitled ${f.one}`; });
      if (d.open) fill();
      return d;
    }), h('div', {}, h('button', { type: 'button', class: 'btn', onclick: () => {
      if (f.scalar) return pickImage(n => { arr.push(n); changed(); draw(); });
      const fresh = f.fresh(); arr.push(fresh); open.add(fresh); changed(); draw(); box.lastElementChild.previousElementSibling?.scrollIntoView({ block: 'nearest' });
    } }, `Add ${/^[aeiou]/.test(f.one) ? 'an' : 'a'} ${f.one}`)));
  };
  draw();
  return h('div', {}, f.label && h('span', { class: 'label', style: 'margin-bottom:8px' }, f.label, f.hint && h('span', { class: 'hint' }, f.hint)), box);
}

// ---- Pictures ------------------------------------------------------------------
async function upload(file) {
  let bmp;
  try { bmp = await createImageBitmap(file, { imageOrientation: 'from-image' }); } catch { throw new Error(`"${file.name}" could not be opened. Use a JPG, PNG or WebP picture.`); }
  const k = Math.min(1, 1920 / bmp.width, 2400 / bmp.height), c = h('canvas', { width: Math.max(1, Math.round(bmp.width * k)), height: Math.max(1, Math.round(bmp.height * k)) });
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  const to = (type, q) => new Promise(r => c.toBlob(r, type, q));
  let blob = await to('image/webp', .9);
  if (blob?.type !== 'image/webp') blob = file.type === 'image/png' ? await to('image/png') : await to('image/jpeg', .9); // Safari cannot make WebP; the server will
  const form = new FormData(); form.append('file', blob, 'picture');
  const r = await api('upload', form);
  const stem = slugify(file.name.replace(/\.[^.]+$/, '')) || 'picture';
  let name = stem, n = 2;
  while (S.images[name] || S.removed.includes(name)) name = `${stem}-${n++}`;
  S.images[name] = { sha: r.sha, size: [r.width, r.height], live: false };
  S.added[name] = r.sha;
  changed();
  return name;
}
function uploadButton(label, done, multiple) {
  const input = h('input', { type: 'file', accept: 'image/jpeg,image/png,image/webp', multiple, hidden: true, onchange: async () => {
    const files = [...input.files]; input.value = ''; btn.disabled = true;
    for (const [i, f] of files.entries()) {
      const t = toast(files.length > 1 ? `Uploading ${i + 1} of ${files.length}…` : 'Uploading the picture…', 'wait');
      try { const n = await upload(f); t.remove(); done(n); } catch (e) { t.remove(); toast(e.message, 'bad'); }
    }
    btn.disabled = false;
  } });
  const btn = h('button', { type: 'button', class: 'btn main', onclick: () => input.click() }, label);
  return [btn, input];
}
function pickImage(done) {
  const d = dialog('wide', close => [h('div', { class: 'title' }, h('h2', {}, 'Choose a picture'), h('div', { class: 'acts' }, uploadButton('Upload a new one', n => { close(); done(n); }), h('button', { type: 'button', class: 'btn', onclick: close }, 'Cancel'))),
    h('div', { class: 'grid' }, Object.keys(S.images).filter(n => !S.removed.includes(n) && !/^(logo|icon)[.-]/.test(n)).map(n => h('button', { type: 'button', class: 'photo', onclick: () => { close(); done(n); } }, h('img', { src: imageUrl(n), alt: '', loading: 'lazy' }), h('span', {}, n.replace(/-/g, ' ')))))]);
  return d;
}
function dialog(cls, make, onsubmit) {
  const d = h('dialog', { class: cls }), close = () => { d.close(); d.remove(); };
  d.append(onsubmit ? h('form', { onsubmit: async e => { e.preventDefault(); const b = $('[type=submit]', d), err = $('.error', d); b.disabled = true; if (err) err.textContent = ''; try { if (await onsubmit(new FormData(e.target)) !== false) close(); } catch (x) { if (err) err.textContent = x.message; } b.disabled = false; } }, make(close)) : h('div', { class: 'in' }, make(close)));
  d.addEventListener('close', () => d.remove());
  document.body.append(d); d.showModal();
  return d;
}
const ask = (title, text, label, run, danger = true) => dialog('', close => [h('h2', {}, title), h('p', {}, text), h('div', { class: 'acts' }, h('button', { type: 'submit', class: `btn ${danger ? 'danger' : 'main'}` }, label), h('button', { type: 'button', class: 'btn', onclick: close }, 'Cancel'))], run);

// ---- Screens -------------------------------------------------------------------
const go = at => { S.at = at; $('.nav>div')?.classList.remove('open'); drawNav(); drawForm(true); drawView(true); };

const SCREENS = {
  page() {
    const p = page(S.at.slug);
    if (!p) { S.at = { kind: 'page', slug: '' }; return SCREENS.page(); }
    const box = h('div', { class: 'stack' }), open = S.open ??= new Set();
    const draw = () => box.replaceChildren(...p.sections.map((s, i) => {
      const b = BLOCKS[s.type], body = h('div', { class: 'body' });
      const fill = () => { if (!body.childElementCount && b) body.append(...[b.note && h('p', { class: 'soft' }, b.note), ...fields(b.fields, s), h('div', { class: 'acts' }, h('button', { type: 'button', class: 'btn', onclick: () => { p.sections.splice(i + 1, 0, clone(s)); changed(); draw(); } }, 'Duplicate'), h('button', { type: 'button', class: 'btn danger', onclick: () => undoable(`Removed "${b.name}".`, () => p.sections.splice(i, 1)) }, 'Remove section'))].filter(Boolean)); };
      const d = h('details', { class: `item${s.hidden ? ' off' : ''}`, open: open.has(s), 'data-i': i, ontoggle: () => { if (d.open) { open.add(s); fill(); showSection(i); } else open.delete(s); } },
        h('summary', {}, h('span', { class: 'name' }, b?.name || s.type, h('small', {}, s.hidden ? 'Hidden. ' : '', s.title ?? s.listTitle ?? '')),
          mini(i, p.sections.length, (a, c) => { p.sections.splice(c, 0, p.sections.splice(a, 1)[0]); changed(); draw(); }, h('button', { type: 'button', onclick: e => { e.preventDefault(); if (s.hidden) delete s.hidden; else s.hidden = true; changed(); draw(); } }, s.hidden ? 'Show' : 'Hide'))), body);
      if (d.open) fill();
      return d;
    }), h('div', {}, h('button', { type: 'button', class: 'btn', onclick: () => addSection(p, s => { open.add(s); draw(); drawView(); }) }, 'Add a section')));
    draw();
    const home = p.slug === '', core = CORE.includes(p.slug);
    return [h('div', { class: 'title' }, h('h1', {}, p.nav), h('a', { href: `/${p.slug ? p.slug + '/' : ''}`, target: '_blank', rel: 'noopener' }, 'Open live page')),
      box,
      isService(p) && h('div', { class: 'group' }, h('h2', {}, 'Service card'), h('p', { class: 'soft' }, 'How this service looks on Home and on the Services page.'), fields([A('text', 'Text'), IMG(), ALT], p.card ??= { text: '', image: '', alt: '' })),
      h('div', { class: 'group' }, h('h2', {}, 'Page settings'),
        fields([T('nav', 'Name in the menu'), T('title', 'Title in Google and on the browser tab'), A('description', 'Description in Google', 'About 150 letters works best.')], p),
        !core && h('label', { for: 'slug' }, 'Page address', h('span', { class: 'hint' }, 'Old links to this page stop working if you change it.'), h('input', { id: 'slug', value: p.slug, onchange: e => { const to = slugify(e.target.value); if (to === p.slug) { e.target.value = p.slug; return; } if (!slugOk(to) || page(to)) { toast('That address is taken or not allowed.', 'bad'); e.target.value = p.slug; return; } renameSlug(p.slug, to); S.at = { kind: 'page', slug: to }; changed(); drawNav(); drawForm(); } })),
        !core && field({ key: 'parent', label: 'Place in the menu', type: 'select', options: [['', 'Main menu'], ['services', 'Under Services']], after: () => { drawNav(); drawForm(); } }, p),
        !home && p.slug !== S.draft.site.bookButton.page && field({ key: 'noMenu', label: 'Show in the menu', type: 'check', invert: true, after: drawNav }, p),
        !home && field({ key: 'hidden', label: 'Page is on the website', hint: 'Turn off to take the page down without losing it.', type: 'check', invert: true, after: drawNav }, p),
        !core && h('div', { class: 'acts' }, h('button', { type: 'button', class: 'btn danger', onclick: () => ask(`Delete "${p.nav}"?`, 'The page and its text are removed when you publish. You can still get it back from History.', 'Delete page', () => { S.draft.pages.splice(S.draft.pages.indexOf(p), 1); S.at = { kind: 'page', slug: '' }; changed(); drawNav(); drawForm(true); drawView(true); }) }, 'Delete this page')))];
  },
  images() {
    const names = Object.keys(S.images).filter(n => !S.removed.includes(n));
    return [h('div', { class: 'title' }, h('h1', {}, 'Pictures'), h('div', { class: 'acts' }, uploadButton('Upload pictures', () => drawForm(), true))),
      h('p', { class: 'soft' }, 'Replacing a picture changes it everywhere it is used.'),
      h('div', { class: 'grid' }, names.map(n => { const u = uses(n); return h('div', { class: 'photo' }, h('img', { src: imageUrl(n), alt: '', loading: 'lazy', class: /white/.test(n) ? 'dark' : undefined }), h('span', {}, n.replace(/-/g, ' '), h('span', { class: 'hint' }, u ? `Used ${u} time${u > 1 ? 's' : ''}` : 'Not used', S.added[n] ? ', new' : '')),
        h('div', { class: 'acts' }, (() => { const [b, i] = uploadButton('Replace', to => { undoable('Picture replaced.', () => eachImage(S.draft, (x, set) => { if (x === n) set(to); })); }); b.className = 'btn'; return [b, i]; })(), !u && h('button', { type: 'button', class: 'btn danger', onclick: () => undoable('Picture removed.', () => { if (S.added[n]) delete S.added[n]; else S.removed.push(n); }) }, 'Remove'))); }))];
  },
  contact() {
    const s = S.draft.site, to = h('input', { id: 'to', type: 'email', placeholder: 'Loading…' });
    api('settings').then(r => { to.value = r.contact_to; to.placeholder = ''; }).catch(e => toast(e.message, 'bad'));
    const on = (k, label) => field({ key: k, label, type: 'check', keep: true }, s.show);
    return [h('h1', {}, 'Contact details'),
      h('div', { class: 'group' }, h('h2', {}, 'Phone, email and address'), h('p', { class: 'soft' }, 'Fill these in any time. They appear only when switched on.'),
        fields([{ ...T('phone', 'Phone'), input: 'tel' }], s), on('phone', 'Show the phone number'), fields([{ ...T('email', 'Email'), input: 'email' }], s), on('email', 'Show the email'), fields([T('address', 'Address')], s), on('address', 'Show the address'),
        field({ key: 'contact', label: 'Also show them at the bottom of every page', type: 'check', keep: true }, s.footer)),
      h('div', { class: 'group' }, h('h2', {}, 'Social links'), on('social', 'Show social links'), h('p', { class: 'soft' }, 'Paste the full link, starting with https://. Empty ones stay hidden.'), fields([['facebook', 'Facebook'], ['instagram', 'Instagram'], ['linkedin', 'LinkedIn'], ['twitter', 'X (Twitter)'], ['youtube', 'YouTube'], ['tiktok', 'TikTok']].map(([k, l]) => ({ ...T(k, l), input: 'url' })), s.social)),
      h('form', { class: 'group', onsubmit: async e => { e.preventDefault(); const b = $('button', e.target); b.disabled = true; try { await api('settings', { contact_to: to.value }); toast('Saved. New messages go to that address right away.', 'good'); } catch (x) { toast(x.message, 'bad'); } b.disabled = false; } }, h('h2', {}, 'Who gets the contact form messages'), h('label', { for: 'to' }, 'Email address', h('span', { class: 'hint' }, 'Visitors never see this. It saves by itself, without publishing.'), to), h('div', {}, h('button', { class: 'btn', type: 'submit' }, 'Save address')))];
  },
  menu() {
    const s = S.draft.site, box = h('div', { class: 'stack' });
    const draw = () => { const all = S.draft.pages; box.replaceChildren(...all.map((p, i) => h('div', { class: `item${(p.noMenu && p.slug !== s.bookButton.page) || p.hidden ? ' off' : ''}` }, h('div', { style: 'display:flex;align-items:center;gap:8px;padding:6px 12px' }, h('span', { class: 'name' }, p.nav, h('small', {}, p.hidden ? 'Page is off' : p.slug === s.bookButton.page ? 'Button on the right' : p.noMenu ? 'Not in the menu' : p.parent ? 'Under Services' : 'Main menu')), mini(i, all.length, (a, b) => { all.splice(b, 0, all.splice(a, 1)[0]); changed(); draw(); drawNav(); }, p.slug !== '' && p.slug !== s.bookButton.page && h('button', { type: 'button', onclick: () => { if (p.noMenu) delete p.noMenu; else p.noMenu = true; changed(); draw(); } }, p.noMenu ? 'Show' : 'Hide')))))); };
    draw();
    return [h('h1', {}, 'Menu and footer'),
      h('div', { class: 'group' }, h('h2', {}, 'Menu order'), h('p', { class: 'soft' }, 'To rename a menu item, open the page and change "Name in the menu".'), box, fields([T('allServices', 'Last link in the Services menu')], s)),
      h('div', { class: 'group' }, h('h2', {}, 'Button in the menu'), fields([T('text', 'Text', 'Leave empty to remove the button.'), { key: 'page', label: 'Goes to', type: 'page', after: () => drawForm() }], s.bookButton)),
      h('div', { class: 'group' }, h('h2', {}, 'Footer'), fields([T('tagline', 'Line under the logo'), ], s), fields([T('contactTitle', 'Heading above the contact details'), T('copyright', 'Copyright line', '{year} becomes the current year.')], s.footer),
        field({ key: 'columns', label: 'Link columns', one: 'column', type: 'list', name: x => x.title, fresh: () => ({ title: 'New column', links: [] }), fields: [T('title', 'Heading'), { key: 'links', label: 'Links', one: 'link', type: 'list', name: x => x.label, fresh: () => ({ label: 'New link', page: 'about' }), fields: [T('label', 'Text'), { key: 'page', label: 'Goes to', type: 'page' }] }] }, s.footer)),
      h('div', { class: 'group' }, h('h2', {}, 'When a page is not found'), fields([T('title', 'Heading'), A('text', 'Text'), T('button', 'Button')], s.missing))];
  },
  look() {
    const s = S.draft.site;
    return [h('h1', {}, 'Logo and colours'),
      h('div', { class: 'group' }, h('h2', {}, 'Logo'), fields([{ ...IMG('logoLight', 'Logo in the dark footer'), hint: 'A white logo with a clear background.', dark: true }, { ...IMG('logoDark', 'Logo in the menu'), hint: 'A dark logo with a clear background.' }, { ...IMG('icon', 'Icon on the browser tab'), hint: 'A square picture.' }, { ...IMG('share', 'Picture shown when the site is shared'), hint: '1200 by 630 works best.' }, T('name', 'Company name')], s)),
      h('div', { class: 'group' }, h('h2', {}, 'Colours'), h('p', { class: 'soft' }, 'White text sits on the first three, so keep them dark.'), h('div', { class: 'row' }, fields([['navy', 'Headings, services and footer'], ['indigo', 'Help box'], ['blue', 'Buttons and links'], ['sky', 'Light background']].map(([key, label]) => ({ key, label, type: 'color' })), s.colors)),
        h('div', {}, h('button', { type: 'button', class: 'btn', onclick: () => undoable('Original colours are back.', () => { s.colors = { navy: '#1b2550', indigo: '#30407f', blue: '#2563d4', sky: '#eaf1ff' }; }) }, 'Use the original colours')))];
  },
  history() {
    const list = h('ul', { class: 'list' }, h('li', { class: 'soft' }, 'Loading…'));
    api('history').then(r => list.replaceChildren(...r.versions.map((v, i) => { const [note, , by] = v.message.split('\n'); return h('li', {}, h('span', {}, note, h('span', { class: 'hint' }, new Date(v.date).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }), by ? `. ${by}` : '')), i === 0 ? h('span', { class: 'soft' }, 'Current') : h('button', { type: 'button', class: 'btn', onclick: async e => { e.target.disabled = true; try { const { content } = await api('version', null, `&sha=${v.sha}`); if (!content?.site?.footer) throw new Error('That version is from before the admin existed, so it cannot be brought back here.'); undoable('That version is loaded. Check the preview, then publish.', () => { S.draft = content; }); go({ kind: 'page', slug: '' }); } catch (x) { toast(x.message, 'bad'); e.target.disabled = false; } } }, 'Bring back')); }))).catch(e => list.replaceChildren(h('li', { class: 'error' }, e.message)));
    return [h('h1', {}, 'History'), h('p', { class: 'soft' }, 'Every time the site was published. Bringing a version back changes nothing on the site until you publish.'), list];
  },
  people() {
    const list = h('ul', { class: 'list' }), fill = r => list.replaceChildren(...r.people.map(p => h('li', {}, h('span', {}, p.name, h('span', { class: 'hint' }, p.email)), p.email === S.me.email ? h('span', { class: 'soft' }, 'You') : h('button', { type: 'button', class: 'btn danger', onclick: () => dialog('', close => [h('h2', {}, `Remove ${p.name}?`), h('p', {}, 'They are signed out and can no longer open the admin.'), secret('current', 'Your password', 'current-password'), h('p', { class: 'error', role: 'alert' }), h('div', { class: 'acts' }, h('button', { type: 'submit', class: 'btn danger' }, 'Remove person'), h('button', { type: 'button', class: 'btn', onclick: close }, 'Cancel'))], async f => fill(await api('person-remove', { email: p.email, current: f.get('current') }))) }, 'Remove'))));
    api('people').then(fill).catch(e => toast(e.message, 'bad'));
    const send = (action, ok) => async e => { e.preventDefault(); const form = e.target, b = $('[type=submit]', form), err = $('.error', form); err.textContent = ''; b.disabled = true; try { const r = await api(action, Object.fromEntries(new FormData(form))); if (r.people) fill(r); form.reset(); toast(ok, 'good'); } catch (x) { err.textContent = x.message; } b.disabled = false; };
    return [h('h1', {}, 'People and password'), h('div', { class: 'group' }, h('h2', {}, 'Who can sign in'), list),
      h('form', { class: 'group', onsubmit: send('person-add', 'Added. Give them their password yourself.') }, h('h2', {}, 'Add a person'), h('label', { for: 'pn' }, 'Name', h('input', { id: 'pn', name: 'name', required: true, autocomplete: 'off' })), h('label', { for: 'pe' }, 'Email', h('input', { id: 'pe', name: 'email', type: 'email', required: true, autocomplete: 'off' })), secret('password', 'Password for them', 'new-password', 'At least 12 characters.'), secret('current', 'Your own password', 'current-password'), h('p', { class: 'error', role: 'alert' }), h('div', {}, h('button', { type: 'submit', class: 'btn' }, 'Add person'))),
      h('form', { class: 'group', onsubmit: send('password', 'Password changed. Other devices are signed out.') }, h('h2', {}, 'Change your password'), secret('current', 'Current password', 'current-password'), secret('password', 'New password', 'new-password', 'At least 12 characters.'), h('p', { class: 'error', role: 'alert' }), h('div', {}, h('button', { type: 'submit', class: 'btn' }, 'Change password')))];
  },
};
const secret = (name, label, auto, hint) => { const i = id(); return h('label', { for: i }, label, hint && h('span', { class: 'hint' }, hint), h('input', { id: i, name, type: 'password', autocomplete: auto, required: true, minLength: auto === 'new-password' ? 12 : 1 })); };
const free = stem => { let s = stem || 'page', n = 2; const taken = x => !slugOk(x) || page(x); while (taken(s)) s = `${stem || 'page'}-${n++}`; return s; };
function renameSlug(from, to) {
  const walk = o => { if (Array.isArray(o)) return o.forEach(walk); if (!o || typeof o !== 'object') return; for (const k in o) { if (['link', 'link2', 'page', 'slug'].includes(k) && o[k] === from) o[k] = to; else if (k === 'pages' && Array.isArray(o[k])) o[k] = o[k].map(x => x === from ? to : x); else walk(o[k]); } };
  walk(S.draft.pages); walk(S.draft.site);
}
function addSection(p, done) {
  dialog('', close => [h('h2', {}, 'Add a section'), h('div', { class: 'stack' }, Object.entries(BLOCKS).map(([type, b]) => h('button', { type: 'button', class: 'btn', style: 'justify-content:flex-start', onclick: () => { const s = { type, ...b.fresh() }; p.sections.push(s); close(); changed(); done(s); } }, b.name))), h('div', {}, h('button', { type: 'button', class: 'btn', onclick: close }, 'Cancel'))]);
}
function addPage() {
  dialog('', close => [h('h2', {}, 'New page'), h('label', { for: 'np' }, 'Page name', h('input', { id: 'np', name: 'nav', required: true, maxLength: 60 })), h('label', { for: 'nw' }, 'Place in the menu', h('select', { id: 'nw', name: 'parent' }, h('option', { value: '' }, 'Main menu'), h('option', { value: 'services' }, 'Under Services, with a service card'))), h('p', { class: 'error', role: 'alert' }), h('div', { class: 'acts' }, h('button', { type: 'submit', class: 'btn main' }, 'Create page'), h('button', { type: 'button', class: 'btn', onclick: close }, 'Cancel'))], f => {
    const nav = f.get('nav').trim(), slug = free(slugify(nav)), parent = f.get('parent');
    const p = { slug, nav, title: `${nav} | ${S.draft.site.name}`, description: '', sections: [{ type: 'banner', title: nav, text: '' }, parent ? { type: 'detail', ...BLOCKS.detail.fresh() } : { type: 'text', title: '', text: [''] }], hidden: true };
    if (parent) Object.assign(p, { parent, card: { image: '', alt: '', text: '' } });
    const at = S.draft.pages.findIndex(x => x.slug === 'contact');
    S.draft.pages.splice(at < 0 || parent ? S.draft.pages.length : at, 0, p); changed(); go({ kind: 'page', slug });
    toast('The page is hidden until you turn it on in Page settings.');
  });
}

// ---- Drawing the admin ---------------------------------------------------------
function drawNav() {
  const nav = $('.nav>div'); if (!nav) return;
  const b = (label, at, cls, note) => h('button', { type: 'button', class: cls, 'aria-current': (S.at.kind === at.kind && (at.slug === undefined || S.at.slug === at.slug)) ? 'page' : undefined, onclick: () => go(at) }, label, note && h('small', {}, note));
  const pages = S.draft.pages, kids = pages.filter(isService);
  const row = (p, cls) => b(p.nav, { kind: 'page', slug: p.slug }, cls, p.hidden ? 'Off' : null);
  nav.replaceChildren(h('h2', {}, 'Pages'), ...pages.filter(p => !p.parent).flatMap(p => [row(p), ...(p.slug === 'services' ? kids.map(k => row(k, 'in')) : [])]), h('button', { type: 'button', onclick: addPage }, h('span', { style: 'text-decoration:underline' }, 'New page')),
    h('h2', {}, 'Whole website'), b('Pictures', { kind: 'images' }), b('Contact details', { kind: 'contact' }), b('Menu and footer', { kind: 'menu' }), b('Logo and colours', { kind: 'look' }), b('History', { kind: 'history' }), b('People and password', { kind: 'people' }));
}
function drawForm(top) {
  const f = $('.form'); if (!f) return;
  const y = f.scrollTop;
  f.replaceChildren(...[SCREENS[S.at.kind]()].flat().filter(Boolean));
  f.scrollTop = top ? 0 : y;
}
function drawState() {
  const s = $('.state'); if (!s) return;
  const d = dirty();
  s.textContent = d ? 'Changes not published' : 'Everything is published'; s.classList.toggle('dirty', d);
  $('#publish').disabled = !d || S.busy; $('#discard').hidden = !d;
}

let shownSlug = null;
function drawView(reset) {
  const frame = $('.stage iframe'); if (!frame) return;
  const slug = S.at.kind === 'page' ? S.at.slug : ({ contact: 'contact' })[S.at.kind] ?? shownSlug ?? '';
  // A hidden page or article is still shown here, so it can be checked before it goes on the site
  const data = clone(S.draft), p = data.pages.find(x => x.slug === slug);
  if (p) delete p.hidden;
  let html;
  try { html = createSite(data, { icons: S.icons, images: Object.fromEntries(Object.entries(S.images).map(([n, x]) => [n, x.size])) }, { root: '/', preview: true, imageUrl: absolute }).page(slug); }
  catch (e) { console.error(e); return; }
  $('.view .tools p').textContent = p?.nav || p?.title || 'Preview';
  const next = new DOMParser().parseFromString(html, 'text/html'), doc = frame.contentDocument;
  const fresh = shownSlug !== slug || reset === true && shownSlug !== slug;
  const y = doc.documentElement.scrollTop;
  if (!doc.querySelector('link[rel=stylesheet]')) {
    doc.open(); doc.write('<!DOCTYPE html><html lang="en"><head></head><body></body></html>'); doc.close();
    doc.head.append(...[...next.querySelectorAll('link[rel=stylesheet]')].map(l => doc.adoptNode(l)), doc.createElement('style'));
    doc.addEventListener('click', previewClick);
  }
  doc.head.querySelector('style').textContent = `${next.head.querySelector('style')?.textContent || ''} [data-s]{cursor:pointer} .to-top{display:none}`;
  doc.body.replaceChildren(...[...next.body.childNodes].map(n => doc.adoptNode(n)));
  doc.documentElement.scrollTop = fresh ? 0 : y;
  shownSlug = slug;
}
function previewClick(e) {
  const a = e.target.closest('a'), s = e.target.closest('[data-s]');
  if (e.target.closest('summary')) return;
  e.preventDefault();
  if (a && !s) { const path = a.pathname.replace(/^\/|\/$/g, ''); if (e.target.closest('footer')) go({ kind: 'menu' }); else if (page(path)) go({ kind: 'page', slug: path }); return; }
  if (e.target.closest('footer')) return go({ kind: 'menu' });
  if (s && S.at.kind === 'page') { const d = $(`.form [data-i="${s.dataset.s}"]`); $('.shell').classList.remove('peeking'); if (d) { d.open = true; setTimeout(() => d.scrollIntoView({ block: 'start', behavior: 'smooth' })); } }
}
/** Keeps the part being edited in sight in the preview. */
function follows(e) {
  const i = e.target.closest('[data-i]')?.dataset.i, doc = $('.stage iframe')?.contentDocument;
  const s = i !== undefined && doc?.querySelector(`[data-s="${i}"]`); if (!s) return;
  const b = s.getBoundingClientRect(), view = doc.documentElement.clientHeight;
  if (b.bottom < 160 || b.top > view * .7) showSection(i);
}
function showSection(i) { $('.stage iframe')?.contentDocument.querySelector(`[data-s="${i}"]`)?.scrollIntoView({ block: 'start', behavior: 'smooth' }); }
function fit() {
  const st = $('.stage'), f = st && $('iframe', st); if (!f || !st.clientWidth) return;
  const w = S.width === 'phone' ? 390 : 1280, k = Math.min(1, (st.clientWidth - (S.width === 'phone' ? 32 : 0)) / w);
  Object.assign(f.style, { width: `${w}px`, height: `${st.clientHeight / k}px`, transform: `scale(${k}) translateX(-50%)` });
}

function differences() {
  const out = [], a = S.live, b = S.draft, names = l => Object.fromEntries(l.map(p => [p.slug, p]));
  for (const [kind, x, y] of [['', names(a.pages), names(b.pages)]]) for (const k of new Set([...Object.keys(x), ...Object.keys(y)])) if (!same(x[k], y[k])) out.push(`${kind}${(y[k] || x[k]).nav || (y[k] || x[k]).title}${!x[k] ? ' (new)' : !y[k] ? ' (deleted)' : ''}`);
  if (!out.length && !same(a.pages, b.pages)) out.push('Menu order');
  if (!same(a.site, b.site)) out.push('Website settings');
  const n = Object.keys(S.added).length + S.removed.length; if (n) out.push(`${n} picture${n > 1 ? 's' : ''}`);
  return out;
}
function publish() {
  const list = differences();
  dialog('', close => [h('h2', {}, 'Publish to the website'), h('p', {}, 'These parts change:'), h('ul', { style: 'list-style:disc;padding-left:20px' }, list.map(x => h('li', {}, x))), h('label', { for: 'note' }, 'Short note for the history', h('input', { id: 'note', name: 'note', maxLength: 100, value: `Update ${list.slice(0, 3).join(', ')}`.slice(0, 100) })), h('p', { class: 'error', role: 'alert' }), h('div', { class: 'acts' }, h('button', { type: 'submit', class: 'btn main' }, 'Publish'), h('button', { type: 'button', class: 'btn', onclick: close }, 'Cancel'))], async f => {
    const used = new Set(); eachImage(S.draft, n => used.add(n));
    const added = Object.fromEntries(Object.entries(S.added));
    const before = await liveVersion();
    S.busy = true; drawState();
    try {
      const r = await api('publish', { base: S.base, content: S.draft, added, removed: S.removed.filter(n => !used.has(n)), note: f.get('note') });
      S.base = r.base; S.live = clone(S.draft); S.added = {}; for (const n of S.removed) if (!used.has(n)) delete S.images[n]; S.removed = [];
      keep(); drawForm(); follow(r.commit, before);
    } finally { S.busy = false; drawState(); }
  });
}
const liveVersion = async () => { try { return (await (await fetch(`/version.json?${Date.now()}`, { cache: 'no-store' })).json()).commit; } catch { return null; } };
async function follow(commit, before) {
  const t = toast('Published. The live site updates in about two minutes…', 'wait'), end = Date.now() + 10 * 60000;
  while (Date.now() < end) {
    await new Promise(r => setTimeout(r, 6000));
    const v = await liveVersion();
    if (v === commit || (v && v !== before)) { t.remove(); for (const x of Object.values(S.images)) x.live = true; toast('Your changes are live.', 'good', { label: 'Open the website', run: () => open('/', '_blank', 'noopener') }); return; }
  }
  t.remove(); toast('The live site has not updated yet. Your changes are saved. If this stays, check the Actions tab on GitHub.', 'bad');
}

function shell() {
  const frame = h('iframe', { title: 'Preview of the page', sandbox: 'allow-same-origin', onload: () => { if (!frame.contentDocument.querySelector('link')) { shownSlug = null; drawView(); } } });
  const seg = [['desktop', 'Computer'], ['phone', 'Phone']].map(([k, l]) => h('button', { type: 'button', 'aria-pressed': String(S.width === k), onclick: e => { S.width = k; seg.forEach(b => b.setAttribute('aria-pressed', String(b === e.target))); fit(); } }, l));
  const app = h('div', { class: 'shell' },
    h('header', { class: 'bar' }, h('img', { src: '../images/logo-white.png', alt: 'Innovate & Flourish' }), h('span', { class: 'state' }),
      h('button', { type: 'button', class: 'btn peek', onclick: e => { const on = app.classList.toggle('peeking'); e.target.textContent = on ? 'Back to editing' : 'Preview'; fit(); } }, 'Preview'),
      h('button', { type: 'button', class: 'btn', id: 'discard', onclick: () => ask('Discard your changes?', 'The admin goes back to what is on the website now. This cannot be undone.', 'Discard changes', () => { S.draft = clone(S.live); for (const n of Object.keys(S.added)) delete S.images[n]; S.added = {}; S.removed = []; changed(); drawNav(); drawForm(true); }) }, 'Discard'),
      h('button', { type: 'button', class: 'btn sun', id: 'publish', onclick: publish }, 'Publish'),
      h('button', { type: 'button', style: 'text-decoration:underline;min-height:42px', onclick: async () => { if (dirty()) keep(); try { await api('logout', {}); } catch { /* signed out anyway */ } S.live = null; location.reload(); } }, 'Sign out')),
    h('nav', { class: 'nav', 'aria-label': 'Admin' }, h('button', { type: 'button', class: 'navtoggle', onclick: () => $('.nav>div').classList.toggle('open') }, 'Choose what to edit'), h('div')),
    h('main', { class: 'form', onfocusin: follows }),
    h('section', { class: 'view', 'aria-label': 'Preview' }, h('div', { class: 'tools' }, h('p'), h('div', { class: 'seg' }, seg)), h('div', { class: 'stage' }, frame)));
  $('#app').replaceChildren(app);
  new ResizeObserver(fit).observe($('.stage'));
  drawNav(); drawForm(); drawState(); fit(); drawView();
}

function login(message) {
  $('#app').replaceChildren(h('div', { class: 'login' }, h('form', { onsubmit: async e => { e.preventDefault(); const b = $('button', e.target), err = $('.error', e.target), f = new FormData(e.target); b.disabled = true; err.textContent = ''; try { const r = await api('login', { email: f.get('email'), password: f.get('password') }); csrf = r.csrf; S.me = r.user; await start(); } catch (x) { err.textContent = x.message; b.disabled = false; } } },
    h('div', {}, h('img', { src: '../images/logo.png', alt: 'Innovate & Flourish' }), h('h1', {}, 'Website admin')), h('label', { for: 'em' }, 'Email', h('input', { id: 'em', name: 'email', type: 'email', autocomplete: 'username', required: true })), secret('password', 'Password', 'current-password'), h('p', { class: 'error', role: 'alert' }, message || ''), h('button', { class: 'btn main', type: 'submit' }, 'Sign in'))));
}
let again = false;
async function signInAgain() {
  if (again) return; again = true; keep();
  try { csrf = (await (await fetch('api.php?a=session')).json()).csrf; } catch { /* the form shows the error */ }
  const d = dialog('', () => [h('h2', {}, 'Sign in again'), h('p', {}, 'You were signed out. Your changes are still here.'), h('label', { for: 'em2' }, 'Email', h('input', { id: 'em2', name: 'email', type: 'email', value: S.me?.email || '', autocomplete: 'username', required: true })), secret('password', 'Password', 'current-password'), h('p', { class: 'error', role: 'alert' }), h('div', {}, h('button', { type: 'submit', class: 'btn main' }, 'Sign in'))], async f => { const r = await api('login', { email: f.get('email'), password: f.get('password') }); csrf = r.csrf; S.me = r.user; toast('Signed in. Try that again.', 'good'); });
  d.addEventListener('close', () => { again = false; });
}

async function start() {
  $('#app').replaceChildren(h('p', { class: 'boot' }, 'Loading the website content…'));
  const [r, a] = await Promise.all([api('load'), fetch('assets.json', { cache: 'no-store' }).then(x => x.json())]);
  S.icons = a.icons; S.draft = r.content; S.live = clone(r.content); S.base = r.base; S.added = {}; S.removed = [];
  S.images = Object.fromEntries(Object.entries(r.images).map(([n, sha]) => [n, { sha, live: !!a.images[n], size: a.images[n] }]));
  const measure = n => new Promise(done => { const i = new Image(); i.onload = () => { S.images[n].size = [i.naturalWidth, i.naturalHeight]; done(); }; i.onerror = () => done(); i.src = imageUrl(n); });
  await Promise.all(Object.keys(S.images).filter(n => !S.images[n].size).map(measure));
  let saved = null;
  try { saved = JSON.parse(localStorage.getItem(KEY)); } catch { /* none */ }
  if (saved?.draft?.site?.footer) {
    if (saved.base === S.base) {
      S.draft = saved.draft; S.added = saved.added || {}; S.removed = saved.removed || [];
      for (const [n, sha] of Object.entries(S.added)) S.images[n] = { sha, live: false, size: saved.sizes?.[n] || [1200, 800] };
      toast('Your unpublished changes are back.');
    } else { localStorage.removeItem(KEY); toast('The site was published from another device, so your older unpublished changes were dropped.', 'bad'); }
  }
  shell();
}

try {
  const s = await api('session');
  csrf = s.csrf; S.me = s.user;
  if (s.user) await start(); else login();
} catch (e) { $('#app').replaceChildren(h('div', { class: 'login' }, h('form', {}, h('h1', {}, 'Website admin'), h('p', { class: 'error' }, e.message)))); }
