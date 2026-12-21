/** "Toronto · Remote", without saying Remote twice when the board already wrote it. */
export const formatLocation = ({ location, remote }: { location: string | null; remote: boolean }) => {
  const place = location ?? "Unknown location";
  return remote && !/\bremote\b/i.test(place) ? `${place} · Remote` : place;
};
