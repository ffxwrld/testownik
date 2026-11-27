import { describe, it, expect } from 'vitest';
import { safeUrlTransform, processImgTags } from './MarkdownRenderer';

describe('MarkdownRenderer URL & [img] hardening (NV-04)', () => {
  it('allows blob: and safe raster data:image/ ONLY on img[src]', () => {
    const blobUrl = 'blob:https://testownik.app/1234-5678';
    const pngDataUrl = 'data:image/png;base64,iVBORw0KGgo=';
    const svgDataUrl = 'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=';

    expect(safeUrlTransform(blobUrl, 'src', { tagName: 'img' })).toBe(blobUrl);
    expect(safeUrlTransform(pngDataUrl, 'src', { tagName: 'img' })).toBe(pngDataUrl);

    // Must block SVG data URIs even on img[src]
    expect(safeUrlTransform(svgDataUrl, 'src', { tagName: 'img' })).toBe('');

    // Must block blob: and data: on anchor href
    expect(safeUrlTransform(blobUrl, 'href', { tagName: 'a' })).toBe('');
    expect(safeUrlTransform(pngDataUrl, 'href', { tagName: 'a' })).toBe('');
    expect(safeUrlTransform('javascript:alert(1)', 'href', { tagName: 'a' })).toBe('');

    // Safe https links remain allowed
    expect(safeUrlTransform('https://example.com', 'href', { tagName: 'a' })).toBe('https://example.com');
  });

  it('prevents [img] Markdown breakout into anchor links', () => {
    const breakoutPayload = '[img]a](x) [Click[/img]';
    const imageUrls = { 'a](x) [Click': 'blob:https://testownik.app/abc' };

    const result = processImgTags(breakoutPayload, imageUrls);
    expect(result).toBe('![ax Click](<blob:https://testownik.app/abc>)');
    expect(result).not.toContain('](' + 'x)');
  });
});
