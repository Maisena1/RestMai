export type Theme = 'light' | 'dark';

const THEME_KEY = 'restmai.theme';

/** Tema guardado en este dispositivo (Claro por defecto). */
export function readTheme(): Theme {
  try {
    const stored = window.localStorage.getItem(THEME_KEY);
    if (stored === 'light' || stored === 'dark') return stored;
  } catch {
    // Sin storage: Claro.
  }
  return 'light';
}

export function applyTheme(theme: Theme): void {
  document.documentElement.dataset.theme = theme;
}

export function setTheme(theme: Theme): void {
  applyTheme(theme);
  try {
    window.localStorage.setItem(THEME_KEY, theme);
  } catch {
    // Sin storage el tema dura lo que la pestaña.
  }
}
