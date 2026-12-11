// /lab client script. everything here stays in the browser: no fetch, no storage, no beacons.
// works without it too (plain images, css hover stacking, normal links).

type Win = { id: string; title: string; el: HTMLElement; img: HTMLImageElement | null; c: HTMLCanvasElement | null };

const desk = document.getElementById("desk");
if (desk) init(desk);

function init(desk: HTMLElement) {
  desk.classList.add("js");
  const reduce = matchMedia("(prefers-reduced-motion: reduce)");
  const coarse = matchMedia("(pointer: coarse)").matches;

  const wins: Win[] = [...desk.querySelectorAll<HTMLElement>(".win")].map((el) => {
    const img = el.querySelector<HTMLImageElement>(".feed img");
    let c: HTMLCanvasElement | null = null;
    if (img) {
      c = document.createElement("canvas");
      c.setAttribute("aria-hidden", "true");
      img.after(c);
    }
    return { id: el.dataset.w!, title: el.dataset.t!, el, img, c };
  });
  const navLinks = [...document.querySelectorAll<HTMLAnchorElement>("#labnav a[data-w]")];

  // ---- subject log ----
  const logEl = document.getElementById("log")!;
  const dwellEl = document.getElementById("dwell")!;
  const ts = () => new Date().toLocaleTimeString("en-US", { timeZone: "America/New_York", hour12: false });
  function log(text: string, hi?: string) {
    const li = document.createElement("li");
    li.append(ts() + "  " + text);
    if (hi) {
      const s = document.createElement("span");
      s.textContent = hi;
      li.append(" ", s);
    }
    logEl.append(li);
    while (logEl.children.length > 11) logEl.firstElementChild!.remove();
  }
  log("subject entered frame");
  log("origin: unknown · device: " + (coarse ? "touch" : "mouse"));
  log("classifying subject...", "visitor 0.62");

  let since = performance.now();
  const secs = () => ((performance.now() - since) / 1000).toFixed(1) + "s";
  setInterval(() => (dwellEl.textContent = secs()), 100);

  let idle: number | undefined;
  addEventListener("pointermove", () => {
    clearTimeout(idle);
    idle = window.setTimeout(() => log("subject idle — still watching"), 6000);
  }, { passive: true });
  let st: number | undefined;
  addEventListener("scroll", () => {
    clearTimeout(st);
    st = window.setTimeout(() => log("subject scrolled to " + Math.round(scrollY) + "px"), 400);
  }, { passive: true });
  document.addEventListener("visibilitychange", () =>
    log(document.hidden ? "subject looked away" : "subject returned"),
  );

  // ---- rendering ----
  function render(w: Win, sharp: boolean) {
    const { img, c } = w;
    if (!img || !c || !img.complete || !img.naturalWidth) return;
    const s = sharp ? 1 : 0.2;
    c.width = Math.max(1, Math.round(img.naturalWidth * s));
    c.height = Math.max(1, Math.round(img.naturalHeight * s));
    const x = c.getContext("2d")!;
    x.imageSmoothingEnabled = true;
    x.drawImage(img, 0, 0, c.width, c.height);
  }

  // slices the canvas sideways by drawing it onto itself. no getImageData, so it also
  // works where canvas readback is blocked (tor browser).
  function glitch(w: Win) {
    const c = w.c;
    if (!c || reduce.matches) return;
    const x = c.getContext("2d")!;
    let n = 0;
    const iv = setInterval(() => {
      const cw = c.width, ch = c.height;
      for (let k = 0; k < 5; k++) {
        const y = (Math.random() * ch) | 0;
        const h = Math.min(((Math.random() * 14 + 3) * (ch / 220)) | 0 || 1, ch - y);
        if (h < 1) continue;
        const dx = ((Math.random() - 0.5) * 50 * (cw / 440)) | 0;
        x.drawImage(c, 0, y, cw, h, dx, y, cw, h);
      }
      if (++n > 6) {
        clearInterval(iv);
        render(w, true);
      }
    }, 40);
  }

  // ---- focus ----
  let z = 10;
  let focus: Win | null = null;
  function setF(w: Win) {
    if (focus === w) return;
    if (focus) log("subject left " + focus.title + " after", secs());
    since = performance.now();
    log("subject focused", "win." + w.id + " / " + w.title);
    focus = w;
    w.el.style.zIndex = String(++z);
    for (const o of wins) {
      o.el.classList.toggle("focus", o === w);
      render(o, o === w);
    }
    for (const a of navLinks) a.classList.toggle("on", a.dataset.w === w.id);
    glitch(w);
  }

  for (const w of wins) {
    w.img?.addEventListener("load", () => render(w, w === focus));
    w.el.addEventListener("mouseenter", () => setF(w));
    w.el.addEventListener("focus", () => setF(w));
    // touch: first tap focuses the window, second tap follows the link
    let wasFocused = false;
    let type = "mouse";
    w.el.addEventListener("pointerdown", (e) => {
      wasFocused = focus === w;
      type = e.pointerType;
    });
    w.el.addEventListener("click", (e) => {
      if (type !== "mouse" && !wasFocused) {
        e.preventDefault();
        setF(w);
        return;
      }
      setF(w);
      const href = w.el.getAttribute("href");
      if (href && plainClick(e)) {
        e.preventDefault();
        openPage(href, w.title);
      }
    });
  }
  for (const a of navLinks) {
    const w = wins.find((o) => o.id === a.dataset.w);
    if (!w) continue;
    a.addEventListener("mouseenter", () => setF(w));
    a.addEventListener("focus", () => setF(w));
  }

  for (const a of document.querySelectorAll<HTMLAnchorElement>("#labnav a[data-open]")) {
    a.addEventListener("click", (e) => {
      if (!plainClick(e)) return;
      e.preventDefault();
      openPage(a.getAttribute("href")!, a.dataset.t ?? a.textContent!.trim());
    });
  }

  if (wins.length) setF(wins[0]);

  // ---- page windows: the real pages, opened on the desk in a same-origin frame ----
  const host = desk.parentElement!;
  const narrowQ = matchMedia("(max-width: 899px)");
  // full apps leave the desk instead of opening in a window
  const LEAVE = /^\/(play|daily|dither|d|x)(\/|$)/;
  // what the framed page hides: its own chrome
  const EMBED_CSS = `.topbar,footer.footer,nav.back{display:none!important}main{padding-bottom:3rem}`;
  type Page = { el: HTMLElement; frame: HTMLIFrameElement; titleEl: HTMLElement; ext: HTMLAnchorElement; back: HTMLButtonElement; path: string; hist: string[] };
  const pages: Page[] = [];
  let pz = 1000;
  let opened = 0;

  function plainClick(e: MouseEvent) {
    return e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey;
  }
  const pathOf = (u: string) => {
    const x = new URL(u, location.href);
    return x.pathname.replace(/(.)\/$/, "$1") + x.search + x.hash;
  };
  function lockScroll() {
    document.documentElement.classList.toggle("lab-lock", narrowQ.matches && pages.length > 0);
  }
  function raise(p: Page) {
    p.el.style.zIndex = String(++pz);
    for (const o of pages) o.el.classList.toggle("top", o === p);
    syncUrl();
  }
  const topPage = () => pages.reduce<Page | null>((a, b) => (!a || +b.el.style.zIndex > +a.el.style.zIndex ? b : a), null);
  // the address bar follows the front window (?open=/blog/post), so it can be copied and shared as-is
  const openParam = (path: string) => "?open=" + encodeURIComponent(path).replace(/%2F/gi, "/");
  function syncUrl() {
    const top = topPage();
    const u = new URL(location.href);
    u.searchParams.delete("open");
    const rest = u.searchParams.toString();
    const q = top ? openParam(top.path) + (rest ? "&" + rest : "") : rest ? "?" + rest : "";
    history.replaceState(history.state, "", u.pathname + q + u.hash);
  }

  function openPage(href: string, title: string) {
    const path = pathOf(href);
    if (LEAVE.test(path)) return void (location.href = href);
    const existing = pages.find((p) => p.path === path);
    if (existing) return raise(existing);

    const id = String(100 + ++opened).padStart(3, "0");
    const el = document.createElement("section");
    el.className = "pwin";
    el.setAttribute("role", "dialog");
    el.setAttribute("aria-label", title);
    el.innerHTML =
      '<header class="pbar"><span class="pl"><button type="button" class="pb" aria-label="back" hidden>←</button>' +
      '<span class="pid"></span><span class="pt"></span></span>' +
      '<span class="pr"><a class="pb" target="_top" title="open full page">↗</a>' +
      '<button type="button" class="pb px" aria-label="close">×</button></span></header>' +
      '<iframe loading="eager"></iframe>';
    const frame = el.querySelector("iframe")!;
    const p: Page = {
      el,
      frame,
      titleEl: el.querySelector(".pt")!,
      ext: el.querySelector("a.pb")!,
      back: el.querySelector("button.pb")!,
      path,
      hist: [],
    };
    el.querySelector(".pid")!.textContent = "(win." + id + ")";
    p.titleEl.textContent = title;
    p.ext.href = path;
    frame.title = title;
    frame.src = path;

    // cascade, starting where the reader currently is
    const k = (opened - 1) % 4;
    const hostTop = host.getBoundingClientRect().top + scrollY;
    el.style.left = k * 28 + "px";
    el.style.top = Math.max(0, scrollY - hostTop + 24) + k * 28 + "px";

    el.querySelector(".px")!.addEventListener("click", () => closePage(p));
    p.back.addEventListener("click", () => {
      const prev = p.hist.pop();
      if (prev) go(p, prev, false);
    });
    el.addEventListener("pointerdown", () => raise(p));
    frame.addEventListener("load", () => adopt(p));
    drag(p);

    host.append(el);
    pages.push(p);
    raise(p);
    lockScroll();
    log("subject opened", path);
    el.querySelector<HTMLElement>(".px")!.focus({ preventScroll: true });
  }

  function closePage(p: Page) {
    p.el.remove();
    pages.splice(pages.indexOf(p), 1);
    lockScroll();
    log("subject closed", p.path);
    const next = topPage();
    if (next) raise(next);
    else syncUrl();
  }

  function go(p: Page, path: string, push = true) {
    if (push) p.hist.push(p.path);
    p.path = path;
    p.ext.href = path;
    p.back.hidden = p.hist.length === 0;
    syncUrl();
    // replace, so the visitor's back button isn't spent on in-window navigation
    p.frame.contentWindow?.location.replace(path);
    log("subject reading", path);
  }

  // runs on every load inside the frame: hide its chrome, route its links
  function adopt(p: Page) {
    let d: Document;
    try {
      d = p.frame.contentDocument!;
      if (!d) return;
    } catch {
      return;
    }
    const st = d.createElement("style");
    st.textContent = EMBED_CSS;
    d.head.append(st);
    const t = d.title.replace(/\s+—\s+edwrdq$/, "") || p.path;
    p.titleEl.textContent = t;
    p.frame.title = t;
    p.el.setAttribute("aria-label", t);

    d.addEventListener("pointerdown", () => raise(p));
    d.addEventListener("keydown", (e) => e.key === "Escape" && closePage(p));
    d.addEventListener("click", (e) => {
      const a = (e.target as Element | null)?.closest?.("a");
      if (!a || !a.href || !plainClick(e)) return;
      const url = new URL(a.href, d.baseURI);
      if (url.origin !== location.origin) {
        e.preventDefault();
        window.open(url.href, "_blank", "noopener");
        return;
      }
      if (a.target === "_blank") return;
      const path = pathOf(url.href);
      const here = pathOf(d.location.href);
      if (url.hash && path.split("#")[0] === here.split("#")[0]) return; // same-page anchor
      e.preventDefault();
      if (url.pathname === "/" || url.pathname.startsWith("/lab")) return closePage(p);
      if (LEAVE.test(url.pathname)) return void (location.href = url.href);
      go(p, path);
    });
  }

  function drag(p: Page) {
    const bar = p.el.querySelector<HTMLElement>(".pbar")!;
    bar.addEventListener("pointerdown", (e) => {
      if (narrowQ.matches || (e.target as Element).closest(".pb")) return;
      e.preventDefault();
      const sx = e.clientX, sy = e.clientY;
      const ox = p.el.offsetLeft, oy = p.el.offsetTop;
      p.el.classList.add("dragging");
      bar.setPointerCapture(e.pointerId);
      const move = (m: PointerEvent) => {
        p.el.style.left = ox + m.clientX - sx + "px";
        p.el.style.top = Math.max(0, oy + m.clientY - sy) + "px";
      };
      const up = () => {
        p.el.classList.remove("dragging");
        bar.removeEventListener("pointermove", move);
        bar.removeEventListener("pointerup", up);
      };
      bar.addEventListener("pointermove", move);
      bar.addEventListener("pointerup", up);
    });
  }

  addEventListener("keydown", (e) => {
    if (e.key !== "Escape" || !pages.length) return;
    closePage(pages.reduce((a, b) => (+b.el.style.zIndex > +a.el.style.zIndex ? b : a)));
  });
  narrowQ.addEventListener("change", lockScroll);

  // share links: /?open=/blog/post opens that page in a window on arrival
  const want = new URLSearchParams(location.search).get("open");
  if (want && /^\/(?!\/)/.test(want)) openPage(want, want.split("/").filter(Boolean).pop() ?? want);

  // ---- cctv clock ----
  const ck = document.getElementById("clock");
  if (ck) {
    const tick = () => (ck.textContent = ts());
    tick();
    setInterval(tick, 1000);
  }
}
