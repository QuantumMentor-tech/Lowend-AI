// URL for the built-in player. The main process serves only files inside the
// configured output folder through the `lowend-media` scheme.
export const MEDIA_SCHEME = 'lowend-media';

export function mediaUrlFor(filePath: string): string {
  return `${MEDIA_SCHEME}://media/?path=${encodeURIComponent(filePath)}`;
}
