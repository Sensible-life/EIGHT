import type { AnalysisAssetName } from './assets';
import type { BodyPart } from './overview';

export type BodyView = 'eight' | 'human';
type Layer = {
  name: AnalysisAssetName;
  x: number;
  y: number;
  width: number;
  height: number;
  rotate?: number;
  flip?: boolean;
  insetX?: number;
  insetY?: number;
};
// Geometry is local to Figma's 306 × 300 illustration. The containing canvas scales with the card.
export const eightLayers: Layer[] = [
  { name: 'eight', x: 152.478, y: 155.01, width: 195.076, height: 284.024 },
  {
    name: 'eight-line-left-arm',
    x: 49.1,
    y: 56.54,
    width: 85.513,
    height: 21.022,
    rotate: -149.15,
    flip: true,
    insetX: -1.334,
    insetY: -0.256,
  },
  {
    name: 'eight-line-right-arm',
    x: 254.94,
    y: 55.17,
    width: 86.633,
    height: 24.868,
    rotate: -30.85,
    insetX: -1.334,
    insetY: -0.261,
  },
  {
    name: 'line-torso',
    x: 225.75,
    y: 142.91,
    width: 132.699,
    height: 61.575,
    rotate: 30.85,
    flip: true,
    insetX: -1.327,
    insetY: -1.336,
  },
  {
    name: 'eight-line-left-leg',
    x: 48.78,
    y: 253.81,
    width: 82.452,
    height: 21.022,
    rotate: 149.15,
    insetX: -1.336,
    insetY: -0.259,
  },
  {
    name: 'eight-line-right-leg',
    x: 252.59,
    y: 253.74,
    width: 87.047,
    height: 23.586,
    rotate: 30.85,
    flip: true,
    insetX: -1.332,
    insetY: -0.259,
  },
];
export const humanLayers: Layer[] = [
  { name: 'human-head', x: 154.008, y: 57.55, width: 73.14, height: 73.14 },
  { name: 'human-torso', x: 153.506, y: 139.055, width: 86.14, height: 102.14 },
  {
    name: 'human-left-arm',
    x: 80.0745,
    y: 124.4035,
    width: 77.955,
    height: 29.003,
    rotate: -37.95,
    insetX: -3.563,
    insetY: -1.018,
  },
  {
    name: 'human-right-arm',
    x: 228.117,
    y: 124.3745,
    width: 77.86,
    height: 29.003,
    rotate: -142.05,
    flip: true,
    insetX: -3.563,
    insetY: -1.018,
  },
  {
    name: 'human-left-leg',
    x: 132.5,
    y: 231,
    width: 92,
    height: 35,
    rotate: -90,
    insetX: -3.56,
    insetY: -1.019,
  },
  {
    name: 'human-right-leg',
    x: 175.5,
    y: 231,
    width: 92,
    height: 35,
    rotate: -90,
    insetX: -3.56,
    insetY: -1.019,
  },
  {
    name: 'human-line-left-arm',
    x: 57.59,
    y: 67.96,
    width: 98.948,
    height: 31.654,
    rotate: -149.15,
    flip: true,
    insetX: -1.336,
    insetY: -0.285,
  },
  {
    name: 'human-line-right-arm',
    x: 249.53,
    y: 66.61,
    width: 102.382,
    height: 33.449,
    rotate: -30.85,
    insetX: -1.331,
    insetY: -0.288,
  },
  {
    name: 'line-torso',
    x: 225.75,
    y: 160.45,
    width: 132.699,
    height: 61.575,
    rotate: 30.85,
    flip: true,
    insetX: -1.327,
    insetY: -1.336,
  },
  {
    name: 'human-line-left-leg',
    x: 80.78,
    y: 223.16,
    width: 82.452,
    height: 21.022,
    rotate: -149.15,
    flip: true,
    insetX: -1.336,
    insetY: -0.259,
  },
  {
    name: 'human-line-right-leg',
    x: 229.41,
    y: 223.44,
    width: 87.047,
    height: 23.586,
    rotate: -30.85,
    insetX: -1.332,
    insetY: -0.259,
  },
];
type LabelPosition = { x: number; y: number; align: 'left' | 'right' };
export const labels: Record<BodyView, Record<BodyPart, LabelPosition>> = {
  eight: {
    arm_l: { x: 7, y: 29, align: 'left' },
    arm_r: { x: 250, y: 29, align: 'right' },
    torso: { x: 248, y: 135, align: 'right' },
    leg_l: { x: 8, y: 251, align: 'left' },
    leg_r: { x: 249, y: 251, align: 'right' },
  },
  human: {
    arm_l: { x: 12.45, y: 32.41, align: 'left' },
    arm_r: { x: 249.15, y: 32.71, align: 'right' },
    torso: { x: 248, y: 152.54, align: 'right' },
    leg_l: { x: 40, y: 196, align: 'left' },
    leg_r: { x: 225.83, y: 196.7, align: 'right' },
  },
};
