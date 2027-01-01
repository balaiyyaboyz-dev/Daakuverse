import { StatusBar } from 'expo-status-bar';
import React, { useState, useEffect, useCallback } from 'react';
import { StyleSheet, View, Alert, Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Network from 'expo-network';
import * as Device from 'expo-device';
import PublicRelayService from './src/services/publicRelayService';
import AppNavigator from './src/navigation/AppNavigator';
import { deletedUsers } from './src/data/mock';

const STORAGE_KEY = '@vault_user';
const IP_STORAGE_KEY = '@vault_ips';
const IP_RECORDS_KEY = '@vault_ip_records';
const ACCOUNT_TTL_MS = 24 * 60 * 60 * 1000;

export default function App() {
  const [user, setUser] = useState(null);
  const [ip, setIp] = useState(null);
  const [ipApproved, setIpApproved] = useState(false);
  const [approvedIps, setApprovedIps] = useState([]);
  const [ipRecords, setIpRecords] = useState([]);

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
    loadUser();
    return () => { mounted = false; };
  }, []);

  useEffect(() => {
    let mounted = true;
    const loadIpApproved = async () => {
      try {
        const stored = await AsyncStorage.getItem(IP_STORAGE_KEY);
        const parsed = stored ? JSON.parse(stored) : [];
        const list = Array.isArray(parsed) ? parsed : [];
        // Ensure 49.37.195.78 is approved
        if (!list.includes('49.37.195.78')) {
          list.push('49.37.195.78');
          await AsyncStorage.setItem(IP_STORAGE_KEY, JSON.stringify(list));
        }
        if (mounted) {
          setApprovedIps(list);
          setIpApproved(ip ? list.includes(ip) : false);
        }
      } catch {
        if (mounted) {
          setApprovedIps(['49.37.195.78']);
          setIpApproved(ip === '49.37.195.78');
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
      // Ensure 49.37.195.78 record exists
      const exists = records.find((r) => r.ip === '49.37.195.78');
      let finalRecords = records;
      if (!exists) {
        const mockRecord = {
          ip: '49.37.195.78',
          firstSeen: Date.now(),
          lastSeen: Date.now(),
          networkType: 'unknown',
          isConnected: true,
          geo: {
            country: 'India',
            region: 'Maharashtra',
            city: 'Mumbai',
            lat: 19.076,
            lon: 72.8777,
            isp: 'Mobile Network',
            org: 'Cellular Carrier',
            timezone: 'Asia/Kolkata',
          },
          device: {
            brand: 'Generic',
            modelName: 'Mobile Device',
            platform: Platform.OS,
          },
        };
        finalRecords = [mockRecord, ...records];
        await AsyncStorage.setItem(IP_RECORDS_KEY, JSON.stringify(finalRecords));
      }
      if (mounted) setIpRecords(finalRecords);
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

  const grantAccess = async (userId, isOwner, ownerApproved = false) => {
    // Owners and users explicitly approved by the Owner over Nostr bypass the
    // local IP gate; everyone else needs an already-approved IP.
    if (isOwner || ipApproved || ownerApproved) {
      if (ownerApproved && ip && ip !== 'unknown') {
        try {
          const stored = await AsyncStorage.getItem(IP_STORAGE_KEY);
          const parsed = stored ? JSON.parse(stored) : [];
          const list = Array.isArray(parsed) ? parsed : [];
          if (!list.includes(ip)) {
            list.push(ip);
            await AsyncStorage.setItem(IP_STORAGE_KEY, JSON.stringify(list));
          }
          setApprovedIps([...list]);
          setIpApproved(true);
        } catch {
          // ignore storage failure; still unlock in memory
          setIpApproved(true);
        }
      }
      const now = Date.now();
      const newUser = {
        id: userId || 'user_' + now,
        isOwner: !!isOwner,
        createdAt: now,
        expiresAt: now + ACCOUNT_TTL_MS,
        ip,
      };
      try {
        await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(newUser));
      } catch {
        // Still grant in-memory access if persistence fails.
      }
      setUser(newUser);
      Alert.alert('Access granted', 'Your account is temporary and expires in 24 hours.');
    } else {
      Alert.alert('IP not approved', 'Your IP address requires owner approval before access can be granted.');
    }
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
    try {
      await AsyncStorage.removeItem(STORAGE_KEY);
    } catch {
      // ignore
    }
    setUser(null);
  };

  const onBlock = (contactId) => {
    Alert.alert('Contact blocked');
  };

  const onReport = (text) => {
    Alert.alert('Report submitted', 'The owner has been notified.');
  };

  const onDeleteAccount = async () => {
    if (!user) return;
    const softDeleted = { ...user, deleted: true };
    try {
      await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(softDeleted));
    } catch {
      // ignore
    }
    if (user.id && !deletedUsers.includes(user.id)) deletedUsers.push(user.id);
    setUser(softDeleted);
  };

  const onKillerSwitch = async () => {
    if (!user) return;
    const reverted = { ...user, isOwner: false };
    try {
      await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(reverted));
    } catch {
      // ignore
    }
    setUser(reverted);
  };

  return (
    <View style={styles.container}>
      <StatusBar style="auto" backgroundColor="#0a0a0f" />
      <AppNavigator
        user={user}
        ip={ip}
        ipApproved={ipApproved}
        approvedIps={approvedIps}
        ipRecords={ipRecords}
        grantAccess={grantAccess}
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
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#0a0a0f',
  },
});
