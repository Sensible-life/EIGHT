import { TextInput as NativeTextInput, type TextInputProps } from 'react-native';
import { fonts } from './text';

export function TextInput({ style, ...props }: TextInputProps) {
  return <NativeTextInput {...props} style={[{ fontFamily: fonts.medium }, style]} />;
}
