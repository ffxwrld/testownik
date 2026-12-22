import { supabase } from '../lib/supabase';

interface FunctionErrorContext {
  context?: {
    json?: () => Promise<{ message?: string }>;
  };
}

export async function generateHint(question: string, options: string[], language: string = 'pl'): Promise<string> {
  if (!navigator.onLine) {
    throw new Error('OFFLINE');
  }

  try {
    const { data, error } = await supabase.functions.invoke('generate-hint', {
      body: { question, options, language },
    });

    if (error) {
      // Extract custom error message from Edge Function (e.g. Rate limits / Cooldown)
      try {
        const ctxError = error as unknown as FunctionErrorContext;
        if (typeof ctxError.context?.json === 'function') {
          const errBody = await ctxError.context.json();
          if (errBody?.message) {
            throw new Error(errBody.message);
          }
        }
      } catch (parseErr: unknown) {
        if (parseErr instanceof Error && parseErr.message && parseErr.message !== 'Błąd serwera. Spróbuj ponownie później.') {
          throw parseErr;
        }
      }
      console.error('Supabase function error:', error);
      throw new Error('Błąd serwera. Spróbuj ponownie później.');
    }

    if (data?.error) {
      console.error('API error:', data.error);
      throw new Error(data.message || 'Błąd serwera. Spróbuj ponownie później.');
    }

    return data?.hint || 'Brak podpowiedzi.';
  } catch (err: unknown) {
    if (err instanceof Error) {
      if (err.message === 'OFFLINE') throw err;
      if (err.message && err.message !== 'Nie udało się pobrać podpowiedzi.') {
        throw err;
      }
    }
    console.error('generateHint fetch error:', err);
    throw new Error('Nie udało się pobrać podpowiedzi.');
  }
}
