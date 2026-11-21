import React, { useState, useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { useTranslation } from 'react-i18next';
import { Question } from '../../models/types';
import { Button } from '../ui/Button';
import { parseMagicText, parseCustomTextSync } from '../../utils/importers/magicImporter';
import { ClipboardText, PlusCircle, Trash, Lightning, ArrowRight } from '@phosphor-icons/react';
import { cn } from '../../utils/cn';

interface ImportModalProps {
  isOpen: boolean;
  onClose: () => void;
  onImportComplete: (questions: Question[], baseName: string, images?: Record<string, Blob>) => void;
}

export const ImportModal: React.FC<ImportModalProps> = ({ isOpen, onClose, onImportComplete }) => {
  const { t } = useTranslation();
  const [activeTab, setActiveTab] = useState<'paste' | 'manual'>('paste');
  
  // Tryb wklejania
  const [pasteText, setPasteText] = useState('');
  const [termSep, setTermSep] = useState('auto');
  const [customTermSep, setCustomTermSep] = useState('');
  const [rowSep, setRowSep] = useState('auto');
  const [customRowSep, setCustomRowSep] = useState('');
  const [pasteError, setPasteError] = useState('');

  // Tryb ręcznego dodawania
  const [manualFront, setManualFront] = useState('');
  const [manualBack, setManualBack] = useState('');
  const frontInputRef = useRef<HTMLInputElement>(null);

  // Wspólny stan
  const [questions, setQuestions] = useState<Question[]>([]);
  const [title, setTitle] = useState('');

  // Parsowanie wklejonego tekstu
  useEffect(() => {
    if (activeTab !== 'paste') return;

    if (!pasteText.trim()) {
      setPasteError('');
      return;
    }

    const timer = setTimeout(async () => {
      const isAuto = termSep === 'auto' && rowSep === 'auto';
      
      let res;
      if (isAuto) {
        res = await parseMagicText(pasteText);
      } else {
        const actualTermSep = termSep === 'custom' ? customTermSep : termSep === '\\t' ? '\t' : termSep === '\\n' ? '\n' : termSep;
        const actualRowSep = rowSep === 'custom' ? customRowSep : rowSep === '\\n' ? '\n' : rowSep === '\\n\\n' ? '\n\n' : rowSep;
        res = parseCustomTextSync(pasteText, actualTermSep, actualRowSep);
      }

      if (res.error) {
        setPasteError(res.error);
      } else {
        setQuestions(res.questions);
        if (!title.trim() && res.title) {
          setTitle(res.title || t('importModal.defaultNewPack', 'Nowa paczka'));
        }
        setPasteError('');
      }
    }, 350);

    return () => clearTimeout(timer);
  }, [pasteText, termSep, customTermSep, rowSep, customRowSep, activeTab, t, title]);

  const handleInsertSample = () => {
    const sample = `Warszawa - stolica Polski
Berlin - stolica Niemiec
Rzym - stolica Włoch
Paryż - stolica Francji
Madryt - stolica Hiszpanii`;
    setPasteText(sample);
  };

  const handleAddManualCard = () => {
    const term = manualFront.trim();
    const def = manualBack.trim();
    if (!term || !def) return;

    const newQuestion: Question = {
      id: Math.random().toString(36).substring(2, 9),
      sourceFile: 'manual_flashcard',
      text: term,
      correctAnswerIndices: [0],
      answers: [
        { id: Math.random().toString(36).substring(2, 9), text: def, isCorrect: true }
      ]
    };

    setQuestions(prev => [newQuestion, ...prev]);
    setManualFront('');
    setManualBack('');
    frontInputRef.current?.focus();
  };

  const handleRemoveQuestion = (id: string) => {
    setQuestions(prev => prev.filter(q => q.id !== id));
  };

  const handleImport = () => {
    if (questions.length > 0) {
      onImportComplete(questions, title.trim() || t('importModal.defaultImported', 'Fiszki'), {});
      setPasteText('');
      setManualFront('');
      setManualBack('');
      setQuestions([]);
      setTitle('');
      onClose();
    }
  };

  return (
    <AnimatePresence>
      {isOpen && (
        <>
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm"
            onClick={onClose}
          />
          <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 pointer-events-none">
            <motion.div
              initial={{ scale: 0.95, opacity: 0, y: 10 }}
              animate={{ scale: 1, opacity: 1, y: 0 }}
              exit={{ scale: 0.95, opacity: 0, y: 10 }}
              transition={{ type: "spring", bounce: 0, duration: 0.25 }}
              className="bg-white dark:bg-zinc-900 w-full max-w-2xl rounded-2xl sm:rounded-3xl shadow-2xl overflow-hidden pointer-events-auto flex flex-col max-h-[min(90dvh,760px)] border border-zinc-200 dark:border-zinc-800"
            >
              {/* Header */}
              <div className="p-5 sm:p-6 pb-3 border-b border-zinc-100 dark:border-zinc-800 shrink-0">
                <div className="flex items-center justify-between gap-4 mb-3">
                  <div>
                    <h2 className="text-lg sm:text-xl font-bold tracking-tight text-zinc-900 dark:text-white">
                      {t('importModal.title', 'Importuj pytania i fiszki')}
                    </h2>
                    <p className="text-xs sm:text-sm text-zinc-500 dark:text-zinc-400 mt-0.5">
                      {t('importModal.desc', 'Wklej tekst lub dodawaj fiszki pojedynczo.')}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={onClose}
                    className="p-1.5 rounded-full hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-200 transition-colors"
                  >
                    <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                    </svg>
                  </button>
                </div>

                {/* Tabs */}
                <div className="flex p-1 bg-zinc-100 dark:bg-zinc-800 rounded-xl max-w-md">
                  <button
                    type="button"
                    onClick={() => setActiveTab('paste')}
                    className={cn(
                      "flex-1 flex items-center justify-center gap-2 py-1.5 px-3 rounded-lg text-xs sm:text-sm font-semibold transition-all cursor-pointer",
                      activeTab === 'paste'
                        ? "bg-white dark:bg-zinc-700 text-zinc-900 dark:text-white shadow-xs"
                        : "text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white"
                    )}
                  >
                    <ClipboardText className="w-4 h-4" />
                    <span>{t('importModal.tabPaste', 'Wklej tekst')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab('manual')}
                    className={cn(
                      "flex-1 flex items-center justify-center gap-2 py-1.5 px-3 rounded-lg text-xs sm:text-sm font-semibold transition-all cursor-pointer",
                      activeTab === 'manual'
                        ? "bg-white dark:bg-zinc-700 text-zinc-900 dark:text-white shadow-xs"
                        : "text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white"
                    )}
                  >
                    <PlusCircle className="w-4 h-4" />
                    <span>{t('importModal.tabManual', 'Dodawaj pojedynczo (+1)')}</span>
                  </button>
                </div>
              </div>

              {/* Body */}
              <div className="p-5 sm:p-6 flex-1 min-h-0 overflow-y-auto space-y-4">
                {activeTab === 'paste' ? (
                  <div>
                    <div className="flex items-center justify-between mb-2">
                      <label className="text-xs font-semibold text-zinc-600 dark:text-zinc-400">
                        {t('importModal.placeholder', 'Wklej listę pytań lub fiszek')}
                      </label>
                      <button
                        type="button"
                        onClick={handleInsertSample}
                        className="text-xs font-semibold text-primary-600 dark:text-primary-400 hover:underline flex items-center gap-1 cursor-pointer"
                      >
                        <Lightning className="w-3.5 h-3.5" />
                        <span>{t('importModal.sampleBtn', 'Wstaw przykład')}</span>
                      </button>
                    </div>

                    <textarea
                      value={pasteText}
                      onChange={(e) => setPasteText(e.target.value)}
                      placeholder="Warszawa - stolica Polski&#10;Berlin - stolica Niemiec&#10;Rzym - stolica Włoch"
                      className="w-full h-36 bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 rounded-xl p-3.5 text-xs sm:text-sm font-mono focus:outline-none focus:ring-2 focus:ring-primary-500 resize-none text-zinc-800 dark:text-zinc-200 mb-3"
                    />

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-2">
                      <div>
                        <label className="block text-[11px] font-semibold text-zinc-500 dark:text-zinc-400 mb-1">
                          {t('importModal.termSepLabel', 'Pomiędzy pojęciem a definicją')}
                        </label>
                        <select
                          value={termSep}
                          onChange={(e) => setTermSep(e.target.value)}
                          className="w-full text-xs sm:text-sm bg-zinc-100 dark:bg-zinc-800 border-none rounded-lg px-3 py-2 focus:ring-2 focus:ring-primary-500 text-zinc-900 dark:text-white cursor-pointer"
                        >
                          <option value="auto">{t('importModal.autoSep', 'Automatycznie (Magia: myślnik, tabulator, dwukropek)')}</option>
                          <option value="\t">{t('importModal.tabSep', 'Tabulator (\\t)')}</option>
                          <option value="-">{t('importModal.dashSep', 'Myślnik (-)')}</option>
                          <option value=":">{t('importModal.colonSep', 'Dwukropek (:)')}</option>
                          <option value=",">{t('importModal.commaSep', 'Przecinek (,)')}</option>
                          <option value=";">{t('importModal.semicolonSep', 'Średnik (;)')}</option>
                          <option value="custom">{t('importModal.customSep', 'Niestandardowy...')}</option>
                        </select>
                        {termSep === 'custom' && (
                          <input 
                            type="text" 
                            value={customTermSep}
                            onChange={(e) => setCustomTermSep(e.target.value)}
                            placeholder={t('importModal.customPlaceholder', 'Wpisz separator')}
                            className="mt-2 w-full text-xs sm:text-sm bg-zinc-100 dark:bg-zinc-800 border-none rounded-lg px-3 py-1.5 focus:ring-2 focus:ring-primary-500 text-zinc-900 dark:text-white"
                          />
                        )}
                      </div>

                      <div>
                        <label className="block text-[11px] font-semibold text-zinc-500 dark:text-zinc-400 mb-1">
                          {t('importModal.rowSepLabel', 'Między kolejnymi fiszkami')}
                        </label>
                        <select
                          value={rowSep}
                          onChange={(e) => setRowSep(e.target.value)}
                          className="w-full text-xs sm:text-sm bg-zinc-100 dark:bg-zinc-800 border-none rounded-lg px-3 py-2 focus:ring-2 focus:ring-primary-500 text-zinc-900 dark:text-white cursor-pointer"
                        >
                          <option value="auto">{t('importModal.autoSep', 'Automatycznie (Nowa linia)')}</option>
                          <option value="\n">{t('importModal.newlineSep', 'Nowa linia (\\n)')}</option>
                          <option value="\n\n">{t('importModal.doubleNewlineSep', 'Dwie nowe linie (\\n\\n)')}</option>
                          <option value=";">{t('importModal.semicolonSep', 'Średnik (;)')}</option>
                          <option value="custom">{t('importModal.customSep', 'Niestandardowy...')}</option>
                        </select>
                        {rowSep === 'custom' && (
                          <input 
                            type="text" 
                            value={customRowSep}
                            onChange={(e) => setCustomRowSep(e.target.value)}
                            placeholder={t('importModal.customPlaceholder', 'Wpisz separator')}
                            className="mt-2 w-full text-xs sm:text-sm bg-zinc-100 dark:bg-zinc-800 border-none rounded-lg px-3 py-1.5 focus:ring-2 focus:ring-primary-500 text-zinc-900 dark:text-white"
                          />
                        )}
                      </div>
                    </div>

                    {pasteError && (
                      <div className="text-xs text-red-500 font-medium px-2 py-1 bg-red-50 dark:bg-red-950/40 rounded-lg mt-2">
                        {pasteError}
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="bg-zinc-50 dark:bg-zinc-950/70 p-4 rounded-2xl border border-zinc-200/80 dark:border-zinc-800 space-y-3">
                    <div>
                      <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1">
                        {t('importModal.frontLabel', 'Przód fiszki (Pojęcie / Pytanie)')}
                      </label>
                      <input
                        ref={frontInputRef}
                        type="text"
                        value={manualFront}
                        onChange={(e) => setManualFront(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            handleAddManualCard();
                          }
                        }}
                        placeholder={t('importModal.frontPlaceholder', 'np. Fotosynteza')}
                        className="w-full text-sm bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl px-3.5 py-2.5 focus:ring-2 focus:ring-primary-500 text-zinc-900 dark:text-white"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1">
                        {t('importModal.backLabel', 'Tył fiszki (Definicja / Odpowiedź)')}
                      </label>
                      <input
                        type="text"
                        value={manualBack}
                        onChange={(e) => setManualBack(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            handleAddManualCard();
                          }
                        }}
                        placeholder={t('importModal.backPlaceholder', 'np. Proces wytwarzania związków organicznych')}
                        className="w-full text-sm bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl px-3.5 py-2.5 focus:ring-2 focus:ring-primary-500 text-zinc-900 dark:text-white"
                      />
                    </div>

                    <div className="flex items-center justify-between pt-1">
                      <span className="text-[11px] text-zinc-400">
                        {t('importModal.addCardHint', 'Wskazówka: Naciśnij Enter, aby dodać fiszkę')}
                      </span>
                      <Button
                        type="button"
                        variant="primary"
                        size="sm"
                        disabled={!manualFront.trim() || !manualBack.trim()}
                        onClick={handleAddManualCard}
                        className="cursor-pointer"
                      >
                        <PlusCircle className="w-4 h-4 mr-1.5" />
                        {t('importModal.addCardBtn', 'Dodaj fiszkę')}
                      </Button>
                    </div>
                  </div>
                )}

                {/* Sekcja podglądu / listy fiszek */}
                <div className="pt-2">
                  <div className="flex items-center justify-between mb-2.5 gap-2">
                    <h3 className="font-bold text-xs sm:text-sm text-zinc-900 dark:text-white flex items-center gap-1.5">
                      <span>{t('importModal.cardsCount', 'Liczba fiszek: {{count}}', { count: questions.length })}</span>
                    </h3>
                    <input 
                      value={title}
                      onChange={(e) => setTitle(e.target.value)}
                      className="text-xs sm:text-sm bg-zinc-100 dark:bg-zinc-800 border-none rounded-lg px-3 py-1.5 focus:ring-2 focus:ring-primary-500 w-44 sm:w-56 text-zinc-900 dark:text-white font-medium"
                      placeholder={t('importModal.packNamePlaceholder', 'Nazwa zestawu...')}
                    />
                  </div>

                  {questions.length === 0 ? (
                    <div className="text-center py-8 px-4 rounded-xl border border-dashed border-zinc-200 dark:border-zinc-800 text-zinc-400 text-xs">
                      {activeTab === 'manual'
                        ? t('importModal.noManualCards', 'Nie dodano jeszcze żadnych fiszek. Wypełnij pola powyżej i kliknij "Dodaj fiszkę".')
                        : t('importModal.placeholder', 'Wklej listę pytań lub kliknij "Wstaw przykład" powyżej.')}
                    </div>
                  ) : (
                    <div className="bg-zinc-50 dark:bg-zinc-950 rounded-xl border border-zinc-200 dark:border-zinc-800 overflow-hidden divide-y divide-zinc-200 dark:divide-zinc-800 max-h-56 overflow-y-auto">
                      {questions.map((q, i) => (
                        <div key={q.id} className="p-3 text-xs sm:text-sm flex items-start justify-between gap-3 group hover:bg-zinc-100/50 dark:hover:bg-zinc-900/50 transition-colors">
                          <div className="flex-1 min-w-0">
                            <div className="font-semibold text-zinc-900 dark:text-zinc-100 truncate">
                              <span className="text-zinc-400 mr-1.5">{i + 1}.</span>
                              {q.text}
                            </div>
                            <div className="text-xs text-emerald-600 dark:text-emerald-400 mt-0.5 truncate pl-4">
                              {q.answers.find(a => a.isCorrect)?.text || q.answers[0]?.text}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleRemoveQuestion(q.id)}
                            className="p-1 rounded-lg text-zinc-400 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-950/40 transition-colors shrink-0 cursor-pointer"
                            title={t('importModal.removeCard', 'Usuń fiszkę')}
                          >
                            <Trash className="w-4 h-4" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {/* Footer */}
              <div className="p-4 border-t border-zinc-200 dark:border-zinc-800 flex items-center justify-between gap-3 bg-zinc-50 dark:bg-zinc-950 shrink-0">
                <Button variant="ghost" size="sm" onClick={onClose} className="cursor-pointer">
                  {t('common.cancel', 'Anuluj')}
                </Button>
                <Button 
                  variant="primary" 
                  size="md"
                  disabled={questions.length === 0} 
                  onClick={handleImport}
                  className="cursor-pointer shadow-md shadow-primary-500/10"
                >
                  <span>
                    {questions.length > 0 
                      ? t('importModal.saveAndStart', 'Zatwierdź i przejdź do nauki ({{count}})', { count: questions.length })
                      : t('importModal.title', 'Importuj pytania')}
                  </span>
                  <ArrowRight className="w-4 h-4 ml-1.5" />
                </Button>
              </div>
            </motion.div>
          </div>
        </>
      )}
    </AnimatePresence>
  );
};
