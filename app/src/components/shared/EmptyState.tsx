import { ScreenState } from './ScreenState';
import type { IconName } from '../ui/icon';
export function Empty({icon = 'musical-notes-outline', title, detail, action, onPress}: {
  icon?:IconName; title:string; detail:string; action?:string; onPress?:()=>void;
}) {
  return <ScreenState inline icon={icon} title={title} detail={detail} action={action && onPress ? {title:action,onPress} : undefined} />;
}
