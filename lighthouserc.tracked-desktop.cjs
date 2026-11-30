// The tracked page with Lighthouse's desktop settings.
const tracked = require('./lighthouserc.tracked.cjs');
const desktop = require('./lighthouserc.desktop.cjs');

module.exports = {
  ci: {
    ...tracked.ci,
    assert: desktop.ci.assert,
    collect: { ...tracked.ci.collect, settings: desktop.ci.collect.settings },
    upload: { target: 'filesystem', outputDir: '.lighthouseci/reports-tracked-desktop' },
  },
};
