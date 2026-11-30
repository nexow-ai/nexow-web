import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import path from 'node:path';
import { createSharpMock } from '../../helpers/sharp-mock';
import { CONNECTOR_LIVE_COUNT } from '../../../src/data/connectors';
import { SITE } from '../../../src/i18n/config';

const mock = createSharpMock();
vi.mock('sharp', () => ({ default: mock.sharp }));

const ROOT = path.resolve(import.meta.dirname, '../../..');
const PUBLIC = path.join(ROOT, 'public');
const p = (file: string) => path.join(PUBLIC, file);
const SHOT = path.join(ROOT, 'src/assets/dashboards/crypto-market.jpeg');
/** The final card: the only chain that writes a file. */
const cardCall = () => mock.calls.find((c) => c.ops.includes('toFile'))!;

let exitSpy: ReturnType<typeof vi.spyOn>;
let logSpy: ReturnType<typeof vi.spyOn>;
let errorSpy: ReturnType<typeof vi.spyOn>;

let mod: typeof import('../../../scripts/make-og.mjs');

async function run() {
  vi.resetModules();
  mod = await import('../../../scripts/make-og.mjs');
  await vi.waitFor(() => {
    expect(logSpy.mock.calls.length + errorSpy.mock.calls.length).toBeGreaterThan(0);
  });
}

/** The SVG card handed to sharp, decoded back to text. */
function cardSvg(): string {
  const buffer = mock.sharp.mock.calls
    .map(([input]) => input)
    .find((input): input is Buffer => Buffer.isBuffer(input) && input.includes('<svg'));
  expect(buffer, 'no SVG card was handed to sharp').toBeDefined();
  return buffer!.toString('utf8');
}

beforeEach(() => {
  mock.reset();
  exitSpy = vi.spyOn(process, 'exit').mockImplementation((() => undefined) as never);
  logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
  errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  exitSpy.mockRestore();
  logSpy.mockRestore();
  errorSpy.mockRestore();
});

describe('make-og', () => {
  it('composites the wordmark and a real dashboard onto a 1200×630 card and writes og.png', async () => {
    await run();

    expect(mock.sharp).toHaveBeenCalledWith(p('logo-white.png'));
    expect(mock.sharp).toHaveBeenCalledWith(SHOT);
    expect(mock.written).toEqual([p('og.png')]);
    expect(cardCall().ops).toEqual(['composite', 'png', 'toFile']);
  });

  it('sets the wordmark top-left, vertically centred on y=100', async () => {
    await run();

    const logo = mock.calls.find((c) => c.input === p('logo-white.png'))!;
    expect(logo.args.resize).toEqual([{ width: mod.LOGO.width }]);

    const [layers] = cardCall().args.composite as [{ left: number; top: number }[]];
    expect(layers).toHaveLength(2);
    expect(layers[0].left).toBe(mod.LOGO.x);
    // Uses the measured logo height (187 from the mock).
    expect(layers[0].top).toBe(Math.round(100 - 187 / 2));
  });

  it('fits the dashboard under the window title bar, with rounded lower corners', async () => {
    await run();
    const { x, y, w, bar, shotH } = mod.WINDOW;

    const shot = mock.calls.find((c) => c.input === SHOT)!;
    expect(shot.args.resize).toEqual([{ width: w, height: shotH, fit: 'cover', position: 'top' }]);
    const [mask] = shot.args.composite as [{ input: Buffer; blend: string }[]];
    expect(mask[0].blend).toBe('dest-in');
    expect(mask[0].input.toString('utf8')).toContain(`width="${w}" height="${shotH}"`);

    const [layers] = cardCall().args.composite as [{ left: number; top: number }[]];
    expect(layers[1]).toMatchObject({ left: x, top: y + bar });
    // The window stays inside the card.
    expect(x + w).toBeLessThanOrEqual(1200);
  });

  it('leads with the product promise, not the old trading-only tagline', async () => {
    await run();
    const svg = cardSvg();
    expect(svg).toContain('Describe it.');
    expect(svg).toContain('Nexow builds it.');
    expect(svg).not.toContain('Trade it');
    expect(svg).not.toContain('MARKET DASHBOARDS');
  });

  it('sizes the card to the Open Graph aspect the head advertises', async () => {
    await run();
    const svg = cardSvg();
    expect(svg).toContain('width="1200"');
    expect(svg).toContain('height="630"');
    expect(svg).toContain('viewBox="0 0 1200 630"');
  });

  it('prints the live connector count from the catalog, not a stale literal', async () => {
    await run();
    const svg = cardSvg();
    expect(svg).toContain(`${CONNECTOR_LIVE_COUNT} live connectors`);
    expect(svg).not.toContain('28+');
  });

  it('names the brand domain on the card', async () => {
    await run();
    expect(cardSvg()).toContain(SITE.domain);
  });

  it('reports success', async () => {
    await run();
    expect(logSpy).toHaveBeenCalledWith('og.png generated');
    expect(exitSpy).not.toHaveBeenCalled();
  });

  it('reports a failure and exits non-zero', async () => {
    mock.failNext(new Error('no wordmark'));
    await run();

    expect(errorSpy).toHaveBeenCalledWith(expect.objectContaining({ message: 'no wordmark' }));
    expect(exitSpy).toHaveBeenCalledWith(1);
  });
});

describe('liveConnectorCount', () => {
  beforeEach(async () => {
    await run();
  });

  it('counts only live entries', () => {
    expect(
      mod.liveConnectorCount('"status": "live" "status": "soon" "status":  "live"'),
    ).toBe(2);
  });

  it('is zero for a catalog with nothing live', () => {
    expect(mod.liveConnectorCount('"status": "soon"')).toBe(0);
    expect(mod.liveConnectorCount('')).toBe(0);
  });

  it('agrees with the catalog module when reading the real file', () => {
    expect(mod.liveConnectorCount()).toBe(CONNECTOR_LIVE_COUNT);
  });
});
