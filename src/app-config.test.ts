import { existsSync } from 'node:fs';

/**
 * Push on Android needs `google-services.json` in the build. Until it is there (and in every checkout without it) the
 * config must stay what it was: a missing file named in the config breaks `expo prebuild` for everyone.
 */
jest.mock('node:fs', () => ({ ...jest.requireActual<typeof import('node:fs')>('node:fs'), existsSync: jest.fn() }));
// eslint-disable-next-line @typescript-eslint/no-require-imports -- a CommonJS config file
const make = require('../app.config.js') as (arg: { config: object }) => { android: { googleServicesFile?: string; versionCode: number } };
const config = { android: { versionCode: 6, permissions: ['android.permission.VIBRATE'] } };

afterEach(() => delete process.env.AETHERA_STORE);

it('without the file the sideload config is app.json, unchanged', () => {
  jest.mocked(existsSync).mockReturnValue(false);
  expect(make({ config })).toBe(config);
});

it('with the file both builds carry it: the sideload APK and the Play bundle', () => {
  jest.mocked(existsSync).mockReturnValue(true);
  expect(make({ config }).android).toEqual({ ...config.android, googleServicesFile: './google-services.json' });
  process.env.AETHERA_STORE = 'play';
  expect(make({ config }).android).toMatchObject({ googleServicesFile: './google-services.json', versionCode: 1006 });
});
