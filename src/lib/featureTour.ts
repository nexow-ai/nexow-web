/**
 * The 3D layer of the feature tour (src/components/pages/FeaturesPage.astro). It is imported
 * lazily from that page only, so three.js ships nowhere else.
 *
 * Every feature card sits on a helix. The window's scroll position is the only state: wheel,
 * touch, drag, the chapter chips, the arrows and ←/→ all move the window, and the helix follows.
 * Each card's step buttons drive a hotspot pinned to the card in 3D, and seek its clip once one is
 * recorded. Throws when WebGL is unavailable, which leaves the page as a plain list.
 */
import {
  CanvasTexture,
  Color,
  Group,
  Mesh,
  MeshBasicMaterial,
  PerspectiveCamera,
  PlaneGeometry,
  SRGBColorSpace,
  Scene,
  TextureLoader,
  Vector3,
  VideoTexture,
  WebGLRenderer,
  type Texture,
} from 'three';

const PER_TURN = 6;
const ANGLE = (Math.PI * 2) / PER_TURN;
const RADIUS = 4.4;
const RISE = 1.1;
const MAX_W = 3.4;
const MAX_H = 2.3;
const AUTO_STEP_MS = 3800;

interface Card {
  item: HTMLElement;
  card: HTMLElement;
  steps: HTMLButtonElement[];
  group: Group;
  mesh: Mesh;
  mat: MeshBasicMaterial;
  frame: Mesh;
  frameMat: MeshBasicMaterial;
  video: HTMLVideoElement | null;
  /** The chapter's accent, read once at mount (the root's theme changes as the tour moves). */
  accent: string;
  tex?: Texture;
}

