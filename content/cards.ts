export const CARD_DIMENSIONS = {
  width: 941,
  height: 1672,
} as const;

export const CARD_BACK = {
  src: "/cards/back/aperture-v1.webp",
  alt: "午夜蓝卡背中央开启一道古金色光缝",
} as const;

// depthSrc 是 3D 卡面内部视差用的深度图，由 scripts/build-card-assets.mjs 产出。
// 它不参与首屏：卡片先按 thumbnail → full 的既有链路显示，深度图随后异步接入。
export const cards = [
  {
    id: "senses",
    src: "/cards/front/full/senses.webp",
    thumbnailSrc: "/cards/front/thumb/senses.webp",
    depthSrc: "/cards/depth/senses.webp",
    alt: "打开感官，回到此刻",
  },
  {
    id: "observe",
    src: "/cards/front/full/observe.webp",
    thumbnailSrc: "/cards/front/thumb/observe.webp",
    depthSrc: "/cards/depth/observe.webp",
    alt: "不分析，只观察",
  },
  {
    id: "accept-act",
    src: "/cards/front/full/accept-act.webp",
    thumbnailSrc: "/cards/front/thumb/accept-act.webp",
    depthSrc: "/cards/depth/accept-act.webp",
    alt: "接纳，然后采取行动",
  },
  {
    id: "inner-now",
    src: "/cards/front/full/inner-now.webp",
    thumbnailSrc: "/cards/front/thumb/inner-now.webp",
    depthSrc: "/cards/depth/inner-now.webp",
    alt: "此刻，我内在发生了什么事情",
  },
  {
    id: "say-yes",
    src: "/cards/front/full/say-yes.webp",
    thumbnailSrc: "/cards/front/thumb/say-yes.webp",
    depthSrc: "/cards/depth/say-yes.webp",
    alt: "永远对当下说是",
  },
  {
    id: "freedom",
    src: "/cards/front/full/freedom.webp",
    thumbnailSrc: "/cards/front/thumb/freedom.webp",
    depthSrc: "/cards/depth/freedom.webp",
    alt: "自由只能发生在当下",
  },
] as const;

export type PresenceCard = (typeof cards)[number];
export type PresenceCardId = PresenceCard["id"];
