/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        burgundy: {
          DEFAULT: '#641C32',
          dark: '#4B1425',
          light: '#7E2742',
          muted: '#F6ECEF',
        },
        champagne: {
          DEFAULT: '#D6B56D',
          dark: '#B8954A',
          light: '#EAD7AA',
          muted: '#FBF6EA',
        },
        charcoal: {
          DEFAULT: '#202020',
          soft: '#3A3A3A',
          muted: '#5C5C5C',
        },
        warmwhite: '#FAF8F4',
        lightgrey: '#F0F0F0',
      },
      fontFamily: {
        serif: ['"Playfair Display"', 'Georgia', 'serif'],
        sans: ['"Plus Jakarta Sans"', 'Inter', 'system-ui', 'sans-serif'],
      },
      boxShadow: {
        card: '0 4px 20px -2px rgba(32, 32, 32, 0.06), 0 2px 8px -2px rgba(100, 28, 50, 0.04)',
        ticket: '0 10px 35px -5px rgba(100, 28, 50, 0.14), 0 4px 12px -4px rgba(32, 32, 32, 0.08)',
      },
    },
  },
  plugins: [],
};
