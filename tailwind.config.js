/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    extend: {
      colors: {
        navy: {
          DEFAULT: '#0A2E4F',
          light: '#14406A',
          dark: '#061E34'
        },
        teal: {
          DEFAULT: '#1FB5A0',
          light: '#5FD0C0',
          dark: '#148A7A'
        },
        alert: {
          DEFAULT: '#F5A003',
          light: '#FFC94D',
          dark: '#B87700'
        },
        slate: {
          DEFAULT: '#F3F5F7'
        }
      },
      fontFamily: {
        sans: ['Inter', 'ui-sans-serif', 'system-ui', 'sans-serif'],
        display: ['Poppins', 'Inter', 'ui-sans-serif', 'system-ui', 'sans-serif']
      },
      minHeight: { touch: '44px' },
      minWidth: { touch: '44px' }
    }
  },
  plugins: [require('@tailwindcss/forms')]
}
