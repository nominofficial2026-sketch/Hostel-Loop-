/**
 * Hostel Loop work marks — original line art on a 64-unit grid, 1.25 stroke, round caps.
 * Both carry the brand's loop: laundry is a shirt whose chest holds a return-loop (every item
 * comes back), parcels is a taped box with the same loop on its face (every parcel reaches its
 * owner). Each path has pathLength=1 so `.glyph-draw` can draw it stroke by stroke; pass
 * `delay` (seconds) to sequence a mark after something else.
 */
type GlyphProps = { size?: number; delay?: number; className?: string };

function strokeStyle(i: number, delay: number) {
  return { animationDelay: `${delay + i * 0.14}s` };
}

export function LaundryGlyph({ size = 120, delay = 0, className }: GlyphProps) {
  const paths = [
    // shirt body + sleeves
    "M23 10 L13.5 14.5 L7 25 L14.5 29.5 L18 25.5 L18 54 L46 54 L46 25.5 L49.5 29.5 L57 25 L50.5 14.5 L41 10",
    // collar
    "M23 10 C24.8 15.4 28.2 17.6 32 17.6 C35.8 17.6 39.2 15.4 41 10",
    // placket
    "M32 17.6 L32 24",
    // the loop
    "M39.2 39.5 A7.2 7.2 0 1 1 36.6 33.9",
    // loop arrowhead
    "M36.9 30.1 L36.6 33.9 L40.4 34.3",
    // hem stitch
    "M22 49.5 L42 49.5",
  ];
  return (
    <svg viewBox="0 0 64 64" width={size} height={size} fill="none" stroke="currentColor" strokeWidth={1.25} strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      {paths.map((d, i) => (
        <path key={i} d={d} pathLength={1} className="glyph-draw" style={strokeStyle(i, delay)} />
      ))}
    </svg>
  );
}

export function ParcelGlyph({ size = 120, delay = 0, className }: GlyphProps) {
  const paths = [
    // top face
    "M32 8 L54 19 L32 30 L10 19 Z",
    // left face
    "M10 19 L10 45 L32 56 L32 30",
    // right face
    "M54 19 L54 45 L32 56",
    // tape across the lid and down the front
    "M21 13.5 L43 24.5 L43 33",
    // the loop on the left face
    "M25.6 41.8 A5 5 0 1 1 23.2 37.4",
    // loop arrowhead
    "M23.2 34.3 L23.2 37.4 L26.3 37.9",
  ];
  return (
    <svg viewBox="0 0 64 64" width={size} height={size} fill="none" stroke="currentColor" strokeWidth={1.25} strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      {paths.map((d, i) => (
        <path key={i} d={d} pathLength={1} className="glyph-draw" style={strokeStyle(i, delay)} />
      ))}
    </svg>
  );
}
