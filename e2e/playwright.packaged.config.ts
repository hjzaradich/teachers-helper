import { defineConfig } from '@playwright/test';
import base from './playwright.config';

// Runs against the packaged app named by TH_APP_PATH.
export default defineConfig(base, { testMatch: 'smoke.spec.ts', testIgnore: [] });
