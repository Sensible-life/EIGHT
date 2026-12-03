import Slider from '@react-native-community/slider';
import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { Text } from '../../components/ui/text';
import { STEM_LABELS } from '../../theme';
import type { Mix } from '../../audio/mix';
import { useWorkspaceScale, workspaceColors as c } from '../workspace/design';

export function CompactLayerMixer({mix,patch}:{mix:Mix;patch:(stem:string,change:Partial<Mix[string]>)=>void}) {
  const scale=useWorkspaceScale();
  const [selected,setSelected]=useState<string|null>(null);
  return <View style={{gap:20*scale}}>
    <Text style={{fontFamily:'Manrope-SemiBold',fontSize:18*scale}}>Layer volume</Text>
    {Object.entries(mix).map(([stem,value])=><View key={stem}>
      <View style={{borderWidth:1,borderColor:c.border,borderRadius:16*scale,paddingHorizontal:16*scale,minHeight:44*scale,flexDirection:'row',alignItems:'center',gap:8*scale}}>
        <Pressable accessibilityRole="button" accessibilityLabel={`${STEM_LABELS[stem]??stem} mute and solo controls`} onPress={()=>setSelected(selected===stem?null:stem)} style={{width:'24%',minHeight:44,justifyContent:'center'}}><Text numberOfLines={1} style={{fontFamily:'Manrope-Regular',fontSize:14*scale,color:value.muted?c.sub:c.text}}>{STEM_LABELS[stem]??stem}</Text></Pressable>
        <Slider accessibilityLabel={`${stem} volume`} style={{flex:1,height:40}} minimumValue={0} maximumValue={1.5} step={.01} value={value.volume} onValueChange={volume=>patch(stem,{volume})} minimumTrackTintColor="#BCAEFF" maximumTrackTintColor="#E7E7E7" thumbTintColor={c.purple}/>
        <Text style={{fontFamily:'Manrope-Regular',fontSize:11*scale,color:c.sub,minWidth:34,textAlign:'right'}}>{Math.round(value.volume*100)}%</Text>
      </View>
      {selected===stem && <View style={{flexDirection:'row',gap:12,paddingTop:6}}>{(['muted','solo'] as const).map(key=><Pressable key={key} accessibilityRole="button" accessibilityState={{selected:value[key]}} onPress={()=>patch(stem,{[key]:!value[key]})} style={{padding:10,borderRadius:8,backgroundColor:value[key]?c.pale:'#FFF'}}><Text style={{color:c.purple}}>{key==='muted'?'Mute':'Solo'}</Text></Pressable>)}</View>}
    </View>)}
  </View>;
}
