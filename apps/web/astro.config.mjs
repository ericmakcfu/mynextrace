import { defineConfig } from 'astro/config';

const base = process.env.PUBLIC_BASE_PATH ?? '/mynextrace';

export default defineConfig({
  output: 'static',
  site: 'https://ericmakcfu.github.io',
  base,
});
