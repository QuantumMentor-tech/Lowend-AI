# Lowend AI Video website

This is a static site. It does not need a framework, a build step, or a backend to publish.

| To edit | File |
| --- | --- |
| Home, Features, Resources, Company, About us, Legal, Privacy, Download, Guide, Contact, and Other projects | One HTML file per page, starting with `index.html` |
| Layout, colors, type, and mobile styles | `css/styles.css` |
| Motion, timing, and reduced-motion behavior | `css/animations.css` |
| Interactive storyboard, tabs, keyboard navigation, and download button behavior | `js/site.js` |
| Public installer URL, version, and release note | `js/release.js` |
| Product screenshots and hero artwork | `assets/` |

From the app repository root, run `node scripts/preview-website.mjs` and open `http://127.0.0.1:4177`. The preview server is local only. It enables a labeled test download whenever it finds a matching Windows installer in the app's `release/` folder.

To host the installer with the site, run `node scripts/stage-website-release.mjs` from the repository root after producing the signed Windows installer. The script validates its Authenticode signature, copies it to `website/downloads/`, verifies the copy by SHA-256, and updates `js/release.js`. Upload the entire `website/` folder, including `downloads/`, to your static host. The installer is a generated file and is excluded from Git.

If you host the signed installer separately, set `downloadUrl` in `js/release.js` to its HTTPS URL and set the release version. The site displays an unavailable message while the release URL is empty.

Review `privacy.html` for your hosting and support setup before publication. The Contact page points to the in-app Feedback tool until a public support address is available.
