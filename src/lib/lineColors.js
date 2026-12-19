// ETUS hatları için harita üzerinde okunabilir, birbirinden ayrışan renk paleti.
// Hat verisindeki ortak renk yerine UI'da bu palet kullanılır.
const LINE_COLORS = {
  '1A': '#E11D48',
  '1F': '#F97316',
  '1G': '#F59E0B',
  '1T': '#84CC16',
  '2A': '#22C55E',
  '2B': '#10B981',
  '3': '#06B6D4',
  '3A': '#0EA5E9',
  '3AYM': '#3B82F6',
  '3C': '#6366F1',
  '4': '#8B5CF6',
  '4A': '#A855F7',
  '5': '#D946EF',
  '5A': '#EC4899',
  '5B': '#F43F5E',
  '6': '#14B8A6',
  '6A': '#0D9488',
  '6B': '#059669',
  '7': '#65A30D',
  '7A': '#CA8A04',
  '7E': '#EA580C',
  '8': '#DC2626',
  'K1': '#475569'
};

export const getLineColor = (code, fallback = '#0D9488') =>
  LINE_COLORS[code] || fallback || '#0D9488';

// Hat rengi üzerine okunaklı (siyah/beyaz) yazı rengi seç.
const relLuminance = (hex) => {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || ''));
  if (!m) return 0;
  const n = parseInt(m[1], 16);
  const channel = (v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return (
    0.2126 * channel((n >> 16) & 255) +
    0.7152 * channel((n >> 8) & 255) +
    0.0722 * channel(n & 255)
  );
};

export const getLineInk = (hex) => {
  const L = relLuminance(hex);
  const white = 1.05 / (L + 0.05);
  const dark = (L + 0.05) / (0.05 + 0.0035);
  return dark >= white ? '#0A0D12' : '#FFFFFF';
};
