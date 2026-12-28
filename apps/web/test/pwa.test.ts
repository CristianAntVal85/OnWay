// S9 (H7): lo que Chrome exige para ofrecer instalar la aplicación, sin depender de un navegador. La comprobación con Chrome está en h7-demo-mode.spec.ts.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = join(import.meta.dirname, '..');
const html = readFileSync(join(ROOT, 'index.html'), 'utf8');

/** Ancho y alto de la cabecera IHDR de un PNG. */
function pngSize(file: string): string {
  const bytes = readFileSync(join(ROOT, 'public', file));
  expect(bytes.subarray(1, 4).toString('latin1')).toBe('PNG');
  return `${bytes.readUInt32BE(16)}x${bytes.readUInt32BE(20)}`;
}

describe('PWA instalable (S9)', () => {
  it('la página enlaza el manifest, el icono de iOS y una descripción', () => {
    expect(html).toContain('<link rel="manifest" href="/manifest.webmanifest" />');
    expect(html).toContain('<link rel="apple-touch-icon" href="/icon-180.png" />');
    expect(html).toMatch(/<meta name="description" content="[^"]{50,}"/);
    expect(pngSize('icon-180.png')).toBe('180x180');
  });

  it('el manifest se abre en su propia ventana y trae iconos de 192, 512 y maskable con su tamaño real', () => {
    const manifest = JSON.parse(readFileSync(join(ROOT, 'public/manifest.webmanifest'), 'utf8')) as {
      name: string;
      short_name: string;
      start_url: string;
      display: string;
      theme_color: string;
      icons: { src: string; sizes: string; type: string; purpose?: string }[];
    };
    expect(manifest).toMatchObject({ short_name: 'OnWay', start_url: '/', display: 'standalone' });
    expect(html).toContain(`<meta name="theme-color" content="${manifest.theme_color}" />`);
    expect(manifest.icons.map((icon) => `${icon.sizes} ${icon.purpose ?? 'any'}`).sort()).toEqual(['192x192 any', '512x512 any', '512x512 maskable']);
    for (const icon of manifest.icons) expect(pngSize(icon.src.slice(1)), icon.src).toBe(icon.sizes);
  });
});
