/**
 * Validação do app PUBLICADO (ex.: Netlify). Uso:
 *   DEPLOY_URL=https://seu-site.netlify.app npx playwright test -c playwright.deploy.config.ts --trace off
 * Sem DEPLOY_URL o teste é ignorado. Se houver proxy de saída (HTTPS_PROXY), o Chromium o usa.
 */
import { defineConfig, devices } from '@playwright/test';
import { resolve } from 'node:path';

const url = process.env.DEPLOY_URL ?? 'http://localhost:4173';
const proxy = process.env.HTTPS_PROXY ? { server: process.env.HTTPS_PROXY } : undefined;

export default defineConfig({
  testDir: 'tests/deploy',
  timeout: 180_000,
  expect: { timeout: 30_000 },
  workers: 1,
  reporter: [['list']],
  use: {
    baseURL: url,
    trace: 'off',
    proxy,
    launchOptions: {
      args: [
        '--use-fake-ui-for-media-stream',
        '--use-fake-device-for-media-stream',
        `--use-file-for-fake-video-capture=${resolve('tests/fixtures/generated/fake-camera.y4m')}`,
        '--enable-unsafe-swiftshader',
        '--ignore-gpu-blocklist',
      ],
    },
  },
  projects: [{ name: 'deploy', use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } } }],
});
