import type { Config } from 'tailwindcss';

export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        primary: {
          50: '#e8eaf1', 100: '#dce0eb', 200: '#b0aec6', 300: '#8293ad',
          400: '#526d87', 500: '#1f2430', 600: '#2e3546', 700: '#344b65',
          800: '#293951', 900: '#1f2430',
        },
        surface: { 50: '#faf7f4', 100: '#f1ecea', 200: '#eae2de', 300: '#d7cdc9', 400: '#938b90' },
        sidebar: { DEFAULT: '#142e2b', light: '#1d3d38', hover: '#24473f', active: '#31584d' },
        ink: '#1f2430',
        muted: '#5b5a62',
        'accent-green': '#4c6165',
      },
      fontFamily: { sans: ['Inter', '-apple-system', 'BlinkMacSystemFont', 'Segoe UI', 'sans-serif'] },
      boxShadow: {
        card: '0 4px 18px rgba(31,36,48,0.07)',
        'card-hover': '0 10px 26px rgba(31,36,48,0.13)',
        glow: '0 8px 20px rgba(31,36,48,0.14)',
      },
      animation: {
        'fade-in': 'fadeIn 0.4s ease-out',
        'slide-up': 'slideUp 0.4s ease-out',
        'slide-right': 'slideRight 0.3s ease-out',
        shimmer: 'shimmer 2s infinite',
      },
      keyframes: {
        fadeIn: { '0%': { opacity: '0' }, '100%': { opacity: '1' } },
        slideUp: { '0%': { opacity: '0', transform: 'translateY(12px)' }, '100%': { opacity: '1', transform: 'translateY(0)' } },
        slideRight: { '0%': { opacity: '0', transform: 'translateX(-12px)' }, '100%': { opacity: '1', transform: 'translateX(0)' } },
        shimmer: { '0%': { backgroundPosition: '-200% 0' }, '100%': { backgroundPosition: '200% 0' } },
      },
    },
  },
  plugins: [],
} satisfies Config;
