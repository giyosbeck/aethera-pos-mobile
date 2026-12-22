import { requireOptionalNativeModule } from 'expo';

import { speechEngine } from './engine';

/**
 * The mic button exists only when the phone has the speech engine. APKs up to 1.0.2 (no module), a CPU the library
 * does not cover (module present, library not loaded) or a broken module must all mean «type the order», never a crash.
 */
jest.mock('expo', () => ({ requireOptionalNativeModule: jest.fn() }));
jest.mock('expo-audio', () => ({ requestRecordingPermissionsAsync: jest.fn() }));
const native = requireOptionalNativeModule as jest.Mock;

describe('speechEngine', () => {
  it('is null on an APK without the module (1.0.2 and older)', () => {
    native.mockReturnValue(null);
    expect(speechEngine()).toBeNull();
  });
  it('is null when the library did not load on this phone', () => {
    native.mockReturnValue({ isAvailable: () => false });
    expect(speechEngine()).toBeNull();
  });
  it('is null when the module itself fails', () => {
    native.mockReturnValue({
      isAvailable: () => {
        throw new Error('broken');
      },
    });
    expect(speechEngine()).toBeNull();
  });
  it('is the module when the engine is there', () => {
    const module = { isAvailable: () => true };
    native.mockReturnValue(module);
    expect(speechEngine()).toBe(module);
  });
});
