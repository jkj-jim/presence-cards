"use client";

import { useCallback, useEffect, useState } from "react";

export type SiteView = "draw" | "gallery";

const VIEW_TITLES: Record<SiteView, string> = {
  draw: "当下卡 · 回到此刻",
  gallery: "流动画廊 · 当下卡",
};

export function useSiteNavigation(initialView: SiteView) {
  const [view, setView] = useState<SiteView>(initialView);

  useEffect(() => {
    document.title = VIEW_TITLES[view];
  }, [view]);

  const navigate = useCallback((nextView: SiteView) => {
    const href = nextView === "gallery" ? "/gallery" : "/";
    if (`${window.location.pathname}${window.location.search}` !== href) {
      window.history.pushState({ __presenceCardsView: nextView }, "", href);
    }
    setView(nextView);
    window.scrollTo({ top: 0, behavior: "instant" });
  }, []);

  return { view, navigate };
}
