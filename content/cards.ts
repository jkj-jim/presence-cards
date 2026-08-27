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
// 新增卡片的完整流程见 docs/卡片深度母版生成流程.md。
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
  {
    id: "today",
    src: "/cards/front/full/today.webp",
    thumbnailSrc: "/cards/front/thumb/today.webp",
    depthSrc: "/cards/depth/today.webp",
    alt: "不要让今天立刻为未来交卷",
  },
  {
    id: "ocean-ripple",
    src: "/cards/front/full/ocean-ripple.webp",
    thumbnailSrc: "/cards/front/thumb/ocean-ripple.webp",
    depthSrc: "/cards/depth/ocean-ripple.webp",
    alt: "你是大海，也是涟漪",
  },
  {
    id: "inner-space",
    src: "/cards/front/full/inner-space.webp",
    thumbnailSrc: "/cards/front/thumb/inner-space.webp",
    depthSrc: "/cards/depth/inner-space.webp",
    alt: "保持你内在空间的清洁",
  },
  {
    id: "allow-pain",
    src: "/cards/front/full/allow-pain.webp",
    thumbnailSrc: "/cards/front/thumb/allow-pain.webp",
    depthSrc: "/cards/depth/allow-pain.webp",
    alt: "允许痛苦存在，观察它感受它，不为它编写故事",
  },
  {
    id: "release-outcome",
    src: "/cards/front/full/release-outcome.webp",
    thumbnailSrc: "/cards/front/thumb/release-outcome.webp",
    depthSrc: "/cards/depth/release-outcome.webp",
    alt: "先放下结果，专注于眼前的行动",
  },
  {
    id: "full-effort",
    src: "/cards/front/full/full-effort.webp",
    thumbnailSrc: "/cards/front/thumb/full-effort.webp",
    depthSrc: "/cards/depth/full-effort.webp",
    alt: "全力去做，也全然在场",
  },
  {
    id: "full-attention",
    src: "/cards/front/full/full-attention.webp",
    thumbnailSrc: "/cards/front/thumb/full-attention.webp",
    depthSrc: "/cards/depth/full-attention.webp",
    alt: "全然关注，就是全然接纳",
  },
  {
    id: "sound-silence",
    src: "/cards/front/full/sound-silence.webp",
    thumbnailSrc: "/cards/front/thumb/sound-silence.webp",
    depthSrc: "/cards/depth/sound-silence.webp",
    alt: "听见声音，也听见声音之下的宁静",
  },
  {
    id: "breath",
    src: "/cards/front/full/breath.webp",
    thumbnailSrc: "/cards/front/thumb/breath.webp",
    depthSrc: "/cards/depth/breath.webp",
    alt: "回到呼吸，感受它的流入和流出",
  },
  {
    id: "not-a-bridge",
    src: "/cards/front/full/not-a-bridge.webp",
    thumbnailSrc: "/cards/front/thumb/not-a-bridge.webp",
    depthSrc: "/cards/depth/not-a-bridge.webp",
    alt: "当下不是通向生活的桥梁，它就是生活",
  },
  {
    id: "already-back",
    src: "/cards/front/full/already-back.webp",
    thumbnailSrc: "/cards/front/thumb/already-back.webp",
    depthSrc: "/cards/depth/already-back.webp",
    alt: "当你发现自己离开当下，你已经回来了",
  },
  {
    id: "feel-first",
    src: "/cards/front/full/feel-first.webp",
    thumbnailSrc: "/cards/front/thumb/feel-first.webp",
    depthSrc: "/cards/depth/feel-first.webp",
    alt: "感受，比思考更接近真实的你",
  },
  {
    id: "gratitude",
    src: "/cards/front/full/gratitude.webp",
    thumbnailSrc: "/cards/front/thumb/gratitude.webp",
    depthSrc: "/cards/depth/gratitude.webp",
    alt: "感激此刻，便是真正的富裕",
  },
  {
    id: "alchemist",
    src: "/cards/front/full/alchemist.webp",
    thumbnailSrc: "/cards/front/thumb/alchemist.webp",
    depthSrc: "/cards/depth/alchemist.webp",
    alt: "成为炼金术士，把痛苦带进意识",
  },
  {
    id: "whole-body",
    src: "/cards/front/full/whole-body.webp",
    thumbnailSrc: "/cards/front/thumb/whole-body.webp",
    depthSrc: "/cards/depth/whole-body.webp",
    alt: "用整个身体去聆听",
  },
  {
    id: "smile-at-mind",
    src: "/cards/front/full/smile-at-mind.webp",
    thumbnailSrc: "/cards/front/thumb/smile-at-mind.webp",
    depthSrc: "/cards/depth/smile-at-mind.webp",
    alt: "观察你的思维，并冲着它微笑",
  },
  {
    id: "inner-stillness",
    src: "/cards/front/full/inner-stillness.webp",
    thumbnailSrc: "/cards/front/thumb/inner-stillness.webp",
    depthSrc: "/cards/depth/inner-stillness.webp",
    alt: "让内在的宁静，流入你正在做的事",
  },
  {
    id: "inner-change",
    src: "/cards/front/full/inner-change.webp",
    thumbnailSrc: "/cards/front/thumb/inner-change.webp",
    depthSrc: "/cards/depth/inner-change.webp",
    alt: "真正的改变，先发生在内在",
  },
] as const;

export type PresenceCard = (typeof cards)[number];
export type PresenceCardId = PresenceCard["id"];
