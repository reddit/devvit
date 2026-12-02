import { MEGABYTE } from './Assets.js';
import {
  bundleCodePartSizes,
  bundleTooLargeMessage,
  MAX_LINKED_BUNDLE_SIZE_BYTES,
} from './BundleSize.js';

test('the linked bundle limit matches the 32 MiB gRPC receive limit', () => {
  expect(MAX_LINKED_BUNDLE_SIZE_BYTES).toBe(32 * 1024 * 1024);
});

test.each([
  {
    name: 'omits empty parts and sorts largest first',
    bundle: { code: 'ab', sourceMap: undefined, server: { code: 'abcd', sourceMap: '' } },
    want: [
      { label: 'Server code', bytes: 4 },
      { label: 'App code', bytes: 2 },
    ],
  },
  {
    name: 'counts UTF-8 bytes rather than UTF-16 code units',
    bundle: { code: '', sourceMap: '😀' },
    want: [{ label: 'App source map', bytes: 4 }],
  },
  {
    name: 'returns nothing for an empty bundle',
    bundle: { code: '' },
    want: [],
  },
])('bundleCodePartSizes $name', ({ bundle, want }) => {
  expect(bundleCodePartSizes(bundle)).toStrictEqual(want);
});

test('bundleTooLargeMessage explains the size, breakdown, and fixes', () => {
  const message = bundleTooLargeMessage(40 * MEGABYTE, {
    code: 'x',
    server: { code: 'abc', sourceMap: 'ab' },
  });
  expect(message).toMatch(
    /^Your app bundle is 40MB \(41943040 bytes\), which is over the 32MB limit\./
  );
  expect(message).toContain('  - Server code: 3B\n  - Server source map: 2B\n  - App code: 1B');
  expect(message).toContain('To shrink your bundle:');
});
