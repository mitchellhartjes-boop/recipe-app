// Apify Instagram Scraper client. Apify reads Instagram as a maintained, logged-in service
// (their accounts + proxies), returning a reel's caption, cover image, and a DIRECT video URL.
// We use it for the video/audio path: the direct video URL is a plain CDN link, so the cloud
// worker can download + process it always-on — no local PC, no yt-dlp, no datacenter-IP block.
//
// Note: Apify can read PUBLIC reels, but NOT audience-restricted ones (its accounts aren't in the
// allowed audience) — those come back as { error: 'restricted_page' } and we surface that clearly.
import { expandTikTokUrl } from './tiktok.mjs'

const ACTOR = 'apify~instagram-scraper'

// Run the actor synchronously for one reel and return the normalized fields we use.
// Throws with a clear message on restriction / no-data / HTTP errors.
export async function fetchReelViaApify(url, token, { timeoutMs = 120000 } = {}) {
  if (!token) throw new Error('APIFY_TOKEN is not set')
  const endpoint = `https://api.apify.com/v2/acts/${ACTOR}/run-sync-get-dataset-items?token=${encodeURIComponent(token)}`
  const input = { directUrls: [url], resultsType: 'details', resultsLimit: 1, addParentData: false }

  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), timeoutMs)
  let body
  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
      signal: ctrl.signal,
    })
    if (!res.ok) throw new Error(`Apify run failed (HTTP ${res.status})`)
    body = await res.json()
  } finally {
    clearTimeout(timer)
  }

  const item = Array.isArray(body) ? body[0] : null
  if (!item) throw new Error('Apify returned no data for this reel')
  if (item.error) {
    // e.g. error:'restricted_page', errorDescription:'Restricted access, only partial data available'
    const restricted = /restricted/i.test(item.error)
    throw new Error(restricted ? 'This reel is audience-restricted — only your own Instagram login can read it.' : `Apify: ${item.errorDescription || item.error}`)
  }
  return {
    caption: item.caption || '',
    videoUrl: item.videoUrl || null,
    imageUrl: item.displayUrl || null,
    author: item.ownerUsername || null,
    type: item.type || null,
  }
}

// The download link for a key-value-store record the actor saved (mediaUrls[0]).
//
// It used to arrive bare and need our token appended. If it arrives with a
// query string already on it - a signed link (?signature=...) - the old
// `${url}?token=` produced a SECOND '?', which corrupts that query. That is the
// suspected cause of the TikTok downloads that 403'd on 2026-11-29, right after
// the token outage was fixed. So: build it with URL, leave a signed link alone
// (the signature IS the access), and never hand our token to a host that isn't
// Apify's.
export function withApifyAccess(mediaUrl, token) {
  let u
  try {
    u = new URL(mediaUrl)
  } catch {
    return null
  }
  if (/(^|\.)apify\.com$/i.test(u.hostname) && !u.searchParams.has('signature') && token) {
    u.searchParams.set('token', token)
  }
  return u.toString()
}

// TikTok via Apify (clockworks/tiktok-scraper, ~$0.002/post). Output shape
// verified against a real run, not the docs:
//  - the caption is `text`
//  - with shouldDownloadVideos the file lands in Apify's key-value store and
//    `mediaUrls[0]` points at it — the record is PRIVATE, so it needs our token
//    or a signature, else the download 403s (see withApifyAccess)
//  - `videoMeta.subtitleLinks` carries TikTok's own WebVTT captions; the worker
//    uses those as the transcript and skips the paid transcription pass
const TIKTOK_ACTOR = 'clockworks~tiktok-scraper'

