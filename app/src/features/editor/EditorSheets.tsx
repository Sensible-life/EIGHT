import type { ReactNode } from 'react';
import { ActivityIndicator, Modal, Pressable, TextInput, View } from 'react-native';
import { Text } from '../../components/ui/text';
import { STEM_LABELS } from '../../theme';
import { E } from './editorTheme';

function Sheet({ visible, title, onClose, children }: { visible: boolean; title: string; onClose: () => void; children: ReactNode }) {
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={onClose} style={{ flex: 1, backgroundColor: 'rgba(0,0,0,.45)' }} />
      <View style={{ backgroundColor: E.surface, borderTopLeftRadius: 20, borderTopRightRadius: 20, padding: 20, paddingBottom: 36, gap: 14 }}>
        <View style={{ alignSelf: 'center', width: 40, height: 4, borderRadius: 2, backgroundColor: E.line }} />
        <Text style={{ color: E.text, fontSize: 17, fontFamily: 'SpaceGrotesk_600SemiBold' }}>{title}</Text>
        {children}
      </View>
    </Modal>
  );
}

/** Which music layers the dancer followed in this clip (kept with the clip, used by the analysis). */
export function FocusLayersSheet({ visible, stems, selected, onToggle, onClose }: { visible: boolean; stems: string[]; selected: string[]; onToggle: (stem: string) => void; onClose: () => void }) {
  return (
    <Sheet visible={visible} title="Focus layers" onClose={onClose}>
      <Text style={{ color: E.sub, fontSize: 12 }}>Select the layers you followed in this clip.</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {stems.map((stem) => {
          const on = selected.includes(stem), disabled = !on && selected.length >= 20;
          return (
            <Pressable
              key={stem}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: on, disabled }}
              disabled={disabled}
              onPress={() => onToggle(stem)}
              style={{ minHeight: 40, paddingHorizontal: 14, justifyContent: 'center', borderRadius: 10, borderWidth: 1, borderColor: on ? E.accent : E.line, backgroundColor: on ? 'rgba(242,139,239,.16)' : 'transparent', opacity: disabled ? 0.5 : 1 }}
            >
              <Text style={{ color: on ? E.accent : E.sub, fontSize: 13 }}>{on ? '✓ ' : ''}{STEM_LABELS[stem] ?? stem}</Text>
            </Pressable>
          );
        })}
      </View>
    </Sheet>
  );
}

/** Name the result and render one MP4: the videos as edited, with the music layers as its sound. */
export function ExportSheet({ visible, name, onName, exporting, message, canExport, onExport, onClose }: {
  visible: boolean; name: string; onName: (name: string) => void; exporting: boolean; message: string; canExport: boolean; onExport: () => void; onClose: () => void;
}) {
  return (
    <Sheet visible={visible} title="Export MP4" onClose={exporting ? () => {} : onClose}>
      <TextInput
        accessibilityLabel="Finished video name"
        value={name}
        onChangeText={onName}
        maxLength={120}
        placeholder="Video name"
        placeholderTextColor={E.dim}
        style={{ color: E.text, fontSize: 15, borderRadius: 12, borderWidth: 1, borderColor: E.line, paddingHorizontal: 14, height: 48 }}
      />
      <Text style={{ color: E.sub, fontSize: 12 }}>The server renders the timeline with the music and saves the MP4 on this phone (Workspace → Saved).</Text>
      <Pressable
        accessibilityRole="button"
        disabled={!canExport || exporting}
        onPress={onExport}
        style={{ height: 48, borderRadius: 12, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 8, backgroundColor: canExport && !exporting ? E.accentStrong : E.surfaceHi }}
      >
        {exporting && <ActivityIndicator color="#FFF" />}
        <Text style={{ color: canExport ? '#FFF' : E.dim, fontSize: 15, fontFamily: 'SpaceGrotesk_600SemiBold' }}>{exporting ? 'Rendering…' : 'Export'}</Text>
      </Pressable>
      {!!message && <Text accessibilityLiveRegion="polite" style={{ color: E.sub, fontSize: 12 }}>{message}</Text>}
    </Sheet>
  );
}
