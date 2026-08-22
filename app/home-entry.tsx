"use client";

import { DrawHome } from "./draw-home";
import { useSiteNavigation } from "./site-navigation";
import { lazy, Suspense, useCallback } from "react";

const loadGalleryFlow = () => import("./gallery/gallery-flow");
const GalleryFlow = lazy(async () => {
  const loaded = await loadGalleryFlow();
  return { default: loaded.GalleryFlow };
});

export function HomeEntry() {
  const { view, navigate } = useSiteNavigation("draw");

  const openGallery = useCallback(() => {
    void loadGalleryFlow()
      .then(() => navigate("gallery"))
      .catch(() => window.location.assign("/gallery"));
  }, [navigate]);

  const openDraw = useCallback(() => navigate("draw"), [navigate]);

  return view === "gallery" ? (
    <Suspense fallback={null}>
      <GalleryFlow onNavigateHome={openDraw} />
    </Suspense>
  ) : (
    <DrawHome onNavigateGallery={openGallery} />
  );
}
