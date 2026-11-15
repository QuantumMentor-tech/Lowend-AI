// Free stock photo providers. Both licences allow commercial reuse without
// attribution; the licence name and the item's page URL are recorded per asset.
import type { ProviderAdapter, ProviderRequest } from '../types';
import { ProviderError, httpError } from '../errors';

type StockRequest = Extract<ProviderRequest, { kind: 'stock' }>;

function requireQuery(request: StockRequest): string {
  const query = request.query.trim();
  if (!query) {
    throw new ProviderError({
      code: 'bad_request',
      provider: 'stock',
      message: 'No search text for this scene',
      retryable: false,
    });
  }
  return query;
}

function imageMimeFromUrl(url: string): string {
  const clean = url.split('?')[0].toLowerCase();
  if (clean.endsWith('.png')) return 'image/png';
  if (clean.endsWith('.webp')) return 'image/webp';
  if (clean.endsWith('.gif')) return 'image/gif';
  return 'image/jpeg';
}

async function download(ctx: Parameters<ProviderAdapter['run']>[1], url: string): Promise<Uint8Array> {
  const res = await ctx.fetch(url, { method: 'GET', headers: {}, signal: ctx.signal });
  if (!res.ok) throw httpError(ctx.offering.provider, res.status, 'could not download the chosen image');
  if (!res.arrayBuffer) {
    throw new ProviderError({
      code: 'unsupported',
      provider: ctx.offering.provider,
      message: 'The HTTP client cannot download binary data',
      retryable: false,
    });
  }
  return new Uint8Array(await res.arrayBuffer());
}

interface PixabayHit {
  id?: number;
  pageURL?: string;
  largeImageURL?: string;
  webformatURL?: string;
  imageWidth?: number;
  imageHeight?: number;
  user?: string;
  tags?: string;
}

export const pixabayAdapter: ProviderAdapter = {
  api: 'pixabay',
  kind: 'stock',
  async run(request, ctx) {
    if (request.kind !== 'stock') {
      throw new ProviderError({ code: 'unsupported', provider: 'pixabay', message: 'Stock adapter only' });
    }
    const query = requireQuery(request);
    const count = Math.min(20, Math.max(1, request.count ?? 1));
    const url =
      ctx.provider.baseUrl +
      '/?key=' +
      encodeURIComponent(ctx.apiKey) +
      '&q=' +
      encodeURIComponent(query) +
      '&image_type=photo&safesearch=true&per_page=' +
      count;

    const res = await ctx.fetch(url, { method: 'GET', headers: {}, signal: ctx.signal });
    const body = await res.text();
    if (!res.ok) throw httpError('pixabay', res.status, body);

    let json: { hits?: PixabayHit[] };
    try {
      json = JSON.parse(body);
    } catch {
      throw new ProviderError({ code: 'server', provider: 'pixabay', message: 'Pixabay returned non-JSON' });
    }
    const hit = json.hits?.[0];
    const imageUrl = hit?.largeImageURL ?? hit?.webformatURL;
    if (!hit || !imageUrl) {
      throw new ProviderError({
        code: 'bad_request',
        provider: 'pixabay',
        message: 'No reusable photo matched "' + query + '"',
        retryable: false,
      });
    }
    if (!hit.pageURL) {
      // Without a source page we cannot record provenance, so we refuse the item.
      throw new ProviderError({
        code: 'unsupported',
        provider: 'pixabay',
        message: 'Pixabay result has no source URL; refusing to use it',
        retryable: false,
      });
    }

    const bytes = await download(ctx, imageUrl);
    const mime = imageMimeFromUrl(imageUrl);
    return {
      binary: { bytes, mime },
      asset: {
        uri: imageUrl,
        mime,
        meta: {
          license: 'Pixabay Content License',
          licenseUrl: 'https://pixabay.com/service/license-summary/',
          sourceUrl: hit.pageURL,
          width: hit.imageWidth ?? null,
          height: hit.imageHeight ?? null,
          credit: hit.user ?? null,
          tags: hit.tags ?? null,
          reuseAllowed: true,
        },
      },
      usage: { units: 1, unit: 'clip' },
    };
  },
};

interface PexelsPhoto {
  id?: number;
  url?: string;
  photographer?: string;
  alt?: string;
  src?: { original?: string; large2x?: string; landscape?: string };
  width?: number;
  height?: number;
}

export const pexelsAdapter: ProviderAdapter = {
  api: 'pexels',
  kind: 'stock',
  async run(request, ctx) {
    if (request.kind !== 'stock') {
      throw new ProviderError({ code: 'unsupported', provider: 'pexels', message: 'Stock adapter only' });
    }
    const query = requireQuery(request);
    const count = Math.min(20, Math.max(1, request.count ?? 1));
    const url =
      ctx.provider.baseUrl +
      '/search?query=' +
      encodeURIComponent(query) +
      '&per_page=' +
      count +
      '&orientation=landscape';

    const res = await ctx.fetch(url, {
      method: 'GET',
      headers: { Authorization: ctx.apiKey },
      signal: ctx.signal,
    });
    const body = await res.text();
    if (!res.ok) throw httpError('pexels', res.status, body);

    let json: { photos?: PexelsPhoto[] };
    try {
      json = JSON.parse(body);
    } catch {
      throw new ProviderError({ code: 'server', provider: 'pexels', message: 'Pexels returned non-JSON' });
    }
    const photo = json.photos?.[0];
    const imageUrl = photo?.src?.large2x ?? photo?.src?.landscape ?? photo?.src?.original;
    if (!photo || !imageUrl || !photo.url) {
      throw new ProviderError({
        code: 'bad_request',
        provider: 'pexels',
        message: 'No reusable photo matched "' + query + '"',
        retryable: false,
      });
    }

    const bytes = await download(ctx, imageUrl);
    const mime = imageMimeFromUrl(imageUrl);
    return {
      binary: { bytes, mime },
      asset: {
        uri: imageUrl,
        mime,
        meta: {
          license: 'Pexels License',
          licenseUrl: 'https://www.pexels.com/license/',
          sourceUrl: photo.url,
          width: photo.width ?? null,
          height: photo.height ?? null,
          credit: photo.photographer ?? null,
          alt: photo.alt ?? null,
          reuseAllowed: true,
        },
      },
      usage: { units: 1, unit: 'clip' },
    };
  },
};
