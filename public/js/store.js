// 设置与转换历史：走本机 API；接口不可用时静默降级，不阻塞转换。

async function request(url, options) {
  const res = await fetch(url, options);
  if (!res.ok) throw new Error('http ' + res.status);
  return res.json();
}

export async function fetchMeta() {
  try {
    return await request('/api/meta', { cache: 'no-store' });
  } catch {
    return null;
  }
}

export async function saveSettings(patch) {
  try {
    const data = await request('/api/settings', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch)
    });
    return data.settings || null;
  } catch {
    return null;
  }
}

export async function fetchHistory(limit = 50) {
  try {
    const data = await request('/api/history?limit=' + encodeURIComponent(limit), { cache: 'no-store' });
    return data.items || [];
  } catch {
    return [];
  }
}

export async function postHistory(entry) {
  try {
    return await request('/api/history', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(entry)
    });
  } catch {
    return null;
  }
}

export async function deleteHistory() {
  try {
    return await request('/api/history', { method: 'DELETE' });
  } catch {
    return null;
  }
}