export async function fetchTikTokViaApify(url, token, { timeoutMs = 120000 } = {}) {
  if (!token) throw new Error('APIFY_TOKEN is not set')
  // Jobs can be queued with the share sheet's vm.tiktok.com short link; hand the
  // actor the canonical /@user/video/<id> URL instead of assuming it expands them.
  url = await expandTikTokUrl(url)
  const endpoint = `https://api.apify.com/v2/acts/${TIKTOK_ACTOR}/run-sync-get-dataset-items?token=${encodeURIComponent(token)}`
  const input = {
    postURLs: [url],
    resultsPerPage: 1,
    shouldDownloadVideos: true,
    shouldDownloadSubtitles: true,
    shouldDownloadCovers: false,
  }

  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), timeoutMs)
  let body
  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
      signal: ctrl.signal,
    })
    if (!res.ok) throw new Error(`Apify TikTok run failed (HTTP ${res.status})`)
    body = await res.json()
  } finally {
    clearTimeout(timer)
  }

  const item = Array.isArray(body) ? body[0] : null
  if (!item) throw new Error('Apify returned no data for this TikTok')
  if (item.error) throw new Error(`Apify: ${item.errorDescription || item.error}`)
  if (item.isSlideshow) throw new Error('This TikTok is a photo slideshow, not a video — screenshot the recipe instead.')

  const kvsUrl = Array.isArray(item.mediaUrls) && item.mediaUrls[0] ? item.mediaUrls[0] : null
  const vm = item.videoMeta || {}
  // Prefer English subtitles; fall back to whatever exists (the extractor can
  // handle other languages — and a wrong transcript still beats none, since the
  // frames and caption travel alongside it).
  const subs = Array.isArray(vm.subtitleLinks) ? vm.subtitleLinks : []
  const sub = subs.find((s) => /^eng/i.test(s?.language ?? '')) ?? subs[0]

  return {
    caption: item.text || '',
    videoUrl: kvsUrl ? withApifyAccess(kvsUrl, token) : null,
    imageUrl: vm.coverUrl || vm.originalCoverUrl || null,
    author: item.authorMeta?.name || null,
    subtitleUrl: sub?.downloadLink || sub?.tiktokLink || null,
  }
}

// Web page via Apify, for publishers that refuse datacenter IPs.
//
// Measured 2026-08-30 from Netlify: allrecipes/Serious Eats/Simply Recipes
// answer 402 and Food Network/The Kitchn 403, with a current Chrome UA, while
// the same URLs return 200 from a residential IP. Apify's proxy cannot be used
// from OUTSIDE their platform on our plan ("Proxy external access isn't enabled
// for your account"), but an ACTOR runs inside it, so it can use the proxy the
// ordinary way. That is why this goes through an actor rather than a proxy.
//
// cheerio crawler, not a browser: recipe pages carry their recipe in JSON-LD
// and static HTML, so paying for a headless browser buys nothing here.
const WEB_ACTOR = 'apify~website-content-crawler'

export async function fetchPageViaApify(url, token, { timeoutMs = 120000, proxyGroup } = {}) {
  if (!token) throw new Error('APIFY_TOKEN is not set')
  const endpoint = `https://api.apify.com/v2/acts/${WEB_ACTOR}/run-sync-get-dataset-items?token=${encodeURIComponent(token)}`
  const input = {
    startUrls: [{ url }],
    crawlerType: 'cheerio',
    maxCrawlDepth: 0,
    maxCrawlPages: 1,
    maxResults: 1,
    saveMarkdown: true,
    saveHtml: true,
    proxyConfiguration: proxyGroup
      ? { useApifyProxy: true, apifyProxyGroups: [proxyGroup] }
      : { useApifyProxy: true },
  }

  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), timeoutMs)
  let body
  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
      signal: ctrl.signal,
    })
    if (!res.ok) throw new Error(`Apify web run failed (HTTP ${res.status})`)
    body = await res.json()
  } finally {
    clearTimeout(timer)
  }

  // From here on the Apify call itself WORKED and it is the site that refused
  // or came back empty - the user's problem to route around, not ours. So these
  // messages are written for the user and must not name a vendor: friendlyError
  // treats any mention of Apify as an outage on our side, and that is exactly
  // how a Cloudflare-walled site used to read "a problem on our side".
  const host = (() => {
    try {
      return new URL(url).hostname.replace(/^www\./, '')
    } catch {
      return 'That site'
    }
  })()
  // Same words submit.mjs uses when it is refused directly.
  const refused = `${host} blocks apps from reading its pages. Screenshot the recipe and share the image instead — that works every time.`
  const item = Array.isArray(body) ? body[0] : null
  if (!item) {
    console.warn(`[apify] crawler returned no item for ${host}`)
    throw new Error(refused)
  }
  // The crawler reports a page it could not load rather than throwing.
  if (item.crawl?.httpStatusCode && item.crawl.httpStatusCode >= 400) {
    console.warn(`[apify] ${host} answered HTTP ${item.crawl.httpStatusCode} through the proxy`)
    throw new Error(refused)
  }
  const text = item.markdown || item.text || ''
  if (!text.trim()) {
    console.warn(`[apify] ${host} loaded with no readable text`)
    throw new Error(refused)
  }
  return { text, html: item.html || '', imageUrl: item.metadata?.image || null, title: item.metadata?.title || null }
}
