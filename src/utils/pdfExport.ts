import { Question } from '../models/types';

export function escapeHtml(str: string): string {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function buildPrintHtml(
  baseName: string,
  questions: Question[],
  mode: 'study' | 'compendium'
): string {
  const safeBaseName = escapeHtml(baseName);

  // Generuj HTML
  return `
    <!DOCTYPE html>
    <html lang="pl">
    <head>
      <meta charset="UTF-8">
      <title>${safeBaseName} - Arkusz Nauki</title>
      <style>
        :root {
          font-family: -apple-system, BlinkMacSystemFont, "SF Pro Display", "SF Pro Text", system-ui, sans-serif;
        }
        
        @page {
          size: A4;
          margin: 1.5cm;
        }
        
        body {
          margin: 0;
          color: #18181b; /* zinc-900 */
          font-size: 11pt;
          line-height: 1.4;
        }
        
        h1 {
          font-size: 18pt;
          margin-bottom: 0.5cm;
          padding-bottom: 0.25cm;
          border-bottom: 2px solid #e4e4e7;
          letter-spacing: -0.02em;
        }
        
        .meta {
          font-size: 9pt;
          color: #71717a;
          margin-bottom: 1cm;
        }
        
        .question-block {
          margin-bottom: 0.8cm;
          page-break-inside: avoid;
        }
        
        .question-title {
          font-weight: 600;
          margin-bottom: 0.2cm;
        }
        
        .answers {
          list-style-type: none;
          padding-left: 0;
          margin: 0;
        }
        
        .answer-item {
          display: flex;
          margin-bottom: 0.1cm;
          align-items: flex-start;
        }
        
        .answer-letter {
          font-weight: 600;
          width: 0.8cm;
          flex-shrink: 0;
        }
        
        .correct-answer {
          font-weight: 600;
          color: #16a34a;
          background-color: #dcfce7;
          padding: 2px 4px;
          border-radius: 4px;
        }
        
        .key-table-page {
          page-break-before: always;
        }
        
        table {
          width: 100%;
          border-collapse: collapse;
          margin-top: 1cm;
        }
        
        th, td {
          border: 1px solid #e4e4e7;
          padding: 8px;
          text-align: left;
          font-size: 10pt;
        }
        
        th {
          background-color: #f4f4f5;
        }
        
        @media print {
          body {
            -webkit-print-color-adjust: exact;
            print-color-adjust: exact;
          }
        }
      </style>
    </head>
    <body>
      <h1>${safeBaseName}</h1>
      <div class="meta">Wygenerowano z Testownika | Liczba pytań: ${questions.length}</div>
      
      <div class="questions-container">
        ${questions.map((q, i) => {
          const letterMap = ['A', 'B', 'C', 'D', 'E', 'F'];
          return `
            <div class="question-block">
              <div class="question-title">${i + 1}. ${escapeHtml(q.text).replace(/\n/g, '<br/>')}</div>
              <ul class="answers">
                ${q.answers.map((a, j) => {
                  const isCorrect = mode === 'compendium' && a.isCorrect;
                  return `
                    <li class="answer-item ${isCorrect ? 'correct-answer' : ''}">
                      <span class="answer-letter">${letterMap[j] || '•'}.</span>
                      <span>${escapeHtml(a.text)}</span>
                    </li>
                  `;
                }).join('')}
              </ul>
            </div>
          `;
        }).join('')}
      </div>

      ${mode === 'study' ? `
        <div class="key-table-page">
          <h2>Klucz odpowiedzi</h2>
          <table>
            <thead>
              <tr>
                <th width="10%">Nr</th>
                <th>Poprawne odpowiedzi</th>
              </tr>
            </thead>
            <tbody>
              ${questions.map((q, i) => {
                const letterMap = ['A', 'B', 'C', 'D', 'E', 'F'];
                const correctLetters = q.answers
                  .map((a, j) => a.isCorrect ? letterMap[j] : null)
                  .filter(Boolean)
                  .join(', ');
                return `
                  <tr>
                    <td><strong>${i + 1}</strong></td>
                    <td>${correctLetters}</td>
                  </tr>
                `;
              }).join('')}
            </tbody>
          </table>
        </div>
      ` : ''}
    </body>
    </html>
  `;
}

export function exportSessionToPrint(
  baseName: string,
  questions: Question[],
  mode: 'study' | 'compendium'
) {
  if (!questions || questions.length === 0) return;

  const html = buildPrintHtml(baseName, questions, mode);

  // Use a hidden script-free iframe so printing works in both Electron (where window.open is blocked)
  // and web browsers (immune to popup blockers after async loadSession)
  const iframe = document.createElement('iframe');
  iframe.setAttribute('aria-hidden', 'true');
  iframe.setAttribute('sandbox', 'allow-modals allow-same-origin');
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  iframe.style.visibility = 'hidden';

  let cleanedUp = false;
  const cleanup = () => {
    if (cleanedUp) return;
    cleanedUp = true;
    iframe.remove();
  };

  iframe.onload = () => {
    const win = iframe.contentWindow;
    if (!win) {
      cleanup();
      return;
    }
    win.addEventListener('afterprint', cleanup, { once: true });
    setTimeout(() => {
      try {
        win.focus();
        win.print();
      } finally {
        // Fallback cleanup if afterprint doesn't fire (e.g. cancelled dialog on some platforms)
        setTimeout(cleanup, 60_000);
      }
    }, 150);
  };

  iframe.srcdoc = html;
  document.body.appendChild(iframe);
}
