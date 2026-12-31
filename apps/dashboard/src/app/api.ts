// Jetons gardés pour l'onglet seulement.
const get = (k: string) => sessionStorage.getItem(k);
export const logged = () => !!get('access');
export function save(t: { accessToken: string; refreshToken: string }) {
  sessionStorage.setItem('access', t.accessToken);
  sessionStorage.setItem('refresh', t.refreshToken);
}
let refreshing: Promise<void> | null = null;

export async function api(path: string, body?: object, retry = true): Promise<any> {
  const res = await fetch('/api/v1' + path, {
    method: body ? 'POST' : 'GET',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${get('access')}` },
    body: body && JSON.stringify(body),
  });
  if (res.status === 401 && retry && get('refresh')) {
    // Un seul renouvellement à la fois : rejouer un jeton révoque la session.
    refreshing ??= api('/auth/refresh', { refreshToken: get('refresh') }, false)
      .then((r) => save(r.data))
      .catch((e) => { sessionStorage.clear(); throw e; })
      .finally(() => (refreshing = null));
    await refreshing;
    return api(path, body, false);
  }
  const json = res.status === 204 ? {} : await res.json();
  if (!res.ok) throw new Error([json.message].flat().join(', ') || 'Erreur serveur');
  return json;
}

export async function photoUrl(id: string) {
  const res = await fetch(`/api/v1/staff/photos/${id}`, { headers: { Authorization: `Bearer ${get('access')}` } });
  return res.ok ? URL.createObjectURL(await res.blob()) : '';
}

export const LABELS: Record<string, string> = {
  SUBMITTED: 'Reçu', UNDER_REVIEW: 'En vérification', NEEDS_INFORMATION: 'Précision demandée',
  ACCEPTED: 'Accepté', ASSIGNED: 'Affecté', IN_PROGRESS: 'En cours', RESOLUTION_PROPOSED: 'Résolution proposée',
  RESOLVED: 'Résolu', REJECTED: 'Rejeté', CLOSED: 'Clôturé', REOPENED: 'Réouvert',
};
