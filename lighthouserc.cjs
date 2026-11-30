// Audits a production build of the sample site with a fictional sandbox donation
// link. Lighthouse does not follow links. Reports stay on this machine.
module.exports = {
  ci: {
    collect: {
      staticDistDir: './.test-sites/dist/audit',
      numberOfRuns: 3,
      settings: { chromeFlags: '--headless=new' },
    },
    assert: {
      assertions: {
        // Mobile target: 90 or higher, with 100 the aim. Desktop requires 100
        // (see lighthouserc.desktop.cjs). Performance varies with the machine
        // running the audit, so it warns.
        'categories:performance': ['warn', { minScore: 0.9 }],
        'categories:accessibility': ['error', { minScore: 1 }],
        'categories:best-practices': ['error', { minScore: 1 }],
        'categories:seo': ['error', { minScore: 1 }],
      },
    },
    upload: { target: 'filesystem', outputDir: '.lighthouseci/reports' },
  },
};
