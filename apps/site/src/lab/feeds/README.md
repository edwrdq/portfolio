# feeds

the project windows on /lab. everything for them lives here:

- `windows.yml` — one entry per window (id, section, title, route, image, status, labels)
- `*.png` — the feed images. the current ones are drawn placeholders.

to swap in a real screenshot: drop it in this folder (2:1, ~880×440 is plenty, any of png/jpg/webp)
and point `image:` at it. dithered via `pnpm dither` fits the site best.

images are bundled by vite and served from the site itself, so nothing loads from another domain
(keeps the tor mirror working).
