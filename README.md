# Innovate & Flourish website

Static website for innovateandflourish.com. No WordPress and no database.

- `content/content.json`: all text, page sections, services and contact details
- `static/`: images, fonts, styles, scripts and the contact form handler
- `render.mjs`: turns the content into pages. The build and the admin preview both use it
- `build.mjs`: writes the finished site into `dist/`
- `static/admin/`: the admin at innovateandflourish.com/admin

## Build

    node build.mjs

Every push to `main` updates the live site and the GitHub Pages copy. The upload also removes files from `public_html` that are not part of the site, except `.well-known` and `cgi-bin`.

## Contact form

The host has PHP `mail()` switched off, so the form sends through the mailbox `website@innovateandflourish.com`. Messages go to the address in the `CONTACT_TO` repository secret, and `SMTP_PASSWORD` holds the mailbox password. The deploy writes them into `config.php` on the server. Never commit `config.php`.

## Admin

`/admin` edits everything on the site and shows a live preview. Publishing makes one commit in this repository, which then deploys. Three repository secrets switch it on:

- `CONTENT_TOKEN`: a fine-grained GitHub token for this repository only, with Contents set to Read and write
- `ADMIN_EMAIL` and `ADMIN_PASSWORD`: the first login. After the first sign-in, people and passwords are managed in the admin

Logins are stored on the server in `iaf-admin-data`, next to `public_html` and outside the web folder. If everyone is locked out, delete `users.json` there and the first login works again.
