/**
 * Mount boundary for legacy Vanilla JS route modules.
 * Existing views render directly into `#content` until migrated to React.
 */
export function LegacyRouteHost() {
  return (
    <div
      id="content"
      className="min-h-0 flex-1 overflow-y-auto overscroll-y-contain px-3.5 pt-4 pb-[calc(72px+env(safe-area-inset-bottom,0px))] md:px-6 md:pt-5 md:pb-6"
    />
  );
}
