import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import React, { useState, useEffect, useCallback } from 'react';
import { StyleSheet, View, Alert, Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Network from 'expo-network';
import * as Device from 'expo-device';
import PublicRelayService from './src/services/publicRelayService';
import AppNavigator from './src/navigation/AppNavigator';
import { deletedUsers } from './src/data/mock';
import { verifyOwnerCode } from './src/security/ownerCode';

const STORAGE_KEY = '@vault_user';
const IP_STORAGE_KEY = '@vault_ips';
const IP_RECORDS_KEY = '@vault_ip_records';
const DEVICE_APPROVED_KEY = '@vault_device_approved';
const DEVICE_PROFILE_KEY = '@vault_device_profile';
const ACCOUNT_HISTORY_KEY = '@vault_device_accounts';

export default function App() {
  const [user, setUser] = useState(null);
  const [ip, setIp] = useState(null);
  const [ipApproved, setIpApproved] = useState(false);
  const [approvedIps, setApprovedIps] = useState([]);
  const [ipRecords, setIpRecords] = useState([]);
  const [deviceApproved, setDeviceApproved] = useState(false);
  const [deviceProfile, setDeviceProfile] = useState(null);
  const [deviceAccounts, setDeviceAccounts] = useState([]);
  const [ownerReturnUser, setOwnerReturnUser] = useState(null);

  const getIpRecords = useCallback(async () => {
    try {
      const stored = await AsyncStorage.getItem(IP_RECORDS_KEY);
      return stored ? JSON.parse(stored) : [];
    } catch {
      return [];
    }
  }, []);

  const saveIpRecord = useCallback(async (record) => {
    try {
      const existing = await getIpRecords();
      const prior = existing.find((r) => r.ip === record.ip);
      const merged = {
        ...record,
        firstSeen: prior?.firstSeen ?? record.firstSeen,
        hitCount: (prior?.hitCount || 0) + 1,
      };
      const updated = [merged, ...existing.filter((r) => r.ip !== record.ip)];
      await AsyncStorage.setItem(IP_RECORDS_KEY, JSON.stringify(updated.slice(0, 50)));
      setIpRecords(updated.slice(0, 50));
    } catch {
      // silent
    }
  }, [getIpRecords]);

  const lookupIpGeo = useCallback(async (ipAddress) => {
    // Private/LAN addresses have no public geo data; skip the lookup.
    if (!ipAddress || /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|127\.)/.test(ipAddress)) return null;
    const fields = '?fields=status,country,regionName,city,lat,lon,isp,org,timezone';
    for (const scheme of ['https', 'http']) {
      try {
        const response = await fetch(scheme + '://ip-api.com/json/' + ipAddress + fields);
        const data = await response.json();
        if (data.status === 'success') {
          return {
            country: data.country,
            region: data.regionName,
            city: data.city,
            lat: data.lat,
            lon: data.lon,
            isp: data.isp,
            org: data.org,
            timezone: data.timezone,
          };
        }
      } catch {
        // try next scheme
      }
    }
    return null;
  }, []);

  const collectTelemetry = useCallback(async () => {
    try {
      const ipAddr = await Network.getIpAddressAsync();
      let netState = null;
      try {
        netState = await Network.getNetworkStateAsync();
      } catch {
        netState = null;
      }
      const geo = await lookupIpGeo(ipAddr);
      const now = Date.now();
      const deviceInfo = {
        brand: Device.brand,
        model: Device.modelId,
        modelName: Device.modelName,
        manufacturer: Device.manufacturer,
        osName: Device.osName,
        osVersion: Device.osVersion,
        deviceType: Device.deviceType,
        deviceId: Device.modelId || Device.modelName,
        platform: Platform.OS,
        isTablet: Device.deviceType === Device.DeviceType.TABLET,
      };

      const record = {
        ip: ipAddr,
        firstSeen: now,
        lastSeen: now,
        networkType: netState?.type ? String(netState.type) : 'unknown',
        isConnected: typeof netState?.isConnected === 'boolean' ? netState.isConnected : null,
        geo,
        device: deviceInfo,
      };

      setIp(ipAddr);
      if (ipAddr) {
        await saveIpRecord(record);
      }
      return record;
    } catch {
      setIp('unknown');
      return null;
    }
  }, [lookupIpGeo, saveIpRecord]);

  useEffect(() => {
    let mounted = true;
    const init = async () => {
      if (mounted) await collectTelemetry();
    };
    init();
    return () => { mounted = false; };
  }, [collectTelemetry]);

  useEffect(() => {
    let mounted = true;
    const loadUser = async () => {
      try {
        const stored = await AsyncStorage.getItem(STORAGE_KEY);
        if (!stored) return;
        const parsed = JSON.parse(stored);
        if (parsed && parsed.expiresAt && Date.now() > parsed.expiresAt) {
          await AsyncStorage.removeItem(STORAGE_KEY);
          if (mounted) setUser(null);
        } else {
          if (mounted) setUser(parsed);
        }
      } catch {
        try { await AsyncStorage.removeItem(STORAGE_KEY); } catch { /* ignore */ }
        if (mounted) setUser(null);
      }
    };
    const loadAccessState = async () => {
      try {
        const approved = await AsyncStorage.getItem(DEVICE_APPROVED_KEY);
        const profileRaw = await AsyncStorage.getItem(DEVICE_PROFILE_KEY);
        const accountsRaw = await AsyncStorage.getItem(ACCOUNT_HISTORY_KEY);
        if (mounted) {
          setDeviceApproved(approved === 'true');
          setDeviceProfile(profileRaw ? JSON.parse(profileRaw) : null);
          setDeviceAccounts(accountsRaw ? JSON.parse(accountsRaw) : []);
        }
      } catch {
        if (mounted) setDeviceApproved(false);
      }
    };
    loadUser();
    loadAccessState();
    return () => { mounted = false; };
  }, []);

  useEffect(() => {
    let mounted = true;
    const loadIpApproved = async () => {
      try {
        const stored = await AsyncStorage.getItem(IP_STORAGE_KEY);
        const parsed = stored ? JSON.parse(stored) : [];
        const list = Array.isArray(parsed) ? parsed : [];
        if (mounted) {
          setApprovedIps(list);
          setIpApproved(false);
        }
      } catch {
        if (mounted) {
          setApprovedIps([]);
          setIpApproved(false);
        }
      }
    };
    loadIpApproved();
    return () => { mounted = false; };
  }, [ip]);

  useEffect(() => {
    let mounted = true;
    const loadRecords = async () => {
      const records = await getIpRecords();
      if (mounted) setIpRecords(records);
    };
    loadRecords();
    return () => { mounted = false; };
  }, [getIpRecords]);

  useEffect(() => {
    let mounted = true;
    const initRelay = async () => {
      if (mounted) await PublicRelayService.init();
    };
    initRelay();
    return () => { mounted = false; };
  }, []);

  const approveDevice = async (fullName, about) => {
    const profile = {
      fullName: String(fullName || '').trim(),
      about: String(about || '').trim(),
      approvedAt: Date.now(),
      deviceId: PublicRelayService.getPeerId(),
      platform: Platform.OS,
      device: Device.modelName || Device.modelId || 'Unknown device',
    };
    await AsyncStorage.setItem(DEVICE_PROFILE_KEY, JSON.stringify(profile));
    await AsyncStorage.setItem(DEVICE_APPROVED_KEY, 'true');
    setDeviceProfile(profile);
    setDeviceApproved(true);
  };

  const saveAccountHistory = async (nextAccounts) => {
    await AsyncStorage.setItem(ACCOUNT_HISTORY_KEY, JSON.stringify(nextAccounts));
    setDeviceAccounts(nextAccounts);
  };

  const createAccount = async (fullName, about, requestedHandle, isOwner = false) => {
    if (!deviceApproved && !isOwner) {
      Alert.alert('Device approval required', 'This device must be approved before creating accounts.');
      return;
    }
    const handle = String(requestedHandle || fullName || 'user')
      .trim().replace(/^@/, '').replace(/[^a-zA-Z0-9_]/g, '').slice(0, 24).toLowerCase();
    if (!handle) {
      Alert.alert('Choose a username', 'Enter a username containing letters, numbers or underscores.');
      return;
    }
    const now = Date.now();
    const account = {
      id: handle + ':' + now,
      accountHandle: handle,
      handle: '@' + handle,
      name: String(fullName || '').trim(),
      about: String(about || '').trim(),
      isOwner: !!isOwner,
      createdAt: now,
      deletedAt: null,
    };
    const history = await AsyncStorage.getItem(ACCOUNT_HISTORY_KEY);
    const accounts = history ? JSON.parse(history) : [];
    const updated = [account, ...accounts];
    await saveAccountHistory(updated);
    const newUser = {
      id: handle,
      accountRecordId: account.id,
      handle: '@' + handle,
      name: account.name,
      about: account.about,
      isOwner: !!isOwner,
      deviceApproved: !!deviceApproved,
      createdAt: now,
      expiresAt: null,
      ip,
    };
    await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(newUser));
    setUser(newUser);
    Alert.alert('Account created', 'Your account is ready on this approved device.');
  };

  const bootstrapOwner = async (fullName, code) => {
    if (!verifyOwnerCode(code)) {
      Alert.alert('Invalid Owner Code', 'The Owner Code is incorrect or has expired. Owner Mode was not activated.');
      return false;
    }
    // Owner Mode is a temporary privilege session, not an account. Preserve
    // the normal account in storage and restore it when Owner Mode ends.
    setOwnerReturnUser(user || null);
    setUser({
      id: 'owner_session_' + Date.now(),
      name: 'Owner',
      handle: '@owner',
      isOwner: true,
      isTemporaryOwnerSession: true,
      createdAt: Date.now(),
      expiresAt: null,
    });
    return true;
  };

  const approveIp = async (ipAddress) => {
    if (!ipAddress) return;
    try {
      const stored = await AsyncStorage.getItem(IP_STORAGE_KEY);
      const parsed = stored ? JSON.parse(stored) : [];
      const list = Array.isArray(parsed) ? parsed : [];
      if (!list.includes(ipAddress)) {
        list.push(ipAddress);
        await AsyncStorage.setItem(IP_STORAGE_KEY, JSON.stringify(list));
      }
      setApprovedIps([...list]);
      // Only this device's own IP flips ipApproved; approving another
      // device's IP must not authorize the current one.
      if (ipAddress === ip) setIpApproved(true);
      Alert.alert('IP approved', ipAddress + ' is now authorized.');
    } catch {
      Alert.alert('Error', 'Failed to approve IP address.');
    }
  };

  const revokeIp = async (ipAddress) => {
    if (!ipAddress) return;
    try {
      const stored = await AsyncStorage.getItem(IP_STORAGE_KEY);
      const parsed = stored ? JSON.parse(stored) : [];
      const list = (Array.isArray(parsed) ? parsed : []).filter((item) => item !== ipAddress);
      await AsyncStorage.setItem(IP_STORAGE_KEY, JSON.stringify(list));
      setApprovedIps([...list]);
      if (ipAddress === ip) setIpApproved(false);
      Alert.alert('IP revoked', ipAddress + ' access has been revoked.');
    } catch {
      Alert.alert('Error', 'Failed to revoke IP address.');
    }
  };

  const logout = async () => {
    if (user?.isTemporaryOwnerSession) {
      setUser(ownerReturnUser || null);
      setOwnerReturnUser(null);
      return;
    }
    try { await AsyncStorage.removeItem(STORAGE_KEY); } catch { /* ignore */ }
    setUser(null);
  };

  const onBlock = (contactId) => {
    const blocked = PublicRelayService.blockPeer(contactId);
    Alert.alert(blocked ? 'Contact blocked' : 'Unable to block', blocked ? 'Messages from this peer will be ignored on this device.' : 'A valid peer ID is required.');
  };

  const onReport = (text) => {
    const report = PublicRelayService.submitSafetyReport(text);
    Alert.alert(report ? 'Report saved' : 'Unable to save report', report
      ? 'The report is saved on this device. It has not been sent to an Owner because no authenticated Owner reporting destination is configured.'
      : 'Enter details before submitting the report.');
  };

  const onDeleteAccount = async () => {
    if (!user) return;
    const deletedAt = Date.now();
    const history = await AsyncStorage.getItem(ACCOUNT_HISTORY_KEY);
    const accounts = history ? JSON.parse(history) : [];
    const updated = accounts.map((item) => (item.id === user.accountRecordId || (!user.accountRecordId && item.accountHandle === user.id && !item.deletedAt)) ? { ...item, deletedAt } : item);
    await saveAccountHistory(updated);
    try { await AsyncStorage.removeItem(STORAGE_KEY); } catch { /* ignore */ }
    if (user.id && !deletedUsers.includes(user.id)) deletedUsers.push(user.id);
    setUser(null);
  };

  const onKillerSwitch = async () => {
    // Restore the account that was active before Owner Mode. If Owner Mode
    // was entered before device approval, return to the approval screen.
    setUser(ownerReturnUser || null);
    setOwnerReturnUser(null);
  };

  return (
    <SafeAreaProvider>
    <View style={styles.container}>
      <StatusBar style="auto" backgroundColor="#0a0a0f" />
      <AppNavigator
        user={user}
        ip={ip}
        ipApproved={ipApproved}
        approvedIps={approvedIps}
        ipRecords={ipRecords}
        deviceApproved={deviceApproved}
        deviceProfile={deviceProfile}
        deviceAccounts={deviceAccounts}
        onDeviceApproved={approveDevice}
        onCreateAccount={createAccount}
        bootstrapOwner={bootstrapOwner}
        approveIp={approveIp}
        revokeIp={revokeIp}
        refreshTelemetry={collectTelemetry}
        logout={logout}
        onBlock={onBlock}
        onReport={onReport}
        onDeleteAccount={onDeleteAccount}
        onKillerSwitch={onKillerSwitch}
      />
    </View>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#0a0a0f',
  },
});
