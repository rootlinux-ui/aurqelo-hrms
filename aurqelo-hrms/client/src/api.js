let token = localStorage.getItem('hrms_token') || '';
export const getToken = () => token;
export function setToken(value) {
  token = value || '';
  value ? localStorage.setItem('hrms_token', value) : localStorage.removeItem('hrms_token');
}
export async function api(path, { method = 'GET', body } = {}) {
  const res = await fetch('/api' + path, {
    method, headers: { 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401 && !path.startsWith('/auth/login')) { setToken(''); location.reload(); }
    throw new Error(data.error || 'Request failed');
  }
  return data;
}
export const post = (path, body = {}) => api(path, { method: 'POST', body });
export const put = (path, body) => api(path, { method: 'PUT', body });
export const patch = (path, body) => api(path, { method: 'PATCH', body });
export const del = path => api(path, { method: 'DELETE' });

export async function download(fileId, name) {
  const res = await fetch('/api/files/' + fileId, { headers: { Authorization: `Bearer ${token}` } });
  if (!res.ok) throw new Error('Could not download the file');
  saveBlob(await res.blob(), name);
}
export function saveBlob(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name || 'download'; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
export function toCsv(rows, columns) {
  // Cells starting with = + - @ are prefixed so spreadsheets do not run them as formulas.
  const cell = v => { let s = String(v ?? ''); if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; return `"${s.replaceAll('"', '""')}"`; };
  return [columns.map(c => cell(c.label)).join(','), ...rows.map(r => columns.map(c => cell(r[c.key])).join(','))].join('\n');
}
