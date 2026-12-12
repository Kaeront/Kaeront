export default async function handler(req, res) {
  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  // type: 'face' или 'fullbodyiso'
  // id: raw_id / uuid / username
  const { type = 'face', id } = req.query;

  const allowedTypes = new Set(['face', 'fullbodyiso']);
  if (!id || !allowedTypes.has(type)) {
    return res.status(400).json({ error: 'Invalid parameters' });
  }

  // Простая проверка формата идентификатора (UUID, hex или никнейм)
  const cleanId = String(id).trim();
  if (!/^[a-zA-Z0-9_-]{1,36}$/.test(cleanId)) {
    return res.status(400).json({ error: 'Invalid player identifier' });
  }

  const upstreamUrl = `https://nmsr.nickac.dev/${type}/${encodeURIComponent(cleanId)}`;

  try {
    const response = await fetch(upstreamUrl, {
      method: 'GET',
      headers: {
        'User-Agent': 'Kaeront-Proxy/1.0'
      },
      signal: AbortSignal.timeout(8000)
    });

    if (!response.ok) {
      return res.status(response.status).json({ error: 'Upstream image error' });
    }

    const contentType = response.headers.get('content-type') || 'image/png';
    const buffer = Buffer.from(await response.arrayBuffer());

    // Кэшируем картинку на CDN Vercel и в браузере (например, на 1 час)
    res.setHeader('Content-Type', contentType);
    res.setHeader('Cache-Control', 'public, max-age=3600, s-maxage=3600, stale-while-revalidate=86400');
    return res.status(200).send(buffer);
  } catch (err) {
    if (err.name === 'TimeoutError' || err.name === 'AbortError') {
      return res.status(504).json({ error: 'Upstream timeout' });
    }
    return res.status(502).json({ error: 'Failed to fetch skin image' });
  }
}
