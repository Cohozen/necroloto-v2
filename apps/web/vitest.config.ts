import { fileURLToPath, URL } from 'node:url';
import { defineConfig } from 'vitest/config';

// Standalone from vite.config.ts on purpose: the unit tests target pure functions, so the
// router, Tailwind and PWA plugins stay out of the run.
// Pin the timezone so the local-time formatting (Intl, getFullYear) is deterministic.
process.env.TZ = 'Europe/Paris';

export default defineConfig({
    resolve: {
        alias: {
            '@': fileURLToPath(new URL('./src', import.meta.url)),
        },
    },
    test: {
        environment: 'node',
        include: ['src/**/*.test.ts'],
        exclude: ['e2e/**', 'node_modules/**'],
    },
});
