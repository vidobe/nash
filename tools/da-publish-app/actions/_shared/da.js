/*
 * Shared Okta user validation + DA service-token JSON storage helpers
 * for Nash App Builder actions (Node 22 Runtime).
 */

function reply(statusCode, body) {
  return { statusCode, headers: { 'Content-Type': 'application/json' }, body };
}

let cachedToken = null;

async function serviceToken(params) {
  if (params.IMS_CLIENT_ID && params.IMS_CLIENT_SECRET) {
    const now = Date.now();
    if (cachedToken && cachedToken.exp > now + 60000) return cachedToken.token;
    const res = await fetch('https://ims-na1.adobelogin.com/ims/token/v3', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'client_credentials',
        client_id: params.IMS_CLIENT_ID,
        client_secret: params.IMS_CLIENT_SECRET,
        scope: params.IMS_SCOPES || 'AdobeID,openid,read_organizations',
      }),
    });
    if (!res.ok) throw new Error(`IMS token request failed (${res.status})`);
    const j = await res.json();
    cachedToken = { token: j.access_token, exp: now + (j.expires_in * 1000) };
    return cachedToken.token;
  }
  if (params.DA_TOKEN) return params.DA_TOKEN;
  throw new Error('No service credentials configured (set IMS_CLIENT_* or DA_TOKEN).');
}

async function validateUser(auth, params) {
  if (!auth || !auth.startsWith('Bearer ')) return null;
  const res = await fetch(`${params.OKTA_ISSUER}/v1/userinfo`, { headers: { Authorization: auth } });
  if (!res.ok) return null;
  const info = await res.json();
  return info.email || info.preferred_username || info.sub || 'unknown';
}

function sanitizeJobId(raw) {
  return String(raw || '').toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 80);
}

function daUrl(params, path) {
  return `https://admin.da.live/source/${params.ORG}/${params.REPO}/${path}`;
}

async function readDaJson(params, token, path) {
  const res = await fetch(daUrl(params, path), {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`DA read failed (${res.status})`);
  return JSON.parse(await res.text());
}

async function writeDaJson(params, token, path, data) {
  const fileName = path.split('/').pop() || 'data.json';
  const fd = new FormData();
  fd.append('data', new Blob([JSON.stringify(data)], { type: 'application/json' }), fileName);
  const res = await fetch(daUrl(params, path), {
    method: 'PUT',
    headers: { Authorization: `Bearer ${token}` },
    body: fd,
  });
  if (!res.ok) throw new Error(`DA write failed (${res.status}): ${await res.text()}`);
}

async function deleteDaPath(params, token, path) {
  const res = await fetch(daUrl(params, path), {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok && res.status !== 404) {
    throw new Error(`DA delete failed (${res.status})`);
  }
}

module.exports = {
  reply,
  serviceToken,
  validateUser,
  sanitizeJobId,
  readDaJson,
  writeDaJson,
  deleteDaPath,
};
