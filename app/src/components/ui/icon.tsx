import { Ionicons } from '@expo/vector-icons';
import type { ComponentProps } from 'react';
import { C } from '../../theme';
export type IconName = ComponentProps<typeof Ionicons>['name'];
export const Icon = ({
  name,
  size = 22,
  color = C.text,
}: {
  name: IconName;
  size?: number;
  color?: string;
}) => <Ionicons name={name} size={size} color={color} />;
