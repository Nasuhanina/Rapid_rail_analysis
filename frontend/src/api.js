const responseCache = new Map();

export function fetchJson(url, label = url) {
  if (!responseCache.has(url)) {
    const promise = fetch(url)
      .then((res) => {
        if (!res.ok) throw new Error(`Could not load ${label}`);
        return res.json();
      })
      .catch((error) => {
        responseCache.delete(url);
        throw error;
      });
    responseCache.set(url, promise);
  }
  return responseCache.get(url);
}
