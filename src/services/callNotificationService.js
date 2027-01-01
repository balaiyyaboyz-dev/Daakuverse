import * as Notifications from 'expo-notifications';

let channelReady = false;
const notifiedCalls = new Set();

export async function notifyIncomingCall(call) {
  if (!call?.id || notifiedCalls.has(call.id)) return null;
  notifiedCalls.add(call.id);

  try {
    if (!channelReady) {
      await Notifications.setNotificationChannelAsync('incoming-calls', {
        name: 'Incoming calls',
        importance: Notifications.AndroidImportance.MAX,
        sound: 'default',
        vibrationPattern: [0, 250, 150, 250],
        lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
      });
      channelReady = true;
    }

    let permission = await Notifications.getPermissionsAsync();
    if (!permission.granted) {
      permission = await Notifications.requestPermissionsAsync();
    }
    if (!permission.granted) return null;

    return await Notifications.scheduleNotificationAsync({
      content: {
        title: call.mode === 'video' ? 'Incoming video call' : 'Incoming voice call',
        body: 'Peer #' + (call.peerId || 'unknown') + ' is calling you',
        sound: 'default',
        priority: Notifications.AndroidNotificationPriority.MAX,
        data: {
          type: 'incoming_call',
          callId: call.id,
          peerId: call.peerId || '',
          mode: call.mode || 'voice',
        },
      },
      trigger: null,
    });
  } catch {
    notifiedCalls.delete(call.id);
    return null;
  }
}
