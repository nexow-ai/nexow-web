/**
 * The 3D layer of the feature tour (src/components/pages/FeaturesPage.astro). It is imported
 * lazily from that page only, so three.js ships nowhere else.
 *
 * A cinematic coverflow: the current feature is a big curved screen in front, its neighbours fan
 * out in depth on both sides, everything reflects on a glossy floor under a starfield and the
 * chapter's light. The window's scroll position is the only state: wheel, touch, drag, the
 * timeline, the arrows and ←/→ all move the window, and the scene follows. Each card's step
 * buttons become pins tracked on the screen, and seek its clip once one is recorded. Throws when
 * WebGL is unavailable, which leaves the page as a plain list.
 */
import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Color,
  DoubleSide,
  Group,
  Mesh,
  MeshBasicMaterial,
  PerspectiveCamera,
  PlaneGeometry,
  Points,
  PointsMaterial,
  SRGBColorSpace,
  Scene,
  Sprite,
  SpriteMaterial,
  Vector3,
  VideoTexture,
  WebGLRenderer,
  type Texture,
} from 'three';

/** Every screen shares one shape, whatever its media. */
const ASPECT = 2;
const W = 4.6;
const H = W / ASPECT;
/** How far the screen's edges curve toward the viewer. */
const BEND = 0.3;
const TEX_W = 1024;
const TEX_H = TEX_W / ASPECT;
/** Coverflow layout: centre → first neighbour, then the stacked sides. */
const GAP_CENTER = W * 0.82;
const GAP_SIDE = W * 0.22;
const SIDE_ANGLE = 1.05;
const SIDE_DEPTH = 1.9;
const SIDE_SCALE = 0.8;
const FLOOR_GAP = 0.06;
/** Textures live only within this many cards of the current one. */
const KEEP = 4;
const AUTO_STEP_MS = 4000;
const INTRO_MS = 1800;
const STARS = 900;

/** Where the full source image sits on the screen texture, in texture pixels. */
type Rect = [x: number, y: number, w: number, h: number];

interface Card {
  item: HTMLElement;
  card: HTMLElement;
  steps: HTMLButtonElement[];
  group: Group;
  mesh: Mesh;
  mat: MeshBasicMaterial;
  reflMat: MeshBasicMaterial;
  video: HTMLVideoElement | null;
  accent: string;
  chapter: string;
  tex?: Texture;
  rect: Rect;
  loading: boolean;
  /** Its image failed to load: it gets a title card instead. */
  failed: boolean;
}

