import { describe, it, expect } from 'vitest';
import { escapeHtml, buildPrintHtml } from './pdfExport';
import type { Question } from '../models/types';

describe('pdfExport XSS protection (NV-03)', () => {
  it('escapes all HTML special characters', () => {
    expect(escapeHtml(`<script>alert("x")</script> & 'test'`)).toBe(
      '&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; &amp; &#39;test&#39;'
    );
  });

  it('escapes baseName, question text, and answers while preserving line breaks', () => {
    const maliciousQuestions: Question[] = [
      {
        id: 'q1',
        sourceFile: '001.txt',
        text: 'Line 1\n<img src=x onerror=alert(1)>',
        answers: [
          { id: 'a1', text: '<svg onload=alert(2)>', isCorrect: true },
          { id: 'a2', text: 'Safe & "quoted"', isCorrect: false },
        ],
        correctAnswerIndices: [0],
      },
    ];

    const html = buildPrintHtml('</title><script>alert(0)</script>', maliciousQuestions, 'compendium');

    expect(html).not.toContain('<script>');
    expect(html).not.toContain('<img src=x');
    expect(html).not.toContain('<svg onload');
    expect(html).toContain('&lt;/title&gt;&lt;script&gt;alert(0)&lt;/script&gt;');
    expect(html).toContain('Line 1<br/>&lt;img src=x onerror=alert(1)&gt;');
    expect(html).toContain('&lt;svg onload=alert(2)&gt;');
  });
});
