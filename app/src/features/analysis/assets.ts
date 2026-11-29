// Intrinsic export dimensions. Scale the design slot, never the SVG root.
export const analysisAssets = {
  eight: {
    source: require('../../../assets/figma/analysis/eight.svg'),
    width: 195.076,
    height: 284.024,
  },
  caret: { source: require('../../../assets/figma/analysis/caret.svg'), width: 24.0, height: 24.0 },
  'eight-line-left-arm': {
    source: require('../../../assets/figma/analysis/eight-line-left-arm.svg'),
    width: 87.0963,
    height: 21.528,
  },
  'eight-line-right-arm': {
    source: require('../../../assets/figma/analysis/eight-line-right-arm.svg'),
    width: 88.2159,
    height: 25.3793,
  },
  'eight-line-left-leg': {
    source: require('../../../assets/figma/analysis/eight-line-left-leg.svg'),
    width: 84.0353,
    height: 21.531,
  },
  'eight-line-right-leg': {
    source: require('../../../assets/figma/analysis/eight-line-right-leg.svg'),
    width: 88.6306,
    height: 24.0948,
  },
  'line-torso': {
    source: require('../../../assets/figma/analysis/line-torso.svg'),
    width: 134.282,
    height: 63.1582,
  },
  'human-head': {
    source: require('../../../assets/figma/analysis/human-head.svg'),
    width: 73.14,
    height: 73.14,
  },
  'human-torso': {
    source: require('../../../assets/figma/analysis/human-torso.svg'),
    width: 86.14,
    height: 102.14,
  },
  'human-left-arm': {
    source: require('../../../assets/figma/analysis/human-left-arm.svg'),
    width: 86.095,
    height: 37.1427,
  },
  'human-left-leg': {
    source: require('../../../assets/figma/analysis/human-left-leg.svg'),
    width: 100.14,
    height: 43.14,
  },
  'human-right-leg': {
    source: require('../../../assets/figma/analysis/human-right-leg.svg'),
    width: 100.14,
    height: 43.14,
  },
  'human-right-arm': {
    source: require('../../../assets/figma/analysis/human-right-arm.svg'),
    width: 86.0001,
    height: 37.1427,
  },
  'human-line-left-arm': {
    source: require('../../../assets/figma/analysis/human-line-left-arm.svg'),
    width: 100.531,
    height: 33.2718,
  },
  'human-line-right-arm': {
    source: require('../../../assets/figma/analysis/human-line-right-arm.svg'),
    width: 103.965,
    height: 35.0702,
  },
  'human-line-left-leg': {
    source: require('../../../assets/figma/analysis/human-line-left-leg.svg'),
    width: 84.0353,
    height: 21.531,
  },
  'human-line-right-leg': {
    source: require('../../../assets/figma/analysis/human-line-right-leg.svg'),
    width: 88.6306,
    height: 24.0948,
  },
} as const;
export type AnalysisAssetName = keyof typeof analysisAssets;
