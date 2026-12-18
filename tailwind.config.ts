import type { Config } from "tailwindcss";

const config: Config = {
  content: [
    "./pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./components/**/*.{js,ts,jsx,tsx,mdx}",
    "./app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      fontFamily: {
        javanese: ['var(--font-javanese)', 'serif'],
        vintage: ['var(--font-vintage)', 'serif'],
      },
      colors: {
        disposable: {
          yellow: '#f4c542',
          dark: '#1a1815',
          amber: '#e69a28',
          cream: '#f9f6f0',
        },
      },
    },
  },
  plugins: [],
};
export default config;
