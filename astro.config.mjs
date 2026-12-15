import { defineConfig } from 'astro/config';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
	site: 'https://onebeep.nedanwr.dev',
	vite: {
		plugins: [tailwindcss()],
	},
});
