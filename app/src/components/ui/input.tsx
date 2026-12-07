import { TextInput as NativeTextInput, type TextInputProps } from 'react-native';
import { C } from '../../theme';

export function TextInput({ style, ...props }: TextInputProps) {
  return <NativeTextInput {...props} style={[{ fontFamily: 'Manrope-Regular', fontSize: 14, color: C.text, minHeight: 48 }, style]} />;
}
