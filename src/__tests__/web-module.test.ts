// Bundlers (Metro, webpack) pick ExpoAdvancedProtectionModule.web.ts for web builds.
// This checks that file directly: it must provide no native module.
import webModule from '../ExpoAdvancedProtectionModule.web';

describe('web module file', () => {
  it('has no native module', () => {
    expect(webModule).toBeNull();
  });
});
