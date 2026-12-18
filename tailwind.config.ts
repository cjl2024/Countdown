import type { Config } from 'tailwindcss'

// Tailwind CSS v4 以 CSS-first 配置为主；此文件保留给内容扫描与将来扩展主题 token。
const config: Config = {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: { extend: {} },
  plugins: [],
}

export default config
