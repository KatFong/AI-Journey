import { Feather } from '@expo/vector-icons';
import type { ComponentProps } from 'react';

import { C } from '@/theme/tokens';

type FeatherName = ComponentProps<typeof Feather>['name'];

type Props = {
  name: FeatherName;
  size?: number;
  color?: string;
};

/** 全 app 統一用 Feather flat icons（唔用系統 emoji） */
export function Icon({ name, size = 22, color = C.text }: Props) {
  return <Feather name={name} size={size} color={color} />;
}

export type { FeatherName };
