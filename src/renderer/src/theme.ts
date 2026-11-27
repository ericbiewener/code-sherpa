import type { ThemeColors } from '../../shared/themes'

export function themeVariables(colors: ThemeColors) {
  return Object.fromEntries(Object.entries(colors).map(([key, color]) => [`--${key}`, color]))
}
