/**
 * Change the URL's query without a navigation. `router.replace` asks the server for a new
 * page payload and repaints the route, which flickers on something as small as a tab switch.
 * Next keeps `useSearchParams` in sync with native history calls, so the UI still updates.
 */
export function replaceUrl(url: string) {
  window.history.replaceState(null, "", url);
}
