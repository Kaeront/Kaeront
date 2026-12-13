// Ограничитель частоты запросов по IP в рамках инстанса
const ipRequests = new Map();
const WINDOW_MS = 60_000;
const MAX_REQ_PER_MIN = 45;

// Дедупликация: если один и тот же скин уже качается прямо сейчас, ждём его
const inFlight = new Map();

function isRateLimited(ip) {
  const now = Date.now();
  const record = ipRequests.get(ip);

  if (!record || now - record.start > WINDOW_MS) {
    ipRequests.set(ip, { start: now, count: 1 });
    // Периодическая очистка старых IP, чтобы не росла память
    if (ipRequests.size > 1000) {
      for (const [key, val] of ipRequests) {
        if (now - val.start > WINDOW_MS) ipRequests.delete(key);
      }
    }
    return false;
  }

  record.count += 1;
  return record.count > MAX_REQ_PER_MIN;
}

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const { type = 'face', id } = req.query;
  const allowedTypes = new Set(['face', 'fullbodyiso']);
  if (!id || !allowedTypes.has(type)) {
    return res.status(400).json({ error: 'Invalid parameters' });
  }

  // Строго только UUID (32 hex или 36 с дефисами) — защита от спама случайными никами
  const cleanId = String(id).trim().toLowerCase();
  if (!/^[0-9a-f]{32}$|^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(cleanId)) {
    return res.status(400).json({ error: 'Invalid UUID format' });
  }

  // Проверка анти-флуда по IP
  const clientIp =
    (req.headers['x-forwarded-for'] && String(req.headers['x-forwarded-for']).split(',')[0].trim()) ||
    req.socket?.remoteAddress ||
    'unknown';

  if (isRateLimited(clientIp)) {
    res.setHeader('Retry-After', '60');
    return res.status(429).json({ error: 'Too many requests' });
  }

  const cacheKey = `${type}:${cleanId}`;
  const upstreamUrl = `https://nmsr.nickac.dev/${type}/${cleanId}`;

  try {
    let fetchPromise = inFlight.get(cacheKey);

    if (!fetchPromise) {
      fetchPromise = (async () => {
        const response = await fetch(upstreamUrl, {
          method: 'GET',
          headers: {
            'User-Agent': 'Kaeront-Proxy/1.0 (+https://kaeront.ru)'
          },
          signal: AbortSignal.timeout(8000)
        });

        if (!response.ok) {
          return { ok: false, status: response.status };
        }

        const contentType = response.headers.get('content-type') || 'image/png';
        const buffer = Buffer.from(await response.arrayBuffer());
        return { ok: true, status: 200, contentType, buffer };
      })();

      inFlight.set(cacheKey, fetchPromise);
      fetchPromise.finally(() => inFlight.delete(cacheKey));
    }

    const result = await fetchPromise;

    if (!result.ok) {
      // Кэшируем 404 на 5 минут, чтобы не долбить nmsr несуществующими UUID
      if (result.status === 404) {
        res.setHeader('Cache-Control', 'public, max-age=300, s-maxage=300');
      }
      return res.status(result.status).json({ error: 'Upstream image error' });
    }

    // 6 часов в браузере, 24 часа на CDN Vercel + фоновое обновление
    res.setHeader('Content-Type', result.contentType);
    res.setHeader('Cache-Control', 'public, max-age=21600, s-maxage=86400, stale-while-revalidate=604800');
    return res.status(200).send(result.buffer);
  } catch (err) {
    if (err.name === 'TimeoutError' || err.name === 'AbortError') {
      return res.status(504).json({ error: 'Upstream timeout' });
    }
    return res.status(502).json({ error: 'Failed to fetch skin image' });
  }
}
