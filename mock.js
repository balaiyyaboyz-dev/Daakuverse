export const OWNER_ID = 'owner_001';
export const OWNER_NAME = 'System Owner';

export const pendingRequests = [
  { id: 'req_1', name: 'Kael Vex', handle: '@kael_vex', joinedAt: '2026-12-24T21:00:00Z', status: 'pending' },
  { id: 'req_2', name: 'Nyx Sol', handle: '@nyx_sol', joinedAt: '2026-12-24T22:15:00Z', status: 'pending' },
];

export const approvedUsers = [
  { id: 'user_1', name: 'Kael Vex', handle: '@kael_vex', status: 'online', lastSeen: '2m ago', avatarColor: '#00f2ff', deleted: false },
  { id: 'user_2', name: 'Nyx Sol', handle: '@nyx_sol', status: 'away', lastSeen: '1h ago', avatarColor: '#bc13fe', deleted: false },
];

export const deletedUsers = [];

export const blockedContacts = {
  user_1: [],
  user_2: [],
};

export const reports = [];

export const chats = [
  {
    id: 'chat_1',
    participantId: 'user_1',
    participantName: 'Kael Vex',
    participantHandle: '@kael_vex',
    lastMessage: 'The package has been delivered to the dead drop.',
    lastMessageTime: '2m ago',
    unread: 1,
    status: 'online',
    messages: [
      { id: 'm1', text: 'Did you receive the coordinates?', isOwn: false, time: '10:42', status: 'encrypted' },
      { id: 'm2', text: 'Yes, I have them. Proceed to sector 7.', isOwn: true, time: '10:44', status: 'encrypted' },
      { id: 'm3', text: 'The package has been delivered to the dead drop.', isOwn: false, time: '10:46', status: 'encrypted' },
    ],
  },
  {
    id: 'chat_2',
    participantId: 'user_2',
    participantName: 'Nyx Sol',
    participantHandle: '@nyx_sol',
    lastMessage: 'They are watching. Switch channels.',
    lastMessageTime: '1h ago',
    unread: 0,
    status: 'away',
    messages: [
      { id: 'm4', text: 'Meet me at the usual place.', isOwn: true, time: '09:15', status: 'encrypted' },
      { id: 'm5', text: 'They are watching. Switch channels.', isOwn: false, time: '09:18', status: 'pending' },
    ],
  },
];

export const ownerChatLogs = {
  chat_1: [
    { id: 'm1', text: 'Did you receive the coordinates?', isOwn: false, time: '10:42', status: 'encrypted' },
    { id: 'm2', text: 'Yes, I have them. Proceed to sector 7.', isOwn: true, time: '10:44', status: 'encrypted' },
    { id: 'm3', text: 'The package has been delivered to the dead drop.', isOwn: false, time: '10:46', status: 'encrypted' },
  ],
  chat_2: [
    { id: 'm4', text: 'Meet me at the usual place.', isOwn: true, time: '09:15', status: 'encrypted' },
    { id: 'm5', text: 'They are watching. Switch channels.', isOwn: false, time: '09:18', status: 'pending' },
  ],
};

export const getOwnerLogs = (chatId) => ownerChatLogs[chatId] || [];

export default { pendingRequests, approvedUsers, deletedUsers, blockedContacts, reports, chats, getOwnerLogs, OWNER_ID, OWNER_NAME };
