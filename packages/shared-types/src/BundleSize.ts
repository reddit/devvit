import { MEGABYTE, prettyPrintSize } from './Assets.js';

/**
 * Maximum protobuf-encoded size of an app version's linked bundle. Runtimes fetch linked bundles
 * from the bundle service over gRPC, and those clients reject messages larger than 32 MiB, so a
 * larger bundle can never be loaded.
 */
export const MAX_LINKED_BUNDLE_SIZE_BYTES = 32 * MEGABYTE;

/**
 * The code-carrying fields of a bundle or linked bundle. These account for nearly all of a
 * bundle's size, and both proto flavors are structurally compatible with this type.
 */
export type BundleCode = {
  readonly code: string;
  readonly sourceMap?: string | undefined;
  readonly server?: { readonly code: string; readonly sourceMap: string } | undefined;
};

/** The UTF-8 size in bytes of one code-carrying part of a bundle. */
export type BundleCodePartSize = {
  readonly label: string;
  readonly bytes: number;
};

/**
 * Returns the UTF-8 sizes of the non-empty code-carrying parts of a bundle, largest first. Their
 * sum is a lower bound on the bundle's encoded size, so it can be compared against
 * {@link MAX_LINKED_BUNDLE_SIZE_BYTES} before the bundle is linked.
 */
export function bundleCodePartSizes(bundle: Readonly<BundleCode>): BundleCodePartSize[] {
  const encoder = new TextEncoder();
  const parts: [label: string, text: string | undefined][] = [
    ['Server code', bundle.server?.code],
    ['Server source map', bundle.server?.sourceMap],
    ['App code', bundle.code],
    ['App source map', bundle.sourceMap],
  ];
  return parts
    .map(([label, text]) => ({ label, bytes: text ? encoder.encode(text).byteLength : 0 }))
    .filter((part) => part.bytes > 0)
    .sort((lhs, rhs) => rhs.bytes - lhs.bytes);
}

/**
 * Returns a developer-facing explanation of why a bundle of `bundleBytes` was rejected, including
 * a breakdown of its largest parts and suggestions for shrinking it.
 */
export function bundleTooLargeMessage(bundleBytes: number, bundle: Readonly<BundleCode>): string {
  const breakdown = bundleCodePartSizes(bundle).map(
    (part) => `  - ${part.label}: ${prettyPrintSize(part.bytes)}`
  );
  return [
    `Your app bundle is ${prettyPrintSize(bundleBytes)} (${bundleBytes} bytes), which is over the ${prettyPrintSize(MAX_LINKED_BUNDLE_SIZE_BYTES)} limit. Devvit can't load bundles this large, so this version can't be uploaded.`,
    '',
    ...(breakdown.length > 0
      ? [
          "The bundle contains your app's compiled code and source maps. Its largest parts are:",
          ...breakdown,
          '',
        ]
      : []),
    'To shrink your bundle:',
    '  - Avoid importing large files (JSON data, images, fonts, WASM, etc.) into your server code; serve them as static client assets or store the data elsewhere.',
    "  - Remove dependencies your server doesn't use, or replace large ones with lighter alternatives.",
    '  - Enable minification in your server build.',
    '  - Keep source maps small: don\'t inline them into your code, and consider turning off "sourcesContent".',
  ].join('\n');
}
