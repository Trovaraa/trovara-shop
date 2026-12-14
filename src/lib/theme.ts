export type ThemeMode = 'dark' | 'light'

export const THEME_STORAGE_KEY = 'trovara_shop_theme'

/** Use the farm website's light palette until the visitor chooses a theme. */
export const DEFAULT_THEME: ThemeMode = 'light'

export function isThemeMode(value: unknown): value is ThemeMode {
  return value === 'dark' || value === 'light'
}

export function readStoredTheme(): ThemeMode {
  try {
    const raw = localStorage.getItem(THEME_STORAGE_KEY)
    if (isThemeMode(raw)) return raw
  } catch {
    // private mode / blocked storage
  }
  return DEFAULT_THEME
}

export function applyTheme(mode: ThemeMode): void {
  const root = document.documentElement
  root.classList.toggle('dark', mode === 'dark')
  root.classList.toggle('light', mode === 'light')
  root.style.colorScheme = mode
  const meta = document.querySelector('meta[name="theme-color"]')
  if (meta) meta.setAttribute('content', mode === 'light' ? '#fcf8ee' : '#0f1612')
}

export function persistTheme(mode: ThemeMode): void {
  try {
    localStorage.setItem(THEME_STORAGE_KEY, mode)
  } catch {
    // ignore
  }
}

export function setTheme(mode: ThemeMode): void {
  applyTheme(mode)
  persistTheme(mode)
}

export function toggleTheme(): ThemeMode {
  const next: ThemeMode = getActiveTheme() === 'light' ? 'dark' : 'light'
  setTheme(next)
  return next
}

export function getActiveTheme(): ThemeMode {
  return document.documentElement.classList.contains('dark') ? 'dark' : 'light'
}
