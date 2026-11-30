// The same audit as lighthouserc.cjs with Lighthouse's desktop settings.
const base = require('./lighthouserc.cjs');

module.exports = {
  ci: {
    ...base.ci,
    assert: {
      assertions: {
        ...base.ci.assert.assertions,
        'categories:performance': ['warn', { minScore: 1 }],
      },
    },
    collect: {
      ...base.ci.collect,
      settings: { ...base.ci.collect.settings, preset: 'desktop' },
    },
    upload: { target: 'filesystem', outputDir: '.lighthouseci/reports-desktop' },
  },
};