export function mountTour(root: HTMLElement): () => void {
  const canvas = root.querySelector<HTMLCanvasElement>('[data-tour-canvas]')!;
  const stage = canvas.parentElement!;
  const chips = [...root.querySelectorAll<HTMLElement>('[data-tour-chip]')];
  const prev = root.querySelector<HTMLButtonElement>('[data-tour-prev]');
  const next = root.querySelector<HTMLButtonElement>('[data-tour-next]');
  const count = root.querySelector<HTMLElement>('[data-tour-count]');
  const items = [...root.querySelectorAll<HTMLElement>('[data-tour-item]')];
  const n = items.length;

  const renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  root.setAttribute('data-3d', '');
  root.setAttribute('data-ink', ''); // dark in either theme: the site chrome reads it (ChromeTone)

  const scene = new Scene();
  const camera = new PerspectiveCamera(34, 1, 0.1, 120);
  let disposed = false;
  const owned: { dispose(): void }[] = [];
  const own = <T extends { dispose(): void }>(x: T) => (owned.push(x), x);

  /* ---- Shared pieces ---- */
  const screen = own(new PlaneGeometry(W, H, 48, 1));
  const pos = screen.attributes.position;
  for (let i = 0; i < pos.count; i++) pos.setZ(i, bendZ(pos.getX(i)));
  pos.needsUpdate = true;
  const roundMask = own(maskTexture(false));
  const fadeMask = own(maskTexture(true));
  const glowTex = own(radialTexture());

  const glow = new Sprite(
    own(new SpriteMaterial({ map: glowTex, color: 0xffffff, blending: AdditiveBlending, transparent: true, depthWrite: false, opacity: 0.55 })),
  );
  glow.scale.set(W * 2.6, H * 3.2, 1);
  glow.position.set(0, 0, -1.6);
  const haze = new Sprite(
    own(new SpriteMaterial({ map: glowTex, color: 0xffffff, blending: AdditiveBlending, transparent: true, depthWrite: false, opacity: 0.35 })),
  );
  haze.scale.set(W * 5, 0.9, 1);
  haze.position.set(0, -H / 2 - FLOOR_GAP / 2, -1.2);
  scene.add(glow, haze);

  const starGeo = own(new BufferGeometry());
  const starPos = new Float32Array(STARS * 3);
  for (let i = 0; i < STARS; i++) {
    starPos[i * 3] = (Math.random() - 0.5) * 52;
    starPos[i * 3 + 1] = Math.random() * 24 - 9;
    starPos[i * 3 + 2] = -Math.random() * 40 + 2;
  }
  starGeo.setAttribute('position', new BufferAttribute(starPos, 3));
  const starMat = own(
    new PointsMaterial({ size: 0.05, color: 0xffffff, transparent: true, opacity: 0.75, depthWrite: false, blending: AdditiveBlending }),
  );
  const stars = new Points(starGeo, starMat);
  scene.add(stars);

  const deck = new Group();
  scene.add(deck);

  /* ---- Cards ---- */
  const cards: Card[] = items.map((item) => {
    const accent = getComputedStyle(item).getPropertyValue('--color-brand-500').trim() || '#ff4d14';
    const mat = own(new MeshBasicMaterial({ color: 0x14151b, alphaMap: roundMask, transparent: true }));
    const reflMat = own(
      new MeshBasicMaterial({ color: 0x14151b, alphaMap: fadeMask, transparent: true, side: DoubleSide, depthWrite: false }),
    );
    const mesh = new Mesh(screen, mat);
    const refl = new Mesh(screen, reflMat);
    refl.scale.y = -1;
    refl.position.y = -H - FLOOR_GAP;
    const group = new Group();
    group.add(mesh, refl);
    deck.add(group);
    return {
      item,
      card: item.querySelector<HTMLElement>('.tour-card')!,
      steps: [...item.querySelectorAll<HTMLButtonElement>('button[data-step]')],
      group,
      mesh,
      mat,
      reflMat,
      video: item.querySelector('video'),
      accent,
      chapter: item.dataset.chapter ?? '',
      rect: [0, 0, TEX_W, TEX_H],
      loading: false,
      failed: false,
    };
  });

  const useTexture = (c: Card, tex: Texture, rect: Rect) => {
    c.loading = false;
    if (disposed) return void tex.dispose();
    tex.colorSpace = SRGBColorSpace;
    tex.anisotropy = renderer.capabilities.getMaxAnisotropy();
    c.tex?.dispose();
    c.tex = tex;
    c.rect = rect;
    for (const m of [c.mat, c.reflMat]) {
      m.map = tex;
      m.color.set(0xffffff);
      m.needsUpdate = true;
    }
  };
  const dropTexture = (c: Card) => {
    if (!c.tex || c.video) return;
    c.tex.dispose();
    c.tex = undefined;
    for (const m of [c.mat, c.reflMat]) {
      m.map = null;
      m.color.set(0x14151b);
      m.needsUpdate = true;
    }
  };
  let fontsReady = false;
  void document.fonts.ready.then(() => (fontsReady = true));
  const load = (c: Card) => {
    if (c.tex || c.loading) return;
    if (c.video) {
      // Fill the screen with the clip, cropping whichever side overflows.
      const tex = new VideoTexture(c.video);
      const va = (c.video.videoWidth || c.video.width || 16) / (c.video.videoHeight || c.video.height || 9);
      let rect: Rect = [0, 0, TEX_W, TEX_H];
      if (va > ASPECT) {
        tex.repeat.x = ASPECT / va;
        tex.offset.x = (1 - tex.repeat.x) / 2;
        rect = [-(tex.offset.x / tex.repeat.x) * TEX_W, 0, TEX_W / tex.repeat.x, TEX_H];
      } else {
        tex.repeat.y = va / ASPECT;
        tex.offset.y = (1 - tex.repeat.y) / 2;
        rect = [0, -(tex.offset.y / tex.repeat.y) * TEX_H, TEX_W, TEX_H / tex.repeat.y];
      }
      return useTexture(c, tex, rect);
    }
    const src = c.failed ? null : c.item.querySelector('img');
    if (!src && !fontsReady) return; // the title card waits for the display font
    c.loading = true;
    if (!src) {
      const { canvas: cv, rect } = compose(c, null);
      return useTexture(c, new CanvasTexture(cv), rect);
    }
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => {
      const { canvas: cv, rect } = compose(c, img);
      useTexture(c, new CanvasTexture(cv), rect);
    };
    img.onerror = () => {
      c.failed = true;
      c.loading = false;
    };
    img.src = src.currentSrc || src.src;
  };

  /* ---- Scroll is the state ---- */
  let stepPx = 1;
  const progress = () => Math.min(n - 1, Math.max(0, -root.getBoundingClientRect().top / stepPx));
  const go = (i: number, smooth = true) =>
    window.scrollTo({
      top: root.getBoundingClientRect().top + window.scrollY + Math.min(n - 1, Math.max(0, i)) * stepPx,
      behavior: smooth ? 'smooth' : 'instant',
    });

  /* ---- Active card, steps and theme ---- */
  let active = -1;
  let stepIdx = 0;
  let auto = 0;
  const stopAuto = () => {
    window.clearInterval(auto);
    auto = 0;
  };
  /** A clip whose steps all carry a timestamp: its pins follow playback instead of a timer. */
  const timed = (c: Card) => Boolean(c.video) && c.steps.length > 0 && c.steps.every((b) => b.dataset.t);
  const pressStep = (k: number, seek = true) => {
    const c = cards[active];
    if (!c?.steps.length) return;
    stepIdx = (k + c.steps.length) % c.steps.length;
    const btn = c.steps[stepIdx];
    c.card.dataset.activeStep = String(stepIdx);
    c.steps.forEach((b) => b.setAttribute('aria-pressed', String(b === btn)));
    const t = Number(btn.dataset.t);
    if (seek && c.video && btn.dataset.t && Number.isFinite(t)) c.video.currentTime = t;
  };
  const accentNow = new Color();
  const accentTo = new Color();
  const activate = (i: number) => {
    active = i;
    const c = cards[i];
    items.forEach((el, j) => el.toggleAttribute('data-active', j === i));
    if (c.item.dataset.accent) root.dataset.accent = c.item.dataset.accent;
    accentTo.set(c.accent);
    for (const chip of chips) {
      if (chip.dataset.chapter === c.chapter) chip.setAttribute('aria-current', 'true');
      else chip.removeAttribute('aria-current');
    }
    if (prev) prev.disabled = i === 0;
    if (next) next.disabled = i === n - 1;
    if (count) count.textContent = String(i + 1).padStart(2, '0');
    cards.forEach((o, j) => {
      if (!o.video) return;
      if (j === i) void o.video.play().catch(() => {});
      else o.video.pause();
    });
    stopAuto();
    pressStep(0);
    if (!timed(c)) auto = window.setInterval(() => pressStep(stepIdx + 1), AUTO_STEP_MS);
  };

  /* ---- Layout of one card, `d` places from the centre ---- */
  const place = (c: Card, d: number, intro: number) => {
    const a = Math.min(Math.abs(d), 1);
    const rest = Math.max(Math.abs(d) - 1, 0);
    const s = Math.sign(d);
    const scale = 1 - (1 - SIDE_SCALE) * a;
    const fly = (1 - intro) * (9 + Math.abs(d) * 1.5);
    c.group.position.set(s * (GAP_CENTER * a + GAP_SIDE * rest), -(H / 2) * (1 - scale), -SIDE_DEPTH * a - 0.35 * rest - fly);
    c.group.rotation.y = -s * SIDE_ANGLE * a;
    c.group.scale.setScalar(scale);
    const o = Math.max(0, 1 - 0.12 * a - 0.17 * rest) * intro;
    c.group.visible = o > 0.01 && Math.abs(d) < 7;
    c.mat.opacity = o;
    c.reflMat.opacity = o;
  };

  /* ---- Pins: the active card's steps, tracked on its screen ---- */
  const v3 = new Vector3();
  let w = 1;
  let h = 1;
  const placePins = (c: Card) => {
    scene.updateMatrixWorld();
    for (const btn of c.steps) {
      const [u, v] = (btn.dataset.at ?? '50,50').split(',').map((x) => Number(x) / 100);
      const cu = Math.min(0.95, Math.max(0.05, (c.rect[0] + u * c.rect[2]) / TEX_W));
      const cv = Math.min(0.92, Math.max(0.08, (c.rect[1] + v * c.rect[3]) / TEX_H));
      const x = (cu - 0.5) * W;
      v3.set(x, (0.5 - cv) * H, bendZ(x)).applyMatrix4(c.mesh.matrixWorld).project(camera);
      const px = ((v3.x + 1) / 2) * w;
      btn.style.transform = `translate3d(${px}px, ${((1 - v3.y) / 2) * h}px, 0)`;
      btn.toggleAttribute('data-flip', px > w * 0.6);
    }
  };

  /* ---- Render loop (only while the tour is on screen) ---- */
  let current = 0;
  let raf = 0;
  let started = 0;
  const pointer = { x: 0, y: 0, sx: 0, sy: 0 };
  let baseY = 0;
  const frame = (now: number) => {
    raf = requestAnimationFrame(frame);
    if (!started) started = now;
    const intro = easeOut(Math.min(1, (now - started) / INTRO_MS));
    const target = progress();
    const i = Math.round(target);
    if (i !== active) activate(i);
    const scrolled = target > 0.25;
    root.toggleAttribute('data-scrolled', scrolled);
    // The site header stays for the intro; once the tour is under way and fills the screen, its own
    // minimal bar takes over.
    const r = root.getBoundingClientRect();
    root.toggleAttribute('data-immersive', scrolled && r.top <= 1 && r.bottom >= window.innerHeight - 1);

    current += (target - current) * 0.09;
    if (Math.abs(target - current) < 0.0005) current = target;
    for (const [j, c] of cards.entries()) {
      const d = j - current;
      if (Math.abs(d) <= KEEP) load(c);
      else if (Math.abs(d) > KEEP + 3) dropTexture(c);
      place(c, d, intro);
    }
    for (const chip of chips) {
      const start = Number(chip.dataset.index);
      const len = Number(chip.dataset.count);
      chip.style.setProperty('--fill', String(Math.min(1, Math.max(0, (current - start + 1) / len))));
    }

    // The chapter's light, the stars drifting past, and a little parallax under the pointer.
    accentNow.lerp(accentTo, 0.05);
    (glow.material as SpriteMaterial).color.copy(accentNow);
    (haze.material as SpriteMaterial).color.copy(accentNow);
    starMat.color.copy(accentNow).lerp(new Color(0xffffff), 0.55);
    stars.position.x = -current * 0.9;
    stars.rotation.y = now * 0.000012;
    pointer.sx += (pointer.x - pointer.sx) * 0.05;
    pointer.sy += (pointer.y - pointer.sy) * 0.05;
    camera.position.x = pointer.sx * 0.35;
    camera.position.y = baseY + 0.25 - pointer.sy * 0.2;
    camera.lookAt(0, baseY, 0);

    const c = cards[active];
    if (c && timed(c)) {
      // The step on screen is the latest one the clip has reached.
      const at = c.video!.currentTime;
      let k = 0;
      c.steps.forEach((b, j) => Number(b.dataset.t) <= at + 0.05 && (k = j));
      if (k !== stepIdx) pressStep(k, false);
    }
    const settled = intro > 0.98 && Math.abs(target - current) < 0.03 && Boolean(c?.tex);
    root.toggleAttribute('data-settled', settled);
    if (settled) placePins(c);
    renderer.render(scene, camera);
  };

  const resize = () => {
    w = stage.clientWidth || 1;
    h = stage.clientHeight || 1;
    stepPx = items[0]?.offsetHeight || window.innerHeight * 0.6;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    const narrow = camera.aspect < 0.9;
    const tan = Math.tan((camera.fov * Math.PI) / 360);
    // The free band between the lowest title and the highest caption, measured, since both wrap
    // differently per device and language (cards are fixed to the viewport, the intro to the stage).
    const edge = (sel: string, end: boolean) =>
      [...root.querySelectorAll<HTMLElement>(sel)].map((e) => e.offsetTop + (end ? e.offsetHeight : 0));
    const top = Math.max(0, ...edge('.tour-intro, .tour-card__head', true)) + 12;
    const bottom = Math.min(h, ...edge('.tour-card__foot', false)) - 12;
    // The front screen takes ~56% of the width (90% on a phone), at most ~46% of the height, and
    // fits the band; it sits in the band's middle.
    const px = Math.max(h * 0.2, Math.min(((narrow ? 0.9 : 0.56) * w) / ASPECT, 0.46 * h, bottom - top));
    const dist = (H * h) / (px * 2 * tan);
    baseY = (((top + bottom) / 2 - h / 2) / h) * 2 * dist * tan;
    camera.position.set(0, baseY + 0.25, dist);
    camera.updateProjectionMatrix();
  };
  resize();
  current = progress();

  const ro = new ResizeObserver(resize);
  ro.observe(stage);
  void document.fonts.ready.then(resize); // the titles' wrap, and so the band, settles with the font
  const io = new IntersectionObserver(([e]) => {
    cancelAnimationFrame(raf);
    raf = 0;
    if (e.isIntersecting) raf = requestAnimationFrame(frame);
    else cards[active]?.video?.pause();
  });
  io.observe(root);

  /* ---- Input: everything becomes a scroll ---- */
  let dragX: number | null = null;
  const onDown = (e: PointerEvent) => {
    if (e.button !== 0) return;
    dragX = e.clientX;
    canvas.setPointerCapture(e.pointerId);
    root.setAttribute('data-dragging', '');
  };
  const onMove = (e: PointerEvent) => {
    pointer.x = (e.clientX / w) * 2 - 1;
    pointer.y = (e.clientY / h) * 2 - 1;
    if (dragX === null) return;
    const dx = e.clientX - dragX;
    dragX = e.clientX;
    window.scrollBy({ top: (-dx / (w * 0.3)) * stepPx, behavior: 'instant' });
  };
  const onUp = (e: PointerEvent) => {
    if (dragX === null) return;
    dragX = null;
    root.removeAttribute('data-dragging');
    if (e.type === 'pointerup') go(Math.round(progress()));
  };
  const onKey = (e: KeyboardEvent) => {
    const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    if (!d || e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return;
    if ((e.target as Element | null)?.closest?.('input, textarea, select, [contenteditable]')) return;
    const r = root.getBoundingClientRect();
    if (r.top > 1 || r.bottom < window.innerHeight - 1) return; // only while the tour fills the screen
    e.preventDefault();
    go(Math.round(progress()) + d);
  };
  const onClick = (e: MouseEvent) => {
    const el = e.target as Element;
    const chip = el.closest<HTMLElement>('[data-tour-chip]');
    if (chip) {
      e.preventDefault();
      go(Number(chip.dataset.index));
      history.replaceState(null, '', chip.getAttribute('href'));
    } else if (el.closest('[data-tour-prev]')) go(active - 1);
    else if (el.closest('[data-tour-next]')) go(active + 1);
  };
  // Pointing at or focusing a pin takes over from the auto-advance.
  const onStep = (e: Event) => {
    const btn = (e.target as Element).closest<HTMLButtonElement>('button[data-step]');
    if (!btn || !cards[active]?.steps.includes(btn)) return;
    stopAuto();
    pressStep(Number(btn.dataset.step));
  };

  canvas.addEventListener('pointerdown', onDown);
  window.addEventListener('pointermove', onMove);
  canvas.addEventListener('pointerup', onUp);
  canvas.addEventListener('pointercancel', onUp);
  window.addEventListener('keydown', onKey);
  root.addEventListener('click', onClick);
  root.addEventListener('click', onStep);
  root.addEventListener('pointerover', onStep);
  root.addEventListener('focusin', onStep);

  // The layout just turned into a scroll track: land on the chapter the URL names.
  const hashed = chips.find((chip) => chip.getAttribute('href') === location.hash);
  if (hashed) go(Number(hashed.dataset.index), false);

  return () => {
    disposed = true;
    cancelAnimationFrame(raf);
    stopAuto();
    ro.disconnect();
    io.disconnect();
    canvas.removeEventListener('pointerdown', onDown);
    window.removeEventListener('pointermove', onMove);
    canvas.removeEventListener('pointerup', onUp);
    canvas.removeEventListener('pointercancel', onUp);
    window.removeEventListener('keydown', onKey);
    root.removeEventListener('click', onClick);
    root.removeEventListener('click', onStep);
    root.removeEventListener('pointerover', onStep);
    root.removeEventListener('focusin', onStep);
    for (const c of cards) {
      c.video?.pause();
      c.tex?.dispose();
      for (const b of c.steps) b.style.transform = '';
    }
    for (const x of owned) x.dispose();
    renderer.dispose();
    for (const el of items) el.removeAttribute('data-active');
    for (const a of ['data-3d', 'data-ink', 'data-scrolled', 'data-immersive', 'data-settled', 'data-dragging']) root.removeAttribute(a);
  };
}

/** The screen's curve: edges come toward the viewer. */
function bendZ(x: number): number {
  return BEND * ((2 * x) / W) ** 2;
}

function easeOut(t: number): number {
  return 1 - (1 - t) ** 3;
}

/** Rounded-screen alpha (read from the green channel); `fade` dims it toward one edge for the reflection. */
function maskTexture(fade: boolean): CanvasTexture {
  const cv = document.createElement('canvas');
  cv.width = 256;
  cv.height = 128;
  const g = cv.getContext('2d')!;
  g.fillStyle = '#000';
  g.fillRect(0, 0, 256, 128);
  if (fade) {
    // The mirrored mesh shows the canvas's bottom edge at the floor line.
    const grad = g.createLinearGradient(0, 0, 0, 128);
    grad.addColorStop(0, '#000');
    grad.addColorStop(1, '#4a4a4a');
    g.fillStyle = grad;
  } else g.fillStyle = '#fff';
  g.beginPath();
  g.roundRect(0, 0, 256, 128, 9);
  g.fill();
  return new CanvasTexture(cv);
}

function radialTexture(): CanvasTexture {
  const cv = document.createElement('canvas');
  cv.width = cv.height = 128;
  const g = cv.getContext('2d')!;
  const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.4, 'rgba(255,255,255,0.35)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  return new CanvasTexture(cv);
}

/**
 * One screen's picture. Wide shots fill it; square widgets and phone shots sit on a backdrop in
 * the chapter's colour; features with no media yet get their icon and title, designed rather than
 * left blank. Returns where the full source landed, so the step pins can follow it.
 */
function compose(c: Card, img: HTMLImageElement | null): { canvas: HTMLCanvasElement; rect: Rect } {
  const cv = document.createElement('canvas');
  cv.width = TEX_W;
  cv.height = TEX_H;
  const g = cv.getContext('2d')!;
  g.fillStyle = '#090a10';
  g.fillRect(0, 0, TEX_W, TEX_H);
  const wash = g.createRadialGradient(TEX_W * 0.7, TEX_H * 0.2, 0, TEX_W * 0.7, TEX_H * 0.2, TEX_W * 0.8);
  wash.addColorStop(0, withAlpha(c.accent, 0.45));
  wash.addColorStop(1, withAlpha(c.accent, 0));
  g.fillStyle = wash;
  g.fillRect(0, 0, TEX_W, TEX_H);
  let rect: Rect = [0, 0, TEX_W, TEX_H];

  if (img) {
    const a = img.naturalWidth / img.naturalHeight;
    if (a >= 1.45) {
      const s = Math.max(TEX_W / img.naturalWidth, TEX_H / img.naturalHeight);
      rect = [(TEX_W - img.naturalWidth * s) / 2, (TEX_H - img.naturalHeight * s) / 2, img.naturalWidth * s, img.naturalHeight * s];
      g.drawImage(img, ...rect);
    } else {
      dots(g);
      const phone = a < 0.75;
      const s = Math.min((TEX_H * (phone ? 0.86 : 0.8)) / img.naturalHeight, (TEX_W * 0.62) / img.naturalWidth);
      const dw = img.naturalWidth * s;
      const dh = img.naturalHeight * s;
      rect = [(TEX_W - dw) / 2, (TEX_H - dh) / 2, dw, dh];
      g.save();
      g.shadowColor = 'rgba(0,0,0,0.6)';
      g.shadowBlur = 48;
      g.shadowOffsetY = 16;
      g.fillStyle = '#0d0e13';
      g.beginPath();
      if (phone) g.roundRect(rect[0] - 9, rect[1] - 9, dw + 18, dh + 18, 30);
      else g.roundRect(rect[0], rect[1], dw, dh, 14);
      g.fill();
      g.restore();
      g.save();
      g.beginPath();
      g.roundRect(rect[0], rect[1], dw, dh, phone ? 22 : 14);
      g.clip();
      g.drawImage(img, ...rect);
      g.restore();
      if (phone) {
        g.strokeStyle = 'rgba(255,255,255,0.16)';
        g.lineWidth = 2;
        g.beginPath();
        g.roundRect(rect[0] - 9, rect[1] - 9, dw + 18, dh + 18, 30);
        g.stroke();
      }
    }
  } else {
    dots(g);
    const path = c.item.dataset.icon;
    if (path) {
      g.save();
      g.translate(TEX_W * 0.09, TEX_H * 0.24);
      g.scale(11, 11);
      g.lineWidth = 1.4;
      g.lineCap = g.lineJoin = 'round';
      g.strokeStyle = '#fff';
      g.shadowColor = c.accent;
      g.shadowBlur = 24;
      g.stroke(new Path2D(path));
      g.restore();
    }
    const x = TEX_W * 0.42;
    g.fillStyle = '#fff';
    g.font = '600 52px "Space Grotesk Variable", sans-serif';
    const y = wrap(g, c.card.querySelector('h3')?.textContent?.trim() ?? '', x, TEX_H * 0.32, TEX_W * 0.52, 58);
    g.fillStyle = 'rgba(255,255,255,0.72)';
    g.font = '400 24px "Inter Variable", sans-serif';
    wrap(g, c.card.querySelector('.tour-card__body')?.textContent?.trim() ?? '', x, y + 22, TEX_W * 0.52, 34);
  }

  // A hairline edge, lit by the chapter.
  g.strokeStyle = withAlpha(c.accent, 0.55);
  g.lineWidth = 3;
  g.beginPath();
  g.roundRect(1.5, 1.5, TEX_W - 3, TEX_H - 3, 18);
  g.stroke();
  return { canvas: cv, rect };
}

function dots(g: CanvasRenderingContext2D) {
  g.fillStyle = 'rgba(255,255,255,0.06)';
  for (let y = 16; y < TEX_H; y += 24) for (let x = 16; x < TEX_W; x += 24) g.fillRect(x, y, 2, 2);
}

/** `#rrggbb` (what the accent tokens resolve to) with an alpha. */
function withAlpha(hex: string, a: number): string {
  const m = /^#?([\da-f]{2})([\da-f]{2})([\da-f]{2})/i.exec(hex);
  if (!m) return `rgba(255,77,20,${a})`;
  return `rgba(${parseInt(m[1], 16)},${parseInt(m[2], 16)},${parseInt(m[3], 16)},${a})`;
}

/** Draws `text` word-wrapped to `maxW`; returns the baseline after the last line. */
function wrap(g: CanvasRenderingContext2D, text: string, x: number, y: number, maxW: number, lh: number): number {
  let line = '';
  for (const word of text.split(/\s+/)) {
    const test = line ? `${line} ${word}` : word;
    if (line && g.measureText(test).width > maxW) {
      g.fillText(line, x, y);
      y += lh;
      line = word;
    } else line = test;
  }
  g.fillText(line, x, y);
  return y + lh;
}
