const palette = require('./src/constants/parking-palette.json');

const colors = Object.fromEntries(
  Object.keys(palette.light).map((name) => [
    name, { DEFAULT: palette.light[name], night: palette.dark[name] },
  ]),
);

/** @type {import('tailwindcss').Config} */
module.exports = {
  darkMode: 'media',
  content: ['./src/**/*.{js,jsx,ts,tsx}'],
  presets: [require('nativewind/preset')],
  theme: {
    extend: {
      colors: { ...colors, brand: palette.brand, onbrand: palette.onBrand },
      borderRadius: { control: '12px', panel: '16px', sheet: '28px' },
      fontSize: {
        caption: ['12px', { lineHeight: '17px' }],
        label: ['14px', { lineHeight: '20px' }],
        body: ['16px', { lineHeight: '23px' }],
        heading: ['28px', { lineHeight: '34px', letterSpacing: '-0.65px' }],
      },
    },
  },
  plugins: [],
};
