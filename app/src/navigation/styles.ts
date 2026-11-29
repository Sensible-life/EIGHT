import { StyleSheet } from 'react-native';
import { C } from '../theme';
export const navigationStyles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#FFF' },
  shell: { flex: 1, width: '100%', maxWidth: 560, alignSelf: 'center', backgroundColor: '#FFF' },
  stack: { flex: 1 },
  screen: { flex: 1, backgroundColor: '#FFF' },
  header: {
    height: 70,
    paddingHorizontal: 32,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  pageHeader: {
    minHeight: 70,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFF',
  },
  pageHeading: { flex: 1, minWidth: 0, gap: 3, paddingVertical: 8 },
  pageCaption: {
    color: C.dim,
    fontSize: 9,
    letterSpacing: 1.6,
    fontFamily: 'SpaceGrotesk_600SemiBold',
  },
  pageTitle: {
    color: C.text,
    fontSize: 22,
    lineHeight: 28,
    fontFamily: 'SpaceGrotesk_600SemiBold',
  },
  headerAction: { width: 40, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  projectTitle: { fontSize: 18, lineHeight: 23 },
  back: {
    width: 24,
    minHeight: 44,
    marginRight: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  settings: { width: 42, alignSelf: 'stretch', alignItems: 'center', justifyContent: 'flex-end' },
  warning: { padding: 10, color: C.err, fontSize: 11 },
});
