// The same audit for a tracked page, which fetches made-up totals from a second
// local address. This is the fuller of the two pages.
const base = require('./lighthouserc.cjs');

module.exports = {
  ci: {
    ...base.ci,
    collect: {
      url: ['http://localhost:4407/'],
      startServerCommand: 'node scripts/serve-audit.ts',
      startServerReadyPattern: 'ready',
      numberOfRuns: 3,
      settings: base.ci.collect.settings,
    },
    upload: { target: 'filesystem', outputDir: '.lighthouseci/reports-tracked' },
  },
};
