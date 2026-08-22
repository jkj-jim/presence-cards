"use client";

import { useSiteNavigation } from "../site-navigation";
import { GalleryFlow } from "./gallery-flow";
import { lazy, Suspense, useCallback } from "react";

const loadDrawHome = () => import("../draw-home");
const DrawHome = lazy(async () => {
  const loaded = await loadDrawHome();
  return { default: loaded.DrawHome };
});

export function GalleryEntry() {
  const { view, navigate } = useSiteNavigation("gallery");

  const openDraw = useCallback(() => {
    void loadDrawHome()
      .then(() => navigate("draw"))
      .catch(() => window.location.assign("/"));
  }, [navigate]);

  const openGallery = useCallback(() => navigate("gallery"), [navigate]);

  return view === "draw" ? (
    <Suspense fallback={null}>
      <DrawHome onNavigateGallery={openGallery} />
    </Suspense>
  ) : (
    <GalleryFlow onNavigateHome={openDraw} />
  );
}
