import { describe, it, expect } from 'vitest';
import { parseMagicText, parseCustomTextSync } from './magicImporter';

describe('magicImporter', () => {
  it('parses hyphen separated flashcard pairs', async () => {
    const text = `Warszawa - stolica Polski
Kraków - dawna stolica Polski
Gdańsk - miasto nad morzem`;
    const res = await parseMagicText(text);
    expect(res.error).toBeUndefined();
    expect(res.questions).toHaveLength(3);
    expect(res.questions[0].text).toBe('Warszawa');
    expect(res.questions[0].answers[0].text).toBe('stolica Polski');
  });

  it('parses colon separated pairs', async () => {
    const text = `DNA: kwas deoksyrybonukleinowy
RNA: kwas rybonukleinowy`;
    const res = await parseMagicText(text);
    expect(res.error).toBeUndefined();
    expect(res.questions).toHaveLength(2);
    expect(res.questions[0].text).toBe('DNA');
    expect(res.questions[0].answers[0].text).toBe('kwas deoksyrybonukleinowy');
  });

  it('parses semicolon separated pairs', async () => {
    const text = `apple; jabłko
orange; pomarańcza`;
    const res = await parseMagicText(text);
    expect(res.error).toBeUndefined();
    expect(res.questions).toHaveLength(2);
    expect(res.questions[0].text).toBe('apple');
    expect(res.questions[0].answers[0].text).toBe('jabłko');
  });

  it('parses AI numbered test questions', async () => {
    const text = `1. Stolica Francji?
a) Paryż (poprawna)
b) Berlin
2. Stolica Polski?
a) Warszawa (poprawna)
b) Kraków`;
    const res = await parseMagicText(text);
    expect(res.error).toBeUndefined();
    expect(res.questions).toHaveLength(2);
    expect(res.questions[0].text).toBe('Stolica Francji?');
    expect(res.questions[0].answers).toHaveLength(2);
    expect(res.questions[0].answers[0].isCorrect).toBe(true);
  });

  it('parses custom separators correctly', () => {
    const text = 'Pies###Dog\nKot###Cat';
    const res = parseCustomTextSync(text, '###', '\n');
    expect(res.error).toBeUndefined();
    expect(res.questions).toHaveLength(2);
    expect(res.questions[0].text).toBe('Pies');
    expect(res.questions[0].answers[0].text).toBe('Dog');
  });
});
