import https from 'https';

const LW_CLIENT_ID = process.env.LW_CLIENT_ID || '5f749e4f284da62ba6663432';
const LW_CLIENT_SECRET = process.env.LW_CLIENT_SECRET || '7WbrdBNnOn6zhVF4CJ5bg8dYUO31MBYRkTFZKDU6PBEOsFuiZY';
const LW_DOMAIN = process.env.LW_DOMAIN || 'academy.brightlocal.com';

function httpsRequest(options, body) {
  return new Promise((resolve, reject) => {
    const req = https.request(options, res => {
      let data = '';
      res.on('data', chunk => data += chunk);
      res.on('end', () => {
        try { resolve({ status: res.statusCode, body: JSON.parse(data) }); }
        catch { resolve({ status: res.statusCode, body: data }); }
      });
    });
    req.on('error', reject);
    if (body) req.write(body);
    req.end();
  });
}

async function getAccessToken() {
  const body = new URLSearchParams({
    grant_type: 'client_credentials',
    client_id: LW_CLIENT_ID,
    client_secret: LW_CLIENT_SECRET,
  }).toString();

  const result = await httpsRequest({
    hostname: LW_DOMAIN,
    path: '/api/v2/oauth2/access_token',
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      'Content-Length': Buffer.byteLength(body),
    },
  }, body);

  if (result.status !== 200 || !result.body.access_token) {
    throw new Error(`Auth failed (${result.status}): ${JSON.stringify(result.body)}`);
  }
  return result.body.access_token;
}

async function lwGet(path, token) {
  return httpsRequest({
    hostname: LW_DOMAIN,
    path,
    method: 'GET',
    headers: {
      'Authorization': `Bearer ${token}`,
      'Lw-Client': LW_CLIENT_ID,
    },
  });
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') return res.status(204).end();

  try {
    const token = await getAccessToken();

    // Fetch courses
    const coursesResult = await lwGet('/api/v2/courses?page=1&itemsPerPage=50', token);
    if (coursesResult.status !== 200) {
      return res.status(502).json({ error: `LearnWorlds returned ${coursesResult.status}` });
    }

    const courses = coursesResult.body.data || coursesResult.body.items || coursesResult.body || [];

    // Enrich with sections
    const enriched = await Promise.all(
      courses.map(async course => {
        try {
          const sectionsResult = await lwGet(`/api/v2/courses/${course.id}/sections`, token);
          const sections = sectionsResult.status === 200
            ? (sectionsResult.body.data || sectionsResult.body || [])
            : [];
          return { ...course, sections };
        } catch {
          return { ...course, sections: [] };
        }
      })
    );

    return res.status(200).json({ courses: enriched, total: enriched.length });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
}
