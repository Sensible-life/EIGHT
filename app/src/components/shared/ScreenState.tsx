import { ActivityIndicator, ScrollView, View } from 'react-native';
import { Text } from '../ui/text';
import { Icon, type IconName } from '../ui/icon';
import { ActionButton } from './ActionButton';
import { WorkspaceAsset } from '../../features/workspace/WorkspaceAsset';
import { useWorkspaceScale } from '../../features/workspace/design';
import { C } from '../../theme';

type Action = {title:string; onPress:()=>void};
/** Shared visual language for opening the app, preparing media, and recoverable errors. */
export function ScreenState({title, detail, loading = false, icon = 'musical-notes-outline', action, back, inline = false}: {
  title:string; detail?:string; loading?:boolean; icon?:IconName; action?:Action; back?:Action; inline?:boolean;
}) {
  const scale = useWorkspaceScale();
  const content = <View style={{flex:1, minHeight:320 * scale, alignItems:'center', justifyContent:'center', gap:20 * scale, paddingVertical:24 * scale}}>
    {loading ? <View accessible={false} style={{width:280 * scale, height:158 * scale}}>
      <View style={{position:'absolute', left:74 * scale}}><WorkspaceAsset name="body" scale={scale} /></View>
      <View style={{position:'absolute', left:113 * scale, top:29 * scale}}><WorkspaceAsset name="eye" scale={scale} /></View>
      <View style={{position:'absolute', left:152 * scale, top:29 * scale}}><WorkspaceAsset name="eye" scale={scale} /></View>
      <View style={{position:'absolute', left:128 * scale, top:55 * scale}}><WorkspaceAsset name="mouth" scale={scale} /></View>
      <View style={{position:'absolute', left:9 * scale, top:52 * scale, transform:[{rotate:'-22.66deg'}]}}><WorkspaceAsset name="orbit" scale={scale} /></View>
    </View> : <View style={{width:64 * scale, height:64 * scale, borderRadius:20 * scale, backgroundColor:C.cardHi, alignItems:'center', justifyContent:'center'}}><Icon name={icon} size={28 * scale} color={C.accent} /></View>}
    <View style={{gap:8 * scale, width:'100%'}}>
      <Text accessibilityRole="header" accessibilityLiveRegion="polite" style={{fontFamily:'SpaceGrotesk_500Medium',fontSize:22 * scale, lineHeight:30 * scale,color:C.text,textAlign:'center'}}>{title}</Text>
      {!!detail && <Text style={{fontFamily:'Manrope-Regular',fontSize:14 * scale,lineHeight:22 * scale,color:C.sub,textAlign:'center'}}>{detail}</Text>}
    </View>
    {loading && <ActivityIndicator accessibilityLabel="Loading" color={C.accent} />}
    {(action || back) && <View style={{alignSelf:'stretch',gap:10 * scale}}>
      {action && <ActionButton title={action.title} onPress={action.onPress} />}
      {back && <ActionButton title={back.title} onPress={back.onPress} secondary />}
    </View>}
  </View>;
  return inline ? content : <ScrollView style={{flex:1,backgroundColor:'#FFF'}} contentContainerStyle={{flexGrow:1,paddingHorizontal:32 * scale}}>{content}</ScrollView>;
}
