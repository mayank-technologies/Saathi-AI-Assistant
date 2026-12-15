export type ThemeId =
  | 'cyberpunk-neon'
  | 'space-galaxy'
  | 'matrix-green'
  | 'luxury-black'
  | 'romantic-night'
  | 'minimal-dark';

export interface SaathiTheme {
  id: ThemeId;
  name: string;
  subtitle: string;
  bg: string;
  surface: string;
  surfaceElevated: string;
  primary: string;
  primaryText: string;
  text: string;
  textMuted: string;
  border: string;
  radius: string;
  userBubbleBg: string;
  userBubbleText: string;
  assistantBubbleBg: string;
}

export const SAATHI_THEMES: SaathiTheme[] = [
  {
    id: 'cyberpunk-neon',
    name: 'Cyberpunk Neon',
    subtitle: 'Electric Magenta',
    bg: 'oklch(0.13 0.04 290)',
    surface: 'oklch(0.18 0.05 290)',
    surfaceElevated: 'oklch(0.22 0.055 290)',
    primary: 'oklch(0.72 0.27 305)',
    primaryText: 'oklch(0.12 0.03 305)',
    text: 'oklch(0.96 0.01 290)',
    textMuted: 'oklch(0.73 0.03 290)',
    border: 'oklch(0.30 0.05 290)',
    radius: '0.875rem',
    userBubbleBg: 'oklch(0.72 0.27 305)',
    userBubbleText: 'oklch(0.11 0.03 305)',
    assistantBubbleBg: 'oklch(0.19 0.05 290)',
  },
  {
    id: 'space-galaxy',
    name: 'Space Galaxy',
    subtitle: 'Cosmic Violet',
    bg: 'oklch(0.10 0.03 260)',
    surface: 'oklch(0.15 0.04 260)',
    surfaceElevated: 'oklch(0.19 0.045 260)',
    primary: 'oklch(0.70 0.24 285)',
    primaryText: 'oklch(0.11 0.03 285)',
    text: 'oklch(0.96 0.01 260)',
    textMuted: 'oklch(0.74 0.03 260)',
    border: 'oklch(0.28 0.04 260)',
    radius: '1.0rem',
    userBubbleBg: 'oklch(0.70 0.24 285)',
    userBubbleText: 'oklch(0.11 0.03 285)',
    assistantBubbleBg: 'oklch(0.16 0.04 260)',
  },
  {
    id: 'matrix-green',
    name: 'Matrix Green',
    subtitle: 'Phosphor Terminal',
    bg: 'oklch(0.10 0.02 145)',
    surface: 'oklch(0.14 0.03 145)',
    surfaceElevated: 'oklch(0.18 0.035 145)',
    primary: 'oklch(0.82 0.26 145)',
    primaryText: 'oklch(0.11 0.03 145)',
    text: 'oklch(0.95 0.02 145)',
    textMuted: 'oklch(0.74 0.04 145)',
    border: 'oklch(0.26 0.04 145)',
    radius: '0.5rem',
    userBubbleBg: 'oklch(0.82 0.26 145)',
    userBubbleText: 'oklch(0.10 0.03 145)',
    assistantBubbleBg: 'oklch(0.15 0.03 145)',
  },
  {
    id: 'luxury-black',
    name: 'Luxury Black',
    subtitle: 'Champagne Gold',
    bg: 'oklch(0.08 0 0)',
    surface: 'oklch(0.13 0.01 80)',
    surfaceElevated: 'oklch(0.17 0.015 80)',
    primary: 'oklch(0.82 0.16 85)',
    primaryText: 'oklch(0.12 0.02 85)',
    text: 'oklch(0.96 0.01 85)',
    textMuted: 'oklch(0.74 0.02 85)',
    border: 'oklch(0.25 0.02 80)',
    radius: '0.5rem',
    userBubbleBg: 'oklch(0.82 0.16 85)',
    userBubbleText: 'oklch(0.12 0.02 85)',
    assistantBubbleBg: 'oklch(0.14 0.01 80)',
  },
  {
    id: 'romantic-night',
    name: 'Romantic Night',
    subtitle: 'Ruby Rose',
    bg: 'oklch(0.13 0.04 0)',
    surface: 'oklch(0.17 0.05 0)',
    surfaceElevated: 'oklch(0.21 0.055 0)',
    primary: 'oklch(0.72 0.24 15)',
    primaryText: 'oklch(0.12 0.03 15)',
    text: 'oklch(0.96 0.01 10)',
    textMuted: 'oklch(0.75 0.03 10)',
    border: 'oklch(0.29 0.05 0)',
    radius: '1.25rem',
    userBubbleBg: 'oklch(0.72 0.24 15)',
    userBubbleText: 'oklch(0.12 0.03 15)',
    assistantBubbleBg: 'oklch(0.18 0.05 0)',
  },
  {
    id: 'minimal-dark',
    name: 'Minimal Dark',
    subtitle: 'Monochrome Slate',
    bg: 'oklch(0.16 0.005 250)',
    surface: 'oklch(0.21 0.005 250)',
    surfaceElevated: 'oklch(0.25 0.008 250)',
    primary: 'oklch(0.78 0.04 250)',
    primaryText: 'oklch(0.14 0.01 250)',
    text: 'oklch(0.96 0.004 250)',
    textMuted: 'oklch(0.75 0.01 250)',
    border: 'oklch(0.31 0.008 250)',
    radius: '0.625rem',
    userBubbleBg: 'oklch(0.78 0.04 250)',
    userBubbleText: 'oklch(0.14 0.01 250)',
    assistantBubbleBg: 'oklch(0.22 0.006 250)',
  },
];

export const THEME_MAP: Record<ThemeId, SaathiTheme> = SAATHI_THEMES.reduce(
  (acc, item) => {
    acc[item.id] = item;
    return acc;
  },
  {} as Record<ThemeId, SaathiTheme>,
);

export function getThemeById(id: string | undefined): SaathiTheme {
  return THEME_MAP[(id as ThemeId)] ?? SAATHI_THEMES[0];
}
