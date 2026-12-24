# Innovate & Flourish website

Static website for innovateandflourish.com. No WordPress and no database.

- `content/content.json`: all text, page sections, services and contact details
- `static/`: images, fonts, styles, scripts and the contact form handler
- `render.mjs`: turns the content into pages. The build and the admin preview both use it
- `build.mjs`: writes the finished site into `dist/`

## Build

    node build.mjs

Every push to `main` updates the GitHub Pages copy. The live site is uploaded with the "Deploy to innovateandflourish.com" action. The upload also removes files from `public_html` that are not part of the site, except `.well-known` and `cgi-bin`.

## Contact form

The host has PHP `mail()` switched off, so the form sends through the mailbox `website@innovateandflourish.com`. Messages go to the address in the `CONTACT_TO` repository secret, and `SMTP_PASSWORD` holds the mailbox password. The deploy writes them into `config.php` on the server. Never commit `config.php`.
