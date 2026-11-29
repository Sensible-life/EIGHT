import { C } from '../../theme';
import { ui } from '../../ui/styles';
import { Icon, type IconName } from '../ui/icon';
import { View } from 'react-native';
import { Card, CardTitle, CardDescription } from '../ui/card';
import { ActionButton } from './ActionButton';
export function Empty({
  icon = 'musical-notes-outline',
  title,
  detail,
  action,
  onPress,
}: {
  icon?: IconName;
  title: string;
  detail: string;
  action?: string;
  onPress?: () => void;
}) {
  return (
    <Card style={{ alignItems: 'center', gap: 12, paddingVertical: 30 }}>
      <View style={ui.iconCircle}>
        <Icon name={icon} color={C.accent} size={26} />
      </View>
      <CardTitle>{title}</CardTitle>
      <CardDescription style={{ textAlign: 'center' }}>{detail}</CardDescription>
      {action && onPress && <ActionButton title={action} onPress={onPress} secondary />}
    </Card>
  );
}
