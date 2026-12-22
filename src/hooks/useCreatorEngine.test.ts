import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act } from '../test/hookTester';
import { useCreatorEngine, EditingQuestion } from './useCreatorEngine';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string) => {
      if (key === 'creator.questionPrefix') return 'Pytanie_';
      if (key === 'creator.defaultNewName') return 'Nowa baza';
      return key;
    },
  }),
}));

const sampleQuestions: EditingQuestion[] = [
  {
    id: 'q-1',
    filename: '001',
    text: 'First question?',
    category: 'X',
    answers: [
      { id: 'a-1', text: 'Answer A', isCorrect: true },
      { id: 'a-2', text: 'Answer B', isCorrect: false },
    ],
  },
  {
    id: 'q-2',
    filename: '002',
    text: 'Second question?',
    category: 'X',
    answers: [
      { id: 'b-1', text: 'Yes', isCorrect: true },
      { id: 'b-2', text: 'No', isCorrect: false },
    ],
  },
];

describe('useCreatorEngine', () => {
  const createObjectURLMock = vi.fn(() => 'blob:mock-url');
  const revokeObjectURLMock = vi.fn();

  beforeEach(() => {
    vi.stubGlobal('URL', {
      ...URL,
      createObjectURL: createObjectURLMock,
      revokeObjectURL: revokeObjectURLMock,
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    createObjectURLMock.mockClear();
    revokeObjectURLMock.mockClear();
  });

  it('initializes with a single default question when no initialQuestions are provided', () => {
    const { result } = renderHook(() => useCreatorEngine());

    expect(result.current.questions).toHaveLength(1);
    expect(result.current.questions[0].filename).toBe('Pytanie_1');
    expect(result.current.questions[0].answers).toHaveLength(2);
    expect(result.current.questions[0].answers[0].isCorrect).toBe(true);
    expect(result.current.savePromptName).toBe('Nowa baza');
    expect(result.current.activeQuestion.id).toBe(result.current.questions[0].id);
  });

  it('initializes with provided questions and base name', () => {
    const { result } = renderHook(() => useCreatorEngine(sampleQuestions, 'Algorytmy'));

    expect(result.current.questions).toHaveLength(2);
    expect(result.current.activeId).toBe('q-1');
    expect(result.current.savePromptName).toBe('Algorytmy');
  });

  it('adds a new question and switches activeId to it', () => {
    const { result } = renderHook(() => useCreatorEngine(sampleQuestions));

    act(() => {
      result.current.handleAddQuestion();
    });

    expect(result.current.questions).toHaveLength(3);
    const added = result.current.questions[2];
    expect(result.current.activeId).toBe(added.id);
    expect(added.filename).toBe('Pytanie_3');
  });

  it('prevents deleting the last remaining question and selects adjacent question on delete', () => {
    const { result } = renderHook(() => useCreatorEngine(sampleQuestions));

    act(() => {
      result.current.handleDeleteQuestion('q-1');
    });

    expect(result.current.questions).toHaveLength(1);
    expect(result.current.questions[0].id).toBe('q-2');
    expect(result.current.activeId).toBe('q-2');

    // Attempt to delete the last remaining question — must be ignored
    act(() => {
      result.current.handleDeleteQuestion('q-2');
    });

    expect(result.current.questions).toHaveLength(1);
    expect(result.current.questions[0].id).toBe('q-2');
  });

  it('duplicates a question right after the original with fresh IDs', () => {
    const { result } = renderHook(() => useCreatorEngine(sampleQuestions));

    act(() => {
      result.current.handleDuplicateQuestion('q-1');
    });

    expect(result.current.questions).toHaveLength(3);
    const copy = result.current.questions[1];
    expect(copy.id).not.toBe('q-1');
    expect(copy.filename).toBe('001_kopia');
    expect(copy.text).toBe('First question?');
    expect(copy.answers[0].id).not.toBe('a-1');
    expect(result.current.activeId).toBe(copy.id);
  });

  it('manages answers: add (capped at 10), update, and delete (minimum 1)', () => {
    const { result } = renderHook(() => useCreatorEngine(sampleQuestions));

    // Update answer
    act(() => {
      result.current.updateAnswer('a-2', { text: 'Updated B', isCorrect: true });
    });
    expect(result.current.activeQuestion.answers[1]).toEqual({
      id: 'a-2',
      text: 'Updated B',
      isCorrect: true,
    });

    // Add up to cap (10)
    for (let i = 0; i < 12; i++) {
      act(() => {
        result.current.handleAddAnswer();
      });
    }
    expect(result.current.activeQuestion.answers).toHaveLength(10);

    // Delete down to 1, then verify last one cannot be deleted
    const idsToDelete = result.current.activeQuestion.answers.slice(1).map((a) => a.id);
    for (const id of idsToDelete) {
      act(() => {
        result.current.handleDeleteAnswer(id);
      });
    }
    expect(result.current.activeQuestion.answers).toHaveLength(1);

    const lastId = result.current.activeQuestion.answers[0].id;
    act(() => {
      result.current.handleDeleteAnswer(lastId);
    });
    expect(result.current.activeQuestion.answers).toHaveLength(1);
  });

  it('blocks SVG uploads (XSS guard) and handles safe PNG upload and deletion', () => {
    const { result } = renderHook(() => useCreatorEngine(sampleQuestions));

    // Unsafe SVG should be silently rejected
    const svgFile = new File(['<svg onload="alert(1)"/>'], 'evil.svg', { type: 'image/svg+xml' });
    act(() => {
      result.current.handleImageUpload(svgFile);
    });
    expect(Object.keys(result.current.images)).toHaveLength(0);
    expect(result.current.activeQuestion.text).toBe('First question?');

    // Safe PNG should be accepted and tagged
    const pngFile = new File([new Uint8Array([137, 80, 78, 71])], 'diagram.png', { type: 'image/png' });
    act(() => {
      result.current.handleImageUpload(pngFile);
    });
    expect(Object.keys(result.current.images)).toEqual(['001.png']);
    expect(result.current.activeQuestion.text).toContain('[img]001.png[/img]');

    // Delete image removes tag, removes blob, and tracks in deletedImages
    act(() => {
      result.current.handleImageDelete();
    });
    expect(Object.keys(result.current.images)).toHaveLength(0);
    expect(result.current.deletedImages.has('001.png')).toBe(true);
    expect(result.current.activeQuestion.text).toBe('First question?');
  });
});
