const { jestConfig } = require('@salesforce/sfdx-lwc-jest/config');

module.exports = {
    ...jestConfig,
    // The React bundles have their own Vitest runners.
    testPathIgnorePatterns: [...(jestConfig.testPathIgnorePatterns || []), '<rootDir>/force-app/main/default/uiBundles/'],
    modulePathIgnorePatterns: ['<rootDir>/.localdevserver']
};
