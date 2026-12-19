// Cloudflare Pages Function for the /catalog/* branch.
//
// Serves enriched OpenGraph tags when a social crawler requests a product URL
// (/catalog/:categoryId/product/:productId). Normal browsers always fall
// through to the Angular SPA untouched via context.next().

const PRODUCT_PATH_RE = /^\/catalog\/([^/]+)\/product\/([^/]+)\/?$/;
const SOCIAL_CRAWLER_RE = /(WhatsApp|facebookexternalhit|Facebot|Twitterbot|TelegramBot|LinkedInBot|Discordbot|Slackbot)/i;
const SITE_NAME = "L'Essence de Cerise";
const FALLBACK_LOGO_PATH = '/assets/images/logo2.webp';
const DESCRIPTION_MAX_LENGTH = 160;
const API_TIMEOUT_MS = 3000;

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function isSocialCrawler(userAgent) {
  return SOCIAL_CRAWLER_RE.test(userAgent || '');
}

function formatPrice(value) {
  const price = Number(value);
  return Number.isFinite(price) ? price.toFixed(2) : '0.00';
}

function truncateDescription(text) {
  if (text.length <= DESCRIPTION_MAX_LENGTH) {
    return text;
  }
  return `${text.slice(0, DESCRIPTION_MAX_LENGTH - 3).trimEnd()}...`;
}

function buildDescription(rawDescription, productName) {
  const cleaned = String(rawDescription || '').replace(/\s+/g, ' ').trim();
  const fallback = `Descubre ${productName} en ${SITE_NAME}. Pide por WhatsApp y recíbelo con amor.`;
  return truncateDescription(cleaned || fallback);
}

function resolveImageUrl(images, origin) {
  const fallbackImage = `${origin}${FALLBACK_LOGO_PATH}`;
  const candidates = Array.isArray(images)
    ? images.filter(image => image && typeof image.url === 'string' && image.url.trim() !== '')
    : [];

  if (candidates.length === 0) {
    return fallbackImage;
  }

  const ordered = [...candidates].sort((a, b) => {
    if (Boolean(a.isPrimary) !== Boolean(b.isPrimary)) {
      return a.isPrimary ? -1 : 1;
    }
    return (Number(a.order) || 0) - (Number(b.order) || 0);
  });

  const image = ordered[0];
  const variants = Array.isArray(image.variants) ? image.variants : [];
  const variant800 = variants.find(
    variant => variant && Number(variant.width) === 800 && typeof variant.url === 'string' && variant.url.trim() !== ''
  );
  const selectedUrl = variant800 ? variant800.url.trim() : image.url.trim();

  try {
    const resolved = new URL(selectedUrl, origin);
    if (resolved.protocol === 'http:' || resolved.protocol === 'https:') {
      return resolved.toString();
    }
  } catch {
    // Fall through to the brand logo.
  }

  return fallbackImage;
}

function buildMetaTags({ title, description, image, canonicalUrl }) {
  return [
    '<meta property="og:type" content="product">',
    `<meta property="og:title" content="${escapeHtml(title)}">`,
    `<meta property="og:description" content="${escapeHtml(description)}">`,
    `<meta property="og:image" content="${escapeHtml(image)}">`,
    `<meta property="og:url" content="${escapeHtml(canonicalUrl)}">`,
    `<meta name="description" content="${escapeHtml(description)}">`,
    '<meta name="twitter:card" content="summary_large_image">'
  ].join('\n');
}

function injectHeadTags(response, title, metaTagsHtml) {
  const contentType = response.headers.get('content-type') || '';
  if (!contentType.toLowerCase().includes('text/html')) {
    return response;
  }

  return new HTMLRewriter()
    .on('title', {
      element(element) {
        element.setInnerContent(escapeHtml(title), { html: true });
      }
    })
    .on('meta', {
      element(element) {
        const property = (element.getAttribute('property') || '').toLowerCase();
        const name = (element.getAttribute('name') || '').toLowerCase();
        if (property.startsWith('og:') || name === 'description' || name === 'twitter:card') {
          element.remove();
        }
      }
    })
    .on('head', {
      element(element) {
        element.append(metaTagsHtml, { html: true });
      }
    })
    .transform(response);
}

async function fetchProduct(apiUrl, productId) {
  const response = await fetch(`${apiUrl}/products/${encodeURIComponent(productId)}`, {
    headers: { accept: 'application/json' },
    signal: AbortSignal.timeout(API_TIMEOUT_MS)
  });

  if (!response.ok) {
    return null;
  }

  const product = await response.json();
  return product && typeof product === 'object' ? product : null;
}

export async function onRequest(context) {
  const { request } = context;
  const url = new URL(request.url);
  const match = PRODUCT_PATH_RE.exec(url.pathname);
  const userAgent = request.headers.get('user-agent') || '';

  if (!match || !isSocialCrawler(userAgent)) {
    return context.next();
  }

  let productId;
  try {
    productId = decodeURIComponent(match[2]);
  } catch {
    return context.next();
  }

  const rawApiUrl = context.env && typeof context.env.API_URL === 'string' ? context.env.API_URL.trim() : '';
  if (!rawApiUrl) {
    return context.next();
  }
  const apiUrl = rawApiUrl.replace(/\/+$/, '');

  let product;
  try {
    product = await fetchProduct(apiUrl, productId);
  } catch {
    return context.next();
  }

  const name = product ? String(product.name || '').trim() : '';
  if (!product || !name || product.isActive === false) {
    return context.next();
  }

  const finalPrice = formatPrice(product.discountPrice ?? product.price);
  const title = `${name} — $${finalPrice} | ${SITE_NAME}`;
  const description = buildDescription(product.description, name);
  const origin = url.origin;
  const image = resolveImageUrl(product.images, origin);
  const canonicalPath = url.pathname.replace(/\/+$/, '') || '/';
  const canonicalUrl = `${origin}${canonicalPath}`;
  const metaTags = buildMetaTags({ title, description, image, canonicalUrl });

  const baseResponse = await context.next();
  if (!baseResponse || !baseResponse.ok) {
    return baseResponse;
  }

  return injectHeadTags(baseResponse, title, metaTags);
}
