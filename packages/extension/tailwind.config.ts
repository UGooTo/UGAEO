import { dirname, resolve } from 'path'
import { fileURLToPath } from 'url'

const packageDir = dirname(fileURLToPath(import.meta.url))

/** @type {import('tailwindcss').Config} */
export default {
  // 用绝对路径，避免从仓库根目录构建时按 cwd 解析导致扫描不到类名
  content: [
    resolve(packageDir, './src/**/*.{js,ts,jsx,tsx}'),
  ],
  theme: {
    extend: {
      colors: {
        border: "hsl(var(--border))",
        input: "hsl(var(--input))",
        ring: "hsl(var(--ring))",
        background: "hsl(var(--background))",
        foreground: "hsl(var(--foreground))",
        ocean: {
          DEFAULT: "hsl(var(--ocean))",
          soft: "hsl(var(--ocean-soft))",
        },
        skydeep: {
          DEFAULT: "hsl(var(--sky-deep))",
          soft: "hsl(var(--sky-deep-soft))",
        },
        navy: "hsl(var(--navy))",
        success: "hsl(var(--success))",
        warning: "hsl(var(--warning))",
        primary: {
          DEFAULT: "hsl(var(--primary))",
          foreground: "hsl(var(--primary-foreground))",
        },
        secondary: {
          DEFAULT: "hsl(var(--secondary))",
          foreground: "hsl(var(--secondary-foreground))",
        },
        destructive: {
          DEFAULT: "hsl(var(--destructive))",
          foreground: "hsl(var(--destructive-foreground))",
        },
        muted: {
          DEFAULT: "hsl(var(--muted))",
          foreground: "hsl(var(--muted-foreground))",
        },
        accent: {
          DEFAULT: "hsl(var(--accent))",
          foreground: "hsl(var(--accent-foreground))",
        },
        popover: {
          DEFAULT: "hsl(var(--popover))",
          foreground: "hsl(var(--popover-foreground))",
        },
        card: {
          DEFAULT: "hsl(var(--card))",
          foreground: "hsl(var(--card-foreground))",
        },
      },
      borderRadius: {
        lg: "var(--radius)",
        md: "calc(var(--radius) - 2px)",
        sm: "calc(var(--radius) - 4px)",
      },
      boxShadow: {
        card: "0 1px 2px hsl(215 56% 15% / 0.04), 0 10px 30px -22px hsl(215 56% 15% / 0.28)",
        float: "0 18px 44px -24px hsl(204 90% 42% / 0.55)",
        glow: "0 0 0 1px hsl(204 90% 42% / 0.16), 0 12px 30px -16px hsl(204 90% 42% / 0.55)",
      },
    },
  },
  plugins: [],
}
