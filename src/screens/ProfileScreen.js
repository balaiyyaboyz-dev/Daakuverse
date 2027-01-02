import React, { useState } from 'react';
import { Alert, TextInput, Modal, KeyboardAvoidingView, Platform } from 'react-native';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity } from 'react-native';
import { Colors, Spacing, BorderRadius, Typography } from '../theme/colors';
import { Avatar, SectionListRow } from '../components';

export default function ProfileScreen({ navigation, userId, userName, userHandle, isOwner, onLogout, onEnterOwnerMode }) {
  const [section, setSection] = useState('Posts');
  const [ownerModal, setOwnerModal] = useState(false);
  const [ownerCode, setOwnerCode] = useState('');
  const [ownerBusy, setOwnerBusy] = useState(false);
  const submitOwnerCode = async () => {
    if (!ownerCode.trim()) { Alert.alert('Enter Owner Code', 'Enter today valid Owner Code to continue.'); return; }
    if (typeof onEnterOwnerMode !== 'function') { Alert.alert('Unavailable', 'Owner Mode is not available right now.'); return; }
    setOwnerBusy(true);
    try { const ok = await onEnterOwnerMode('Owner', ownerCode.trim()); if (ok) { setOwnerCode(''); setOwnerModal(false); } }
    finally { setOwnerBusy(false); }
  };
  const displayName = userName || (userId && !String(userId).startsWith('user_') ? String(userId) : 'Your Name');
  const handle = userHandle || ('@' + String(userId || 'yourhandle').replace(/^user_/, '').toLowerCase().slice(0, 18));
  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => navigation.goBack()} style={styles.back}><Text style={styles.backText}>‹</Text></TouchableOpacity>
        <Text style={styles.headerTitle}>Profile</Text>
        <TouchableOpacity onPress={() => navigation.navigate('Settings')} style={styles.settings}><Text style={styles.settingsText}>⚙</Text></TouchableOpacity>
      </View>
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.hero}>
          <Avatar name={displayName} size={92} />
          <Text style={styles.name}>{displayName}</Text>
          <Text style={styles.handle}>{handle}</Text>
          <Text style={styles.bio}>Your space. Your voice. Your community.</Text>
          {isOwner ? <Text style={styles.owner}>✦ OWNER</Text> : null}
          <View style={styles.actions}>
            <TouchableOpacity style={styles.primaryBtn} onPress={() => navigation.navigate('Settings')}><Text style={styles.primaryText}>EDIT PROFILE</Text></TouchableOpacity>
            <TouchableOpacity style={styles.secondaryBtn} onPress={() => navigation.navigate('Settings')}><Text style={styles.secondaryText}>SETTINGS</Text></TouchableOpacity>
          </View>
        </View>
        <View style={styles.stats}>
          <View style={styles.stat}><Text style={styles.statValue}>—</Text><Text style={styles.statLabel}>Posts</Text></View>
          <View style={styles.stat}><Text style={styles.statValue}>—</Text><Text style={styles.statLabel}>Followers</Text></View>
          <View style={styles.stat}><Text style={styles.statValue}>—</Text><Text style={styles.statLabel}>Following</Text></View>
        </View>
        <View style={styles.tabs}>{['Posts','About','Media'].map(x=><TouchableOpacity key={x} onPress={()=>setSection(x)} style={[styles.tab,section===x&&styles.tabActive]}><Text style={[styles.tabText,section===x&&styles.tabTextActive]}>{x}</Text></TouchableOpacity>)}</View>
        {section==='Posts' ? <View style={styles.empty}><Text style={styles.emptyTitle}>Your story starts here</Text><Text style={styles.emptyText}>Posts and activity will appear on your profile.</Text><TouchableOpacity style={styles.createBtn} onPress={()=>navigation.navigate('AnonymousChat')}><Text style={styles.primaryText}>EXPLORE THE COMMUNITY</Text></TouchableOpacity></View> : <View style={styles.empty}><Text style={styles.emptyText}>{section==='About'?'Profile details and account information.':'Shared photos and videos will appear here.'}</Text></View>}
        {!isOwner ? <TouchableOpacity style={styles.ownerEntry} onPress={() => setOwnerModal(true)}><Text style={styles.ownerEntryTitle}>♛  Enter Owner Mode</Text><Text style={styles.ownerEntrySub}>Temporary Owner access · requires today's Owner Code</Text></TouchableOpacity> : null}
        <Modal visible={ownerModal} transparent animationType="fade" onRequestClose={() => setOwnerModal(false)}>
          <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.modalBackdrop}>
            <View style={styles.modalCard}>
              <Text style={styles.modalTitle}>Enter Owner Mode</Text>
              <Text style={styles.modalCopy}>Enter the valid Owner Code. Your current account will be preserved and restored when you exit Owner Mode. This does not approve the device.</Text>
              <TextInput value={ownerCode} onChangeText={setOwnerCode} placeholder="Today's Owner Code" placeholderTextColor={Colors.textMuted} autoCapitalize="none" autoCorrect={false} style={styles.ownerInput} />
              <View style={styles.modalActions}>
                <TouchableOpacity style={styles.modalCancel} onPress={() => {setOwnerModal(false);setOwnerCode('');}}><Text style={styles.modalCancelText}>CANCEL</Text></TouchableOpacity>
                <TouchableOpacity disabled={ownerBusy} style={styles.modalSubmit} onPress={submitOwnerCode}><Text style={styles.modalSubmitText}>{ownerBusy?'CHECKING…':'CONTINUE'}</Text></TouchableOpacity>
              </View>
            </View>
          </KeyboardAvoidingView>
        </Modal>
        <SectionListRow title="Privacy & Security" subtitle="Control your account and visibility" icon="◇" onPress={()=>navigation.navigate('Settings')} />
        <SectionListRow title="Account settings" subtitle="Manage your Daakuverse account" icon="⚙" onPress={()=>navigation.navigate('Settings')} />
      </ScrollView>
    </View>
  );
}
const styles=StyleSheet.create({
 ownerEntry:{marginTop:18,padding:15,borderRadius:15,borderWidth:1,borderColor:Colors.primary,backgroundColor:Colors.primaryGlow},ownerEntryTitle:{color:Colors.primary,fontSize:14,fontWeight:'900'},ownerEntrySub:{color:Colors.textSecondary,fontSize:11,marginTop:5},modalBackdrop:{flex:1,backgroundColor:'rgba(0,0,0,0.72)',justifyContent:'center',padding:22},modalCard:{backgroundColor:Colors.surface,borderRadius:18,borderWidth:1,borderColor:Colors.border,padding:18},modalTitle:{color:Colors.textPrimary,fontSize:19,fontWeight:'900'},modalCopy:{color:Colors.textSecondary,fontSize:12,lineHeight:18,marginTop:8},ownerInput:{marginTop:16,padding:13,borderRadius:12,borderWidth:1,borderColor:Colors.border,backgroundColor:Colors.surfaceElevated,color:Colors.textPrimary},modalActions:{flexDirection:'row',justifyContent:'flex-end',gap:10,marginTop:16},modalCancel:{paddingHorizontal:15,paddingVertical:12,borderRadius:20,backgroundColor:Colors.surfaceElevated},modalCancelText:{color:Colors.textSecondary,fontSize:11,fontWeight:'800'},modalSubmit:{paddingHorizontal:18,paddingVertical:12,borderRadius:20,backgroundColor:Colors.primary},modalSubmitText:{color:'#fff',fontSize:11,fontWeight:'900'},container:{flex:1,backgroundColor:Colors.background},header:{height:58,flexDirection:'row',alignItems:'center',paddingHorizontal:16,borderBottomWidth:1,borderBottomColor:Colors.divider},back:{width:42},backText:{color:Colors.textPrimary,fontSize:30},headerTitle:{flex:1,color:Colors.textPrimary,fontSize:19,fontWeight:'800'},settings:{width:42,alignItems:'flex-end'},settingsText:{color:Colors.textPrimary,fontSize:20},
 content:{padding:16,paddingBottom:30},hero:{alignItems:'center',paddingVertical:20},name:{color:Colors.textPrimary,fontSize:23,fontWeight:'800',marginTop:12},handle:{color:Colors.textMuted,fontSize:13,marginTop:3},bio:{color:Colors.textSecondary,fontSize:14,marginTop:14,textAlign:'center'},owner:{color:Colors.primary,fontSize:11,fontWeight:'800',marginTop:10,letterSpacing:1},
 actions:{flexDirection:'row',gap:10,marginTop:18},primaryBtn:{backgroundColor:Colors.primary,borderRadius:24,paddingHorizontal:24,minHeight:42,justifyContent:'center'},primaryText:{color:'#fff',fontSize:11,fontWeight:'800',letterSpacing:.5},secondaryBtn:{backgroundColor:Colors.surfaceElevated,borderWidth:1,borderColor:Colors.border,borderRadius:24,paddingHorizontal:24,minHeight:42,justifyContent:'center'},secondaryText:{color:Colors.textPrimary,fontSize:11,fontWeight:'800'},
 stats:{flexDirection:'row',backgroundColor:Colors.surface,borderWidth:1,borderColor:Colors.border,borderRadius:16,paddingVertical:15},stat:{flex:1,alignItems:'center'},statValue:{color:Colors.textPrimary,fontSize:18,fontWeight:'800'},statLabel:{color:Colors.textMuted,fontSize:11,marginTop:3},
 tabs:{flexDirection:'row',borderBottomWidth:1,borderBottomColor:Colors.divider,marginTop:22},tab:{flex:1,alignItems:'center',paddingVertical:13},tabActive:{borderBottomWidth:2,borderBottomColor:Colors.primary},tabText:{color:Colors.textMuted,fontSize:13,fontWeight:'700'},tabTextActive:{color:Colors.primary},
 empty:{alignItems:'center',padding:24,backgroundColor:Colors.surface,borderRadius:16,marginTop:14},emptyTitle:{color:Colors.textPrimary,fontSize:16,fontWeight:'800'},emptyText:{color:Colors.textMuted,fontSize:13,textAlign:'center',marginTop:8},createBtn:{marginTop:16,backgroundColor:Colors.primary,borderRadius:22,paddingHorizontal:18,paddingVertical:12}
});
