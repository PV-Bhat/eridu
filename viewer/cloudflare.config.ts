import { defineConfig } from "cf/config";

export default defineConfig({
  accountId: "690880226ad72a11bc1dd11c5ffe9962",
  worker: {
    name: "openeridu",
    compatibilityDate: "2026-12-21",
    workersDev: true,
    assets: {
      notFoundHandling: "single-page-application",
    },
    domains: ["openeridu.com", "www.openeridu.com"],
    observability: {
      enabled: true,
      traces: {
        enabled: true,
      },
    },
  },
});
