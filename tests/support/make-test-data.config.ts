import { defineConfig, mergeConfig } from "vitest/config";
import base from "../../vitest.config";

/** `npm run test:data`: fills HL_TEST_DATA_DIR with made-up data for the browser and load tests. */
const config = mergeConfig(base, defineConfig({}));
config.test!.include = ["tests/support/make-test-data.ts"];
export default config;
