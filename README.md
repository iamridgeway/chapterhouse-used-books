# Chapter House Books: used books

The public used-books catalog for Chapter House Books, served by GitHub Pages.

- `index.html`, `app.js`: the page. Styled to match chapterhousenc.com.
- `data/catalog.json`: written by Colophon (`Catalog.js`) every 15 minutes. Don't edit it by hand; the next publish replaces it.
- Requests go to the store's Google Form. Its address and entry ids are in `CONFIG` at the top of `app.js`.
- Want list (2026-12-23): the "Looking for something we don't have?" box posts to the same form with Book SKU `WANT`; a stop link from Colophon's emails (`#stop=CODE&e=EMAIL`) posts `STOP`. `#b=U123` opens a book. Set `wantOn: false` in `CONFIG` to hide the box.
