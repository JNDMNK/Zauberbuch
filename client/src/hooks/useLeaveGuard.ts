import { useCallback, useEffect, useRef } from 'react';

/**
 * Zurück im Browser abfangen, solange eine bildschirmfüllende Ansicht offen ist. Dafür liegt ein zweiter Eintrag mit
 * derselben Adresse im Verlauf. onBack liefert wahr, wenn die Ansicht sich dabei schließt; sonst bleibt sie offen.
 * Das Ergebnis schließt die Ansicht auf anderem Weg: Es nimmt den Eintrag wieder weg und ruft dann `then` auf.
 */
export function useLeaveGuard(onBack: () => boolean): (then: () => void) => void {
  const back = useRef(onBack);
  back.current = onBack;
  const armed = useRef(false);
  useEffect(() => {
    const here = window.location.href;
    const push = () => window.history.pushState({ ...window.history.state, guard: true }, '');
    // im Entwicklungsmodus läuft der Effekt zweimal, der Eintrag steht dann schon da
    if (!window.history.state?.guard) push();
    armed.current = true;
    const pop = () => {
      if (!armed.current || window.location.href !== here) return;
      if (back.current()) armed.current = false;
      else push();
    };
    window.addEventListener('popstate', pop);
    return () => {
      armed.current = false;
      window.removeEventListener('popstate', pop);
    };
  }, []);
  return useCallback((then) => {
    if (!window.history.state?.guard) return then();
    armed.current = false;
    window.addEventListener('popstate', () => then(), { once: true });
    window.history.back();
  }, []);
}
