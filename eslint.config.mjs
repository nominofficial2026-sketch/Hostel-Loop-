import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

export default defineConfig([
  ...nextVitals,
  ...nextTs,
  globalIgnores([
    ".next*/**",
    ".next-fresh/**",
    ".next-real/**",
    ".hostel-loop/**",
    "node_modules/**",
    ".data/**",
    "_legacy/**",
    "public/sw.js",
    "playwright-report/**",
    "test-results/**",
    // Vendored third-party source installed from the React Bits and coss ui registries.
    // Kept as shipped so upstream updates diff cleanly. See docs/THIRD_PARTY_COMPONENTS.md.
    "components/reactbits/**",
    // Swishy scenes + runtime, written by the Swishy installer; kept exactly as installed.
    "components/swishy/**",
    "lib/swishy-motion/**",
    "components/ui/button.tsx",
    "components/ui/dialog.tsx",
    "components/ui/sheet.tsx",
    "components/ui/toast.tsx",
    "components/ui/scroll-area.tsx",
    "components/ui/spinner.tsx",
  ]),
  {
    rules: {
      // Data loaders reset state at the start of fetch effects; that is intentional here.
      "react-hooks/set-state-in-effect": "off",
    },
  },
]);
