import React, { useEffect, useRef } from 'react';
import { AppState } from 'react-native';
import { NavigationContainer } from '@react-navigation/native';
import { createStackNavigator } from '@react-navigation/stack';
import AccessRequestScreen from '../screens/AccessRequestScreen';
import OwnerApprovalScreen from '../screens/OwnerApprovalScreen';
import ChatListScreen from '../screens/ChatListScreen';
import ChatRoomScreen from '../screens/ChatRoomScreen';
import AnonymousChatScreen from '../screens/AnonymousChatScreen';
import SettingsScreen from '../screens/SettingsScreen';
import ProfileScreen from '../screens/ProfileScreen';
import CallScreen from '../screens/CallScreen';
import HomeScreen from '../screens/HomeScreen';
import DiscoverScreen from '../screens/DiscoverScreen';
import CreatePostScreen from '../screens/CreatePostScreen';
import relayService from '../services/publicRelayService';
import { notifyIncomingCall } from '../services/callNotificationService';

const Stack = createStackNavigator();

// Screens receive live App state/callbacks as direct props via render
// functions (not initialParams, whose later changes React Navigation
// explicitly ignores), so ip/ipApproved/user never go stale.
export default function AppNavigator({ user, ip, ipApproved, approvedIps, ipRecords, deviceApproved, deviceProfile, deviceAccounts, onDeviceApproved, onCreateAccount, canBootstrapOwner, bootstrapOwner, approveIp, revokeIp, refreshTelemetry, logout, onBlock, onReport, onDeleteAccount, onKillerSwitch }) {
  const navigationRef = useRef(null);
  const currentUserRef = useRef(user);
  currentUserRef.current = user;

  useEffect(() => {
    const unsubscribeRelay = relayService.subscribe((event) => {
      if (event?.type !== 'incoming_call' || !event.call) return;
      const call = event.call;
      const navigateToCall = () => {
        if (!currentUserRef.current || !navigationRef.current?.isReady?.()) return false;
        const current = navigationRef.current.getCurrentRoute?.();
        if (current?.name === 'Call' && current?.params?.incoming?.id === call.id) return true;
        navigationRef.current.navigate('Call', {
          incoming: call,
          peerId: call.peerId,
          contactName: 'Peer #' + call.peerId,
          mode: call.mode || 'voice',
        });
        return true;
      };
      if (AppState.currentState === 'active') {
        if (!navigateToCall()) notifyIncomingCall(call);
      } else {
        notifyIncomingCall(call);
      }
    });

    const responseSubscription = require('expo-notifications').addNotificationResponseReceivedListener((response) => {
      const data = response?.notification?.request?.content?.data;
      if (data?.type !== 'incoming_call' || !data.callId || !currentUserRef.current) return;
      navigationRef.current?.navigate('Call', {
        incoming: {
          id: data.callId,
          peerId: data.peerId,
          mode: data.mode || 'voice',
          incoming: true,
          state: 'ringing',
          transport: 'relay',
        },
        peerId: data.peerId,
        contactName: 'Peer #' + data.peerId,
        mode: data.mode || 'voice',
      });
    });

    return () => {
      unsubscribeRelay();
      responseSubscription.remove();
    };
  }, []);

  const shared = { userId: user?.id, userName: user?.name, userHandle: user?.handle, isOwner: user?.isOwner, ip, ipApproved, onBlock, onReport, onDeleteAccount };
  return (
    <NavigationContainer ref={navigationRef}>
      <Stack.Navigator screenOptions={{ headerShown: false }}>
        {user && !user.deleted ? (user.isOwner ? (
          <>
            <Stack.Screen name="OwnerApproval">
              {(props) => <OwnerApprovalScreen {...props} deviceAccounts={deviceAccounts} deviceProfile={deviceProfile} onKillerSwitch={onKillerSwitch} ip={ip} ipApproved={ipApproved} approvedIps={approvedIps} approveIp={approveIp} revokeIp={revokeIp} refreshTelemetry={refreshTelemetry} ipRecords={ipRecords} />}
            </Stack.Screen>
            <Stack.Screen name="HomeFeed">{(props) => <HomeScreen {...props} {...shared} />}</Stack.Screen>
            <Stack.Screen name="Discover">{(props) => <DiscoverScreen {...props} {...shared} />}</Stack.Screen>
            <Stack.Screen name="CreatePost">{(props) => <CreatePostScreen {...props} userName={user?.name} />}</Stack.Screen>
            <Stack.Screen name="ChatList">
              {(props) => <ChatListScreen {...props} {...shared} expiresAt={user?.expiresAt} onLogout={user?.isTemporaryOwnerSession ? onKillerSwitch : logout} onBootstrapOwner={bootstrapOwner} />}
            </Stack.Screen>
            <Stack.Screen name="ChatRoom">
              {(props) => <ChatRoomScreen key={props.route?.params?.chat?.id || 'chat'} {...props} {...shared} />}
            </Stack.Screen>
            <Stack.Screen name="Call">
              {(props) => <CallScreen {...props} ip={ip} ipApproved={ipApproved} />}
            </Stack.Screen>
            <Stack.Screen name="Profile">{(props) => <ProfileScreen {...props} {...shared} onLogout={logout} onEnterOwnerMode={bootstrapOwner} />}</Stack.Screen>
            <Stack.Screen name="Settings">
              {(props) => <SettingsScreen {...props} {...shared} />}
            </Stack.Screen>
            <Stack.Screen name="AnonymousChat" component={AnonymousChatScreen} />
          </>
        ) : (
          <>
            <Stack.Screen name="HomeFeed">{(props) => <HomeScreen {...props} {...shared} />}</Stack.Screen>
            <Stack.Screen name="Discover">{(props) => <DiscoverScreen {...props} {...shared} />}</Stack.Screen>
            <Stack.Screen name="CreatePost" component={CreatePostScreen} />
            <Stack.Screen name="ChatList">
              {(props) => <ChatListScreen {...props} {...shared} expiresAt={user?.expiresAt} onLogout={logout} onBootstrapOwner={bootstrapOwner} />}
            </Stack.Screen>
            <Stack.Screen name="ChatRoom">
              {(props) => <ChatRoomScreen key={props.route?.params?.chat?.id || 'chat'} {...props} {...shared} />}
            </Stack.Screen>
            <Stack.Screen name="Call">
              {(props) => <CallScreen {...props} ip={ip} ipApproved={ipApproved} />}
            </Stack.Screen>
            <Stack.Screen name="Profile">{(props) => <ProfileScreen {...props} {...shared} onLogout={logout} onEnterOwnerMode={bootstrapOwner} />}</Stack.Screen>
            <Stack.Screen name="Settings">
              {(props) => <SettingsScreen {...props} {...shared} />}
            </Stack.Screen>
            <Stack.Screen name="AnonymousChat" component={AnonymousChatScreen} />
          </>
        )) : (
          <Stack.Screen name="AccessRequest">
            {(props) => <AccessRequestScreen {...props} ip={ip} deviceApproved={deviceApproved} deviceProfile={deviceProfile} onDeviceApproved={onDeviceApproved} onCreateAccount={onCreateAccount} onBootstrapOwner={bootstrapOwner} />}
          </Stack.Screen>
        )}
      </Stack.Navigator>
    </NavigationContainer>
  );
}