export function mountTour(root: HTMLElement): () => void {
  const canvas = root.querySelector<HTMLCanvasElement>('[data-tour-canvas]')!;
  const stage = canvas.parentElement!;
  const hotspot = root.querySelector<HTMLElement>('[data-tour-hotspot]')!;
  const chips = [...root.querySelectorAll<HTMLElement>('[data-tour-chip]')];
  const prev = root.querySelector<HTMLButtonElement>('[data-tour-prev]')!;
  const next = root.querySelector<HTMLButtonElement>('[data-tour-next]')!;
  const items = [...root.querySelectorAll<HTMLElement>('[data-tour-item]')];
  const n = items.length;

  const renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  root.setAttribute('data-3d', '');

  const scene = new Scene();
  const camera = new PerspectiveCamera(38, 1, 0.1, 100);
  const helix = new Group();
  scene.add(helix);
  const plane = new PlaneGeometry(1, 1);
  const loader = new TextureLoader();
  let disposed = false;
  let dirty = true;

  const cards: Card[] = items.map((item, i) => {
    const accent = getComputedStyle(item).getPropertyValue('--color-brand-500').trim() || '#ff4d14';
    const mat = new MeshBasicMaterial({ transparent: true });
    const frameMat = new MeshBasicMaterial({ color: new Color(accent), transparent: true });
    const mesh = new Mesh(plane, mat);
    const frame = new Mesh(plane, frameMat);
    frame.position.z = -0.01;
    mesh.visible = false;
    const group = new Group();
    group.add(frame, mesh);
    const a = i * ANGLE;
    group.position.set(Math.sin(a) * RADIUS, -i * RISE, Math.cos(a) * RADIUS);
    group.rotation.y = a;
    helix.add(group);
    return {
      item,
      card: item.querySelector<HTMLElement>('.tour-card')!,
      steps: [...item.querySelectorAll<HTMLButtonElement>('button[data-step]')],
      group,
      mesh,
      mat,
      frame,
      frameMat,
      video: item.querySelector('video'),
      accent,
    };
  });

  const useTexture = (c: Card, tex: Texture, aspect: number) => {
    if (disposed) return void tex.dispose();
    tex.colorSpace = SRGBColorSpace;
    tex.anisotropy = renderer.capabilities.getMaxAnisotropy();
    c.tex?.dispose();
    c.tex = tex;
    c.mat.map = tex;
    c.mat.needsUpdate = true;
    const w = Math.min(MAX_W, MAX_H * aspect);
    c.mesh.scale.set(w, w / aspect, 1);
    c.frame.scale.set(w + 0.06, w / aspect + 0.06, 1);
    c.mesh.visible = true;
    dirty = true;
  };

  for (const c of cards) {
    const img = c.item.querySelector('img');
    if (c.video) useTexture(c, new VideoTexture(c.video), (c.video.width || 16) / (c.video.height || 10));
    else if (img) loader.load(img.currentSrc || img.src, (tex) => useTexture(c, tex, tex.image.width / tex.image.height));
    else void document.fonts.ready.then(() => useTexture(c, titleCard(c), 1.6));
  }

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
  const pressStep = (k: number) => {
    const c = cards[active];
    if (!c?.steps.length) return;
    stepIdx = (k + c.steps.length) % c.steps.length;
    const btn = c.steps[stepIdx];
    c.card.dataset.activeStep = String(stepIdx);
    c.steps.forEach((b) => b.setAttribute('aria-pressed', String(b === btn)));
    hotspot.textContent = String(stepIdx + 1);
    const t = Number(btn.dataset.t);
    if (c.video && btn.dataset.t && Number.isFinite(t)) c.video.currentTime = t;
  };
  const activate = (i: number) => {
    active = i;
    const item = items[i];
    items.forEach((el, j) => el.toggleAttribute('data-active', j === i));
    if (item.dataset.accent) root.dataset.accent = item.dataset.accent;
    for (const chip of chips) {
      if (chip.dataset.chapter === item.dataset.chapter) chip.setAttribute('aria-current', 'true');
      else chip.removeAttribute('aria-current');
    }
    prev.disabled = i === 0;
    next.disabled = i === n - 1;
    cards.forEach((c, j) => {
      if (!c.video) return;
      if (j === i) void c.video.play().catch(() => {});
      else c.video.pause();
    });
    stopAuto();
    pressStep(0);
    auto = window.setInterval(() => pressStep(stepIdx + 1), AUTO_STEP_MS);
    dirty = true;
  };

  /* ---- Render loop (only while the tour is on screen) ---- */
  const v3 = new Vector3();
  let w = 1;
  let h = 1;
  let current = 0;
  let raf = 0;
  const frame = () => {
    raf = requestAnimationFrame(frame);
    const target = progress();
    const i = Math.round(target);
    if (i !== active) activate(i);
    root.toggleAttribute('data-scrolled', target > 0.25);

    const moving = current !== target;
    current += (target - current) * 0.1;
    if (Math.abs(target - current) < 0.0005) current = target;
    helix.rotation.y = -current * ANGLE;
    helix.position.y = current * RISE;
    for (const [j, c] of cards.entries()) {
      const d = Math.abs(j - current);
      const o = Math.max(0, 1 - d * 0.6);
      c.group.visible = o > 0.01;
      c.group.scale.setScalar(1 + 0.12 * Math.max(0, 1 - d));
      c.mat.opacity = o;
      c.frameMat.opacity = d < 0.5 ? o : o * 0.4;
    }

    const c = cards[active];
    const btn = c?.steps[stepIdx];
    const settled = Math.abs(target - current) < 0.04 && c?.mesh.visible;
    if (btn && settled) {
      const [x, y] = (btn.dataset.at ?? '50,50').split(',').map(Number);
      scene.updateMatrixWorld();
      v3.set(x / 100 - 0.5, 0.5 - y / 100, 0).applyMatrix4(c.mesh.matrixWorld).project(camera);
      hotspot.style.transform = `translate3d(${((v3.x + 1) / 2) * w}px, ${((1 - v3.y) / 2) * h}px, 0)`;
    }
    hotspot.toggleAttribute('data-on', Boolean(btn && settled));

    // Nothing moves and no clip plays: skip the draw.
    if (moving || dirty || (c?.video && !c.video.paused)) renderer.render(scene, camera);
    dirty = false;
  };

  const resize = () => {
    w = stage.clientWidth || 1;
    h = stage.clientHeight || 1;
    stepPx = items[0]?.offsetHeight || window.innerHeight * 0.6;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    const narrow = camera.aspect < 0.9;
    const tan = Math.tan((camera.fov * Math.PI) / 360);
    // Far enough that the front card takes ~half the width (70% on a phone) and ~40% of the height.
    const dist = Math.max(3.8 / ((narrow ? 0.7 : 0.48) * 2 * tan * camera.aspect), 2.6 / (0.42 * 2 * tan));
    const vh = 2 * dist * tan;
    // Desktop: the card sits right of the copy panel. Phone: between the chips and the bottom sheet.
    camera.position.set(narrow ? 0 : -0.12 * vh * camera.aspect, narrow ? -0.12 * vh : 0.04 * vh, RADIUS + dist);
    camera.updateProjectionMatrix();
    dirty = true;
  };
  resize();
  current = progress();

  const ro = new ResizeObserver(resize);
  ro.observe(stage);
  const io = new IntersectionObserver(([e]) => {
    cancelAnimationFrame(raf);
    raf = 0;
    if (e.isIntersecting) frame();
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
    if (dragX === null) return;
    const dx = e.clientX - dragX;
    dragX = e.clientX;
    window.scrollBy({ top: (-dx / (w * 0.35)) * stepPx, behavior: 'instant' });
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
  // Pointing at or focusing a step takes over from the auto-advance.
  const onStep = (e: Event) => {
    const btn = (e.target as Element).closest<HTMLButtonElement>('button[data-step]');
    if (!btn || !cards[active]?.steps.includes(btn)) return;
    stopAuto();
    pressStep(Number(btn.dataset.step));
  };

  canvas.addEventListener('pointerdown', onDown);
  canvas.addEventListener('pointermove', onMove);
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
    canvas.removeEventListener('pointermove', onMove);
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
      c.mat.dispose();
      c.frameMat.dispose();
    }
    plane.dispose();
    renderer.dispose();
    for (const el of items) el.removeAttribute('data-active');
    root.removeAttribute('data-3d');
    root.removeAttribute('data-scrolled');
  };
}

/** A card with no still or clip yet: its title and summary on the chapter's colour. */
function titleCard(c: Card): Texture {
  const cv = document.createElement('canvas');
  cv.width = 1024;
  cv.height = 640;
  const g = cv.getContext('2d')!;
  const bg = g.createLinearGradient(0, 0, 1024, 640);
  bg.addColorStop(0, '#0b0d12');
  bg.addColorStop(1, c.accent);
  g.fillStyle = bg;
  g.fillRect(0, 0, 1024, 640);
  const title = c.card.querySelector('h3')?.textContent?.trim() ?? '';
  const body = c.card.querySelector('h3 + p')?.textContent?.trim() ?? '';
  g.fillStyle = '#fff';
  g.font = '600 64px "Space Grotesk Variable", sans-serif';
  const y = wrap(g, title, 72, 150, 880, 72);
  g.fillStyle = 'rgb(255 255 255 / 0.78)';
  g.font = '400 30px "Inter Variable", sans-serif';
  wrap(g, body, 72, y + 40, 880, 44);
  return new CanvasTexture(cv);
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
