import { Button, type ButtonProps } from '../ui/button';
import { Text } from '../ui/text';
import { Icon, type IconName } from '../ui/icon';
import { C } from '../../theme';

type ActionButtonProps = Omit<ButtonProps, 'children'> & {
  title: string;
  secondary?: boolean;
  icon?: IconName;
};
/** Labeled action composed from primitives; the primitive Button also accepts arbitrary children. */
export function ActionButton({
  title,
  secondary,
  icon,
  variant = secondary ? 'secondary' : 'default',
  ...props
}: ActionButtonProps) {
  return (
    <Button {...props} variant={variant}>
      <Text>{title}</Text>
      {icon && <Icon name={icon} color={variant === 'default' ? '#FFF' : C.accent} size={18} />}
    </Button>
  );
}
