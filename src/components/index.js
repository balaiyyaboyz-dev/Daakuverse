import React from 'react';
import { View, Text, Image, TouchableOpacity, TextInput, StyleSheet } from 'react-native';
import { Colors } from '../theme/colors';

export function NeonText({children,style,...props}) {
  return <Text {...props} style={[{color:Colors.primary,fontWeight:'800'},style]}>{children}</Text>;
}
export function Avatar({name='?',size=44,color=Colors.primary,uri,style}) {
  return <View style={[styles.avatar,{width:size,height:size,borderRadius:size/2,backgroundColor:color+'22',borderColor:color},style]}>
    {uri ? <Image source={{uri}} style={{width:size,height:size,borderRadius:size/2}}/> : <Text style={{color,fontWeight:'800'}}>{String(name).slice(0,1).toUpperCase()}</Text>}
  </View>;
}
export function EncryptedBadge({label='Encrypted'}) { return <Text style={styles.badge}>🔒 {label}</Text>; }
export function UnreadBadge({count=0}) { return count>0 ? <View style={styles.unread}><Text style={styles.badgeText}>{count}</Text></View> : null; }
export function SearchBar({value,onChangeText,placeholder='Search'}) { return <TextInput value={value} onChangeText={onChangeText} placeholder={placeholder} placeholderTextColor={Colors.textMuted} style={styles.search}/>; }
export function StoryRing({children}) { return <View style={styles.story}>{children}</View>; }
export function TabBar({tabs=[],activeTab,onChange}) { return <View style={styles.tabs}>{tabs.map(t=><Text key={t.id} onPress={()=>onChange?.(t.id)} style={[styles.tab,activeTab===t.id&&{color:Colors.primary}]}>{t.icon||''} {t.label}</Text>)}</View>; }
export function MessageBubble({message,item}) { const m=message||item||{}; return <View style={[styles.bubble,m.isOwn?styles.own:styles.incoming]}><Text style={styles.body}>{m.text||''}</Text><Text style={styles.meta}>{m.time||''}</Text></View>; }
export function SelfDestructTimer({seconds}) { return <Text style={styles.meta}>⌛ {seconds ?? ''}s</Text>; }
export function DateChip({date,children}) { return <Text style={styles.date}>{children||date||''}</Text>; }
export function EncryptionNotice({children}) { return <Text style={styles.notice}>🔐 {children||'Messages are encrypted'}</Text>; }
export function GlassCard({children,style}) { return <View style={[styles.card,style]}>{children}</View>; }
export function PostCard({post={},children}) { return <View style={styles.card}>{children||<><Text style={styles.body}>{post.title||post.text||''}</Text><Text style={styles.meta}>{post.author||''}</Text></>}</View>; }
export function SectionListRow({title,subtitle,onPress}) { return <TouchableOpacity onPress={onPress} style={styles.row}><View><Text style={styles.body}>{title}</Text>{!!subtitle&&<Text style={styles.meta}>{subtitle}</Text>}</View></TouchableOpacity>; }
const styles=StyleSheet.create({
 avatar:{alignItems:'center',justifyContent:'center',borderWidth:1,overflow:'hidden'},
 badge:{color:Colors.success,fontSize:10},badgeText:{color:'#071015',fontSize:11,fontWeight:'800'},
 unread:{minWidth:18,height:18,borderRadius:9,backgroundColor:Colors.primary,alignItems:'center',justifyContent:'center',paddingHorizontal:4},
 search:{backgroundColor:Colors.surface,borderColor:Colors.border,borderWidth:1,borderRadius:12,color:Colors.textPrimary,padding:12},
 story:{borderWidth:2,borderColor:Colors.primary,borderRadius:40,padding:3},
 tabs:{flexDirection:'row',justifyContent:'space-around',padding:12},tab:{color:Colors.textSecondary,fontSize:12},
 bubble:{maxWidth:'85%',padding:12,borderRadius:14,marginVertical:4},own:{alignSelf:'flex-end',backgroundColor:Colors.outgoing},incoming:{alignSelf:'flex-start',backgroundColor:Colors.incoming},
 body:{color:Colors.textPrimary},meta:{color:Colors.textMuted,fontSize:10,marginTop:4},date:{color:Colors.textMuted,textAlign:'center',padding:8},
 notice:{color:Colors.success,fontSize:11,padding:8},card:{backgroundColor:Colors.card,borderColor:Colors.border,borderWidth:1,borderRadius:14,padding:12,marginVertical:5},
 row:{padding:14,borderBottomWidth:1,borderBottomColor:Colors.border}
});
