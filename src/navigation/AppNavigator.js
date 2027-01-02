import React from 'react';
import { NavigationContainer } from '@react-navigation/native';
import { createStackNavigator } from '@react-navigation/stack';
import AccessRequestScreen from '../screens/AccessRequestScreen';
import OwnerApprovalScreen from '../screens/OwnerApprovalScreen';
import ChatListScreen from '../screens/ChatListScreen';
import ChatRoomScreen from '../screens/ChatRoomScreen';
import AnonymousChatScreen from '../screens/AnonymousChatScreen';
import SettingsScreen from '../screens/SettingsScreen';
import CallScreen from '../screens/CallScreen';

const Stack = createStackNavigator();

// Screens receive live App state/callbacks as direct props via render
// functions (not initialParams, whose later changes React Navigation
// explicitly ignores), so ip/ipApproved/user never go stale.
export default function AppNavigator({ user, ip, ipApproved, approvedIps, ipRecords, deviceApproved, canBootstrapOwner, bootstrapOwner, grantAccess, approveIp, revokeIp, refreshTelemetry, logout, onBlock, onReport, onDeleteAccount, onKillerSwitch }) {
  const shared = { userId: user?.id, isOwner: user?.isOwner, ip, ipApproved, onBlock, onReport, onDeleteAccount };
  return (
    <NavigationContainer>
      <Stack.Navigator screenOptions={{ headerShown: false }}>
        {user && !user.deleted ? (user.isOwner ? (
          <>
            <Stack.Screen name="OwnerApproval">
              {(props) => <OwnerApprovalScreen {...props} onAccessGranted={grantAccess} onKillerSwitch={onKillerSwitch} ip={ip} ipApproved={ipApproved} approvedIps={approvedIps} approveIp={approveIp} revokeIp={revokeIp} refreshTelemetry={refreshTelemetry} ipRecords={ipRecords} />}
            </Stack.Screen>
            <Stack.Screen name="ChatList">
              {(props) => <ChatListScreen {...props} {...shared} expiresAt={user?.expiresAt} onLogout={logout} onBootstrapOwner={bootstrapOwner} />}
            </Stack.Screen>
            <Stack.Screen name="ChatRoom">
              {(props) => <ChatRoomScreen key={props.route?.params?.chat?.id || 'chat'} {...props} {...shared} />}
            </Stack.Screen>
            <Stack.Screen name="Call">
              {(props) => <CallScreen {...props} ip={ip} ipApproved={ipApproved} />}
            </Stack.Screen>
            <Stack.Screen name="Settings">
              {(props) => <SettingsScreen {...props} {...shared} />}
            </Stack.Screen>
            <Stack.Screen name="AnonymousChat" component={AnonymousChatScreen} />
          </>
        ) : (
          <>
            <Stack.Screen name="ChatList">
              {(props) => <ChatListScreen {...props} {...shared} expiresAt={user?.expiresAt} onLogout={logout} onBootstrapOwner={bootstrapOwner} />}
            </Stack.Screen>
            <Stack.Screen name="OwnerApproval">
              {(props) => <OwnerApprovalScreen {...props} onAccessGranted={grantAccess} onKillerSwitch={onKillerSwitch} ip={ip} ipApproved={ipApproved} approvedIps={approvedIps} approveIp={approveIp} revokeIp={revokeIp} refreshTelemetry={refreshTelemetry} ipRecords={ipRecords} />}
            </Stack.Screen>
            <Stack.Screen name="ChatRoom">
              {(props) => <ChatRoomScreen key={props.route?.params?.chat?.id || 'chat'} {...props} {...shared} />}
            </Stack.Screen>
            <Stack.Screen name="Call">
              {(props) => <CallScreen {...props} ip={ip} ipApproved={ipApproved} />}
            </Stack.Screen>
            <Stack.Screen name="Settings">
              {(props) => <SettingsScreen {...props} {...shared} />}
            </Stack.Screen>
            <Stack.Screen name="AnonymousChat" component={AnonymousChatScreen} />
          </>
        )) : (
          <Stack.Screen name="AccessRequest">
            {(props) => <AccessRequestScreen {...props} onApproved={(name, handle, ownerApproved, permanentApproved) => grantAccess(handle ? String(handle).replace(/[^a-zA-Z0-9_]/g, '').replace(/^@/, '') || undefined : undefined, false, !!ownerApproved, !!permanentApproved)} ip={ip} ipApproved={ipApproved} deviceApproved={deviceApproved} canBootstrapOwner={canBootstrapOwner} onBootstrapOwner={bootstrapOwner} />}
          </Stack.Screen>
        )}
      </Stack.Navigator>
    </NavigationContainer>
  );
}
