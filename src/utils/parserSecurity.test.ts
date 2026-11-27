import { describe, it, expect } from 'vitest';
import JSZip from 'jszip';
import { sanitizeZipEntryName, importSessionFromZip, exportQuestionsToZip } from './parser';
import {
  saveSessionEphemeral,
  isEphemeralSession,
  deleteEphemeralSession,
  clearAllLocalUserData,
  _sessionCache,
} from './session/storage';
import type { Question } from '../models/types';

describe('ZIP & session security hardening (NV-26, NV-29, NV-30, NV-31)', () => {
  it('blocks path traversal, leading slashes, null bytes, and meta.json collisions (NV-29)', () => {
    expect(sanitizeZipEntryName('../evil.txt')).toBeNull();
    expect(sanitizeZipEntryName('..\\evil.png')).toBeNull();
    expect(sanitizeZipEntryName('folder/../evil.png')).toBeNull();
    expect(sanitizeZipEntryName('meta.json')).toBeNull();
    expect(sanitizeZipEntryName('/meta.json')).toBeNull();
    expect(sanitizeZipEntryName('sub/META.JSON')).toBeNull();
    expect(sanitizeZipEntryName('bad\0name.png')).toBeNull();
    expect(sanitizeZipEntryName('nested/dir/image.png')).toBe('image.png');
    expect(sanitizeZipEntryName('001.txt')).toBe('001.txt');
  });

  it('rejects malformed meta.json payloads via Zod schema validation (NV-30)', async () => {
    const zip = new JSZip();
    zip.file('meta.json', JSON.stringify({
      baseName: { invalid: 1 },
      targetDate: 12345,
      chunkConfig: { enabled: true, chunkSize: '0' },
      questions: [],
    }));
    const blob = await zip.generateAsync({ type: 'blob' });

    await expect(importSessionFromZip(blob, { ephemeral: true })).rejects.toThrow(/meta\.json/i);
  });

  it('rejects ZIP archives exceeding MAX_ZIP_FILES limit (NV-31)', async () => {
    const zip = new JSZip();
    zip.file('meta.json', JSON.stringify({ baseName: 'Big', questions: [] }));
    for (let i = 0; i < 2005; i++) {
      zip.file(`f${i}.txt`, 'x');
    }
    const blob = await zip.generateAsync({ type: 'blob' });

    await expect(importSessionFromZip(blob, { ephemeral: true })).rejects.toThrow(/zbyt wiele plików/i);
  });

  it('strips traversal paths and non-image entries when re-exporting ZIPs (NV-29)', async () => {
    const questions: Question[] = [
      {
        id: 'q1',
        sourceFile: '../pwn.txt',
        text: 'Test?',
        answers: [{ id: 'a1', text: 'Yes', isCorrect: true }],
        correctAnswerIndices: [0],
      },
    ];
    const images: Record<string, Blob> = {
      '../traversal.png': new Blob(['img'], { type: 'image/png' }),
      '/meta.json': new Blob(['evil'], { type: 'application/json' }),
      'script.html': new Blob(['<script>'], { type: 'text/html' }),
      'valid.png': new Blob(['ok'], { type: 'image/png' }),
    };

    const exportedBlob = await exportQuestionsToZip('SafeDeck', questions, images);
    const loaded = await JSZip.loadAsync(await exportedBlob.arrayBuffer());
    const entryNames = Object.keys(loaded.files);

    expect(entryNames).toContain('meta.json');
    expect(entryNames).toContain('001.txt');
    expect(entryNames).toContain('valid.png');
    expect(entryNames).not.toContain('../pwn.txt');
    expect(entryNames).not.toContain('../traversal.png');
    expect(entryNames).not.toContain('script.html');
  });

  it('tracks ephemeral sessions and clears caches on logout (NV-26, NV-28)', async () => {
    const dummySession = {
      version: 2,
      baseName: 'Temp',
      questions: [],
      queue: [],
      done: [],
      doneStats: [],
      repeatMode: 1 as const,
      elapsedSeconds: 0,
      totalFirstAttempts: 0,
      totalFirstCorrect: 0,
      startedAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      phase: 'test' as const,
      currentQuestionIndex: 0,
      shuffledAnswerOrder: [],
    };

    await saveSessionEphemeral(dummySession, 'ephem-1');
    expect(isEphemeralSession('ephem-1')).toBe(true);
    expect(_sessionCache.has('ephem-1')).toBe(true);

    await deleteEphemeralSession('ephem-1');
    expect(isEphemeralSession('ephem-1')).toBe(false);
    expect(_sessionCache.has('ephem-1')).toBe(false);

    await saveSessionEphemeral(dummySession, 'ephem-2');
    await clearAllLocalUserData();
    expect(_sessionCache.size).toBe(0);
    expect(isEphemeralSession('ephem-2')).toBe(false);
  });
});
