// Turns the content into web pages. Used by build.mjs to make the live site and
// by the admin to show a true preview, so it must not use any Node features.

export const slugOk = s => /^[a-z0-9]+(-[a-z0-9]+)*$/.test(s) && s.length <= 90 && !['admin', 'images', 'fonts', 'content', 'cgi-bin', '404'].includes(s);
export const imageOk = n => /^[a-z0-9][a-z0-9-]{0,80}(\.(png|jpg|webp))?$/.test(n);
export const imageFile = n => n.includes('.') ? n : `${n}.webp`;
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const shown = list => (list || []).filter(x => x && !x.hidden);
const lines = v => [].concat(v ?? []).filter(x => String(x).trim());

// The tapered peak from the logo
const peak = '<svg class="peak" viewBox="0 0 600 74" preserveAspectRatio="none" aria-hidden="true"><path d="M0 74 300 0l300 74L300 17z"/></svg>';
const peaks = `<svg class="peaks" viewBox="0 0 620 330" aria-hidden="true">${[0, 1, 2, 3].map(i => `<path d="M0 ${130 + i * 62} 310 ${i * 62}l310 130L310 ${i * 62 + 17}z"/>`).join('')}</svg>`;

// assets: { icons: {name: svg}, images: {name: [width, height]} }
// opts:   { root: path to the site root, imageUrl: name => url, preview: true inside the admin, link: slug => url }
export function createSite(data, assets, opts = {}) {
  const { site } = data;
  const pages = shown(data.pages), posts = shown(data.posts);
  const services = pages.filter(p => p.parent === 'services');
  const show = { phone: true, email: true, address: true, social: true, ...site.show };
  let root = opts.root ?? '', cur = '';

  const icon = n => assets.icons[n] || '';
  const href = slug => opts.link ? opts.link(slug) : (root + (slug ? slug + '/' : '')) || './';
  const page = slug => pages.find(p => p.slug === slug);
  const src = n => opts.imageUrl ? opts.imageUrl(n) : `${root}images/${imageFile(n)}`;
  const img = (n, alt, eager) => {
    const size = n && imageOk(n) && assets.images[n];
    if (!size) return '';
    return `<img src="${esc(src(n))}" alt="${esc(alt)}" width="${size[0]}" height="${size[1]}"${eager ? ' fetchpriority="high"' : ' loading="lazy"'} decoding="async">`;
  };
  const paras = t => lines(t).map(x => `<p>${esc(x)}</p>`).join('');
  const heading = s => s.title || s.text ? `<div class="head">${s.title ? `<h2>${esc(s.title)}</h2>` : ''}${s.text ? `<p>${esc(s.text)}</p>` : ''}</div>` : '';
  const btn = (label, slug, cls = '') => label && page(slug) ? `<a class="btn ${cls}" href="${href(slug)}">${esc(label)}</a>` : '';
  const tel = () => `<a href="tel:${esc(site.phone.replace(/[^+\d]/g, ''))}">${esc(site.phone)}</a>`;
  const mail = () => `<a href="mailto:${esc(site.email)}">${esc(site.email)}</a>`;
  const names = { facebook: 'Facebook', instagram: 'Instagram', linkedin: 'LinkedIn', twitter: 'X (Twitter)', youtube: 'YouTube', tiktok: 'TikTok' };
  const socials = () => {
    const l = show.social ? Object.entries(site.social || {}).filter(([k, u]) => names[k] && /^https:\/\//.test(u)) : [];
    return l.length ? `<ul class="social">${l.map(([k, u]) => `<li><a href="${esc(u)}" rel="noopener">${names[k]}</a></li>`).join('')}</ul>` : '';
  };

  const blocks = {
    hero: s => `<section class="hero"><div class="wrap"><div class="hero-text"><h1>${esc(s.title)}</h1>${paras(s.text)}
      <div class="btns">${btn(s.button, s.link)}${btn(s.button2, s.link2, 'line')}</div></div>
      <div class="emblem">${peak}<div class="frame">${img(s.image, s.alt, true)}</div>${peak}</div></div></section>`,

    banner: s => `<section class="banner">${peaks}<div class="wrap"><h1>${esc(s.title)}</h1>${s.text ? `<p>${esc(s.text)}</p>` : ''}</div></section>`,

    services: s => {
      const list = services.filter(p => p.card);
      if (s.style === 'cards') return `<section class="section"><div class="wrap">${heading(s)}<ul class="cards">${list.map(p => `<li><a href="${href(p.slug)}"><div class="roof">${img(p.card.image, p.card.alt)}</div><h2>${esc(p.nav)}</h2><p>${esc(p.card.text)}</p><span class="more">Read more${icon('chevron-right')}</span></a></li>`).join('')}</ul></div></section>`;
      return `<section class="section dark"><div class="wrap">${heading(s)}<ul class="index" data-index>${list.map((p, i) => `<li${i ? '' : ' class="on"'}><a href="${href(p.slug)}">${esc(p.nav)}${icon('chevron-right')}</a><div class="panel"><div class="roof">${img(p.card.image, p.card.alt)}</div><p>${esc(p.card.text)}</p></div></li>`).join('')}</ul></div></section>`;
    },

    points: s => { const it = shown(s.items); return `<section class="section"><div class="wrap side">${heading(s)}<ul class="points n${it.length}">${it.map(v => `<li>${icon(v.icon)}<h3>${esc(v.title)}</h3><p>${esc(v.text)}</p></li>`).join('')}</ul></div></section>`; },

    intro: s => `<section class="section"><div class="wrap intro"><div class="roof">${img(s.image, s.alt)}</div><div><h2>${esc(s.title)}</h2>${paras(s.text)}
      ${shown(s.stats).length ? `<dl class="stats">${shown(s.stats).map(x => `<div><dt>${esc(x.label)}</dt><dd>${esc(x.number)}</dd></div>`).join('')}</dl>` : ''}</div></div></section>`,

    values: s => `<section class="section sky"><div class="wrap">${heading(s)}<ul class="values">${shown(s.items).map(v => `<li>${peak}<h3>${esc(v.title)}</h3><p>${esc(v.text)}</p></li>`).join('')}</ul></div></section>`,

    detail: s => `<section class="section"><div class="wrap detail"><div class="story"><div class="roof">${img(s.image, s.alt, true)}</div>${paras(s.text)}</div>
      <aside><h2>${esc(s.listTitle)}</h2><ul>${services.filter(p => p.slug !== cur).map(p => `<li><a href="${href(p.slug)}">${esc(p.nav)}${icon('chevron-right')}</a></li>`).join('')}</ul>
      ${s.helpTitle ? `<div class="help">${peak}<h2>${esc(s.helpTitle)}</h2><p>${esc(s.helpText)}</p>${btn(s.button, s.link, 'white')}</div>` : ''}</aside></div></section>`,

    related: s => { const l = lines(s.pages).map(page).filter(p => p?.card); return l.length ? `<section class="section sky"><div class="wrap">${heading(s)}<ul class="cards two">${l.map(p => `<li><a href="${href(p.slug)}"><div class="roof">${img(p.card.image, p.card.alt)}</div><h3>${esc(p.nav)}</h3><p>${esc(p.card.text)}</p><span class="more">Read more${icon('chevron-right')}</span></a></li>`).join('')}</ul></div></section>` : ''; },

    cta: s => `<section class="cta"><div class="wrap"><h2>${esc(s.title)}</h2>${s.text ? `<p>${esc(s.text)}</p>` : ''}${btn(s.button, s.link, 'white')}</div></section>`,

    text: s => `<section class="section"><div class="wrap prose">${s.title ? `<h2>${esc(s.title)}</h2>` : ''}${paras(s.text)}</div></section>`,

    contact: s => {
      const f = { name: 'Name', email: 'Email', message: 'Message', button: 'Send', ...s.form };
      const row = (ic, t, x, v) => `<li>${icon(ic)}<div><h3>${esc(t)}</h3>${v ? `<strong>${v}</strong>` : ''}${x ? `<p>${esc(x)}</p>` : ''}</div></li>`;
      return `<section class="section"><div class="wrap contact"><div><ul class="ways">${s.hours ? row('clock', s.hoursTitle, s.hoursText, esc(s.hours)) : ''}${show.email && site.email ? row('mail', s.emailTitle, s.emailText, mail()) : ''}${show.phone && site.phone ? row('phone', s.phoneTitle, s.phoneText, tel()) : ''}${show.address && site.address ? row('building-2', 'Address', '', esc(site.address)) : ''}</ul>${socials()}</div>
    <form action="${root}contact.php" method="post" data-contact><h2>${esc(s.title)}</h2>
      <label for="c-name">${esc(f.name)}<input id="c-name" name="name" autocomplete="name" required maxlength="100"></label>
      <label for="c-email">${esc(f.email)}<input id="c-email" name="email" type="email" autocomplete="email" required maxlength="150"></label>
      <label for="c-message">${esc(f.message)}<textarea id="c-message" name="message" rows="6" required maxlength="5000"></textarea></label>
      <label class="trap" aria-hidden="true">Leave this empty<input name="website" tabindex="-1" autocomplete="off"></label>
      <button class="btn" type="submit">${esc(f.button)}</button><p class="status" role="status"></p></form></div></section>`;
    },

    booking: s => /^https:\/\/calendly\.com\/[\w\-/]+$/.test(s.url || '') ? `<section class="section booking"><div class="wrap">${opts.preview ? '<p class="note">The booking calendar shows here on the live site.</p>' : `<iframe title="Choose a time" src="${esc(s.url)}?embed_type=Inline&amp;hide_gdpr_banner=1" loading="lazy"></iframe>`}<a class="more" href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.button)}${icon('chevron-right')}</a></div></section>` : '',
  };

  const logo = (n, alt, lazy) => { const [w, h] = assets.images[n] || [616, 465]; return `<img src="${esc(src(n))}" alt="${esc(alt)}" width="${w}" height="${h}"${lazy ? ' loading="lazy"' : ''}>`; };

  function header() {
    const link = p => `<li><a href="${href(p.slug)}"${p.slug === cur ? ' aria-current="page"' : ''}>${esc(p.label || p.nav)}</a></li>`;
    const inServices = services.some(p => p.slug === cur) || cur === 'services';
    return `<a class="skip" href="#main">Skip to content</a><header class="top"><div class="wrap">
    <a class="logo" href="${href('')}" aria-label="${esc(site.name)}, home">${logo(site.logoDark, '')}</a>
    <button class="burger" type="button" aria-expanded="false" aria-controls="menu" aria-label="Menu">${icon('menu')}${icon('x')}</button>
    <nav id="menu" aria-label="Main"><ul>${pages.filter(p => !p.parent && !p.noMenu).map(p => p.slug === 'services' && services.length
      ? `<li class="has-sub"><button type="button" class="sub-toggle${inServices ? ' active' : ''}" aria-expanded="false" aria-controls="sub">${esc(p.nav)}${icon('chevron-down')}</button><ul id="sub">${services.filter(x => !x.noMenu).map(link).join('')}${link({ ...p, label: site.allServices || 'All services' })}</ul></li>` : link(p)).join('')}</ul>
      ${btn(site.bookButton?.text, site.bookButton?.page)}</nav></div></header>`;
  }
  const footer = () => `<footer><div class="wrap cols"><div class="about">${logo(site.logoLight, site.name, true)}<p>${esc(site.tagline)}</p>${socials()}</div>
    ${shown(site.footer.columns).map(c => `<div><h2>${esc(c.title)}</h2><ul>${shown(c.links).filter(l => page(l.page)).map(l => `<li><a href="${href(l.page)}">${esc(l.label)}</a></li>`).join('')}</ul></div>`).join('')}
    ${site.footer.contact && ((show.phone && site.phone) || (show.email && site.email) || (show.address && site.address)) ? `<div><h2>${esc(site.footer.contactTitle)}</h2><ul>${show.phone && site.phone ? `<li>${tel()}</li>` : ''}${show.email && site.email ? `<li>${mail()}</li>` : ''}${show.address && site.address ? `<li>${esc(site.address)}</li>` : ''}</ul></div>` : ''}</div>
    <p class="wrap copy">${esc(site.footer.copyright.replace('{year}', new Date().getFullYear()))}</p></footer>
    <button class="to-top" type="button" aria-label="Back to top">${icon('arrow-up')}</button>`;

  const mark = (html, i) => opts.preview ? html.replace('<section', `<section data-s="${i}"`) : html;
  const pageBody = p => (p.sections || []).map((s, i) => s.hidden || !blocks[s.type] ? '' : mark(blocks[s.type](s), i)).join('\n');

  const colour = ['navy', 'indigo', 'blue', 'sky'].filter(k => /^#[0-9a-f]{6}$/i.test(site.colors?.[k] || '')).map(k => `--${k}:${site.colors[k]}`).join(';');
  const share = `${site.url}/images/${imageFile(site.share)}`;

  function doc({ title, description, slug, body, noindex }) {
    const url = `${site.url}/${slug ? slug + '/' : ''}`;
    const org = { '@context': 'https://schema.org', '@type': 'ProfessionalService', name: site.name, url: site.url, image: share, ...(show.phone && site.phone && { telephone: site.phone }), ...(show.email && site.email && { email: site.email }), ...(show.address && site.address && { address: site.address }) };
    return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>${esc(title)}</title>
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="description" content="${esc(description)}">
<meta name="theme-color" content="#ffffff">
${noindex ? '<meta name="robots" content="noindex">' : `<link rel="canonical" href="${url}">
<meta property="og:type" content="website"><meta property="og:site_name" content="${esc(site.name)}"><meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(description)}"><meta property="og:url" content="${url}"><meta property="og:image" content="${esc(share)}"><meta name="twitter:card" content="summary_large_image">
<script type="application/ld+json">${JSON.stringify(org).replace(/</g, '\\u003c')}</script>`}
<link rel="icon" href="${esc(src(site.icon))}">
<link rel="preload" href="${root}fonts/hepta.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="${root}style.css">
${colour ? `<style>:root{${colour}}</style>\n` : ''}${opts.preview ? '' : `<script>document.documentElement.classList.add('js')</script>\n`}</head>
<body>
${header()}
<main id="main" tabindex="-1">${body}</main>
${footer()}
${opts.preview ? '' : `<script src="${root}site.js"></script>\n`}</body>
</html>
`;
  }

  return {
    pages, posts,
    page(slug) {
      if (opts.root === undefined) root = slug ? '../' : '';
      cur = slug;
      const p = page(slug);
      return p ? doc({ ...p, body: pageBody(p) }) : this.missing(root || '/');
    },
    missing(base) {
      root = base; cur = '404';
      const m = site.missing;
      return doc({ title: `Page not found | ${site.name}`, description: 'Page not found', slug: '404', noindex: true, body: `<section class="banner missing">${peaks}<div class="wrap"><h1>${esc(m.title)}</h1><p>${esc(m.text)}</p>${btn(m.button, '')}</div></section>` });
    },
  };
}
