export const Colors = {
  primary: '#4F46E5',
  primaryDark: '#312E81',
  primaryDeep: '#1E1B4B',
  primarySoft: '#EEF2FF',
  darkNavy: '#1E1B4B',
  surfaceWhite: '#FFFFFF',
  surfaceMuted: '#F1F5F9',
  backgroundLight: '#F8FAFC',
  bgGradient: ['#FFFFFF', '#F5F6FC', '#EDF0F9'] as const,
  bgImageFade: ['rgba(255, 255, 255, 0)', 'rgba(255, 255, 255, 0.55)', '#EDF0F9'] as const,
  headerGradient: ['#1E1B4B', '#312E81', '#4338CA'] as const,
  borderLight: '#E2E8F0',
  borderCard: '#E5E7EB',
  textPrimary: '#0F172A',
  textSecondary: '#64748B',
  textMuted: '#475569',
  success: '#059669',
  successSoft: 'rgba(5, 150, 105, 0.1)',
  error: '#DC2626',
  errorSoft: 'rgba(220, 38, 38, 0.08)',
  warning: '#D97706',
  info: '#1E1B4B',
  onDarkFillStrong: 'rgba(255, 255, 255, 0.2)',
  onDarkBorder: 'rgba(255, 255, 255, 0.35)',
  onDarkText: 'rgba(255, 255, 255, 0.8)',
  onDarkImageTint: 'rgba(255, 255, 255, 0.18)',
  onAccentFill: 'rgba(255, 255, 255, 0.28)',
  scrim: 'rgba(15, 23, 42, 0.5)',
} as const;

export const Radius = {
  sm: 10,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 24,
  pill: 999,
} as const;

export const Spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 24,
  xxxl: 32,
} as const;

export const FontSize = {
  xs: 11,
  sm: 12,
  md: 13,
  lg: 14,
  xl: 15,
  xxl: 16,
  xxxl: 18,
  title: 20,
  heading: 22,
  display: 30,
} as const;

export const FontWeight = {
  regular: '400',
  medium: '500',
  semibold: '600',
} as const;
