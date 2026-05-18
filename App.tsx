import React, { useState, useEffect } from 'react';
import {
  View, Text, TextInput, TouchableOpacity, StyleSheet,
  Alert, ActivityIndicator, ScrollView, SafeAreaView, StatusBar
} from 'react-native';
import * as Location from 'expo-location';
import * as TaskManager from 'expo-task-manager';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';

const LOCATION_TASK = 'background-location-task';
const API_BASE = 'https://in-posta.griffins.mk/api/v1';

// Background location task
TaskManager.defineTask(LOCATION_TASK, async ({ data, error }: any) => {
  if (error) { console.error(error); return; }
  if (data) {
    const { locations } = data;
    const location = locations[0];
    if (location) {
      try {
        const token    = await SecureStore.getItemAsync('driver_token');
        const routeId  = await AsyncStorage.getItem('active_route_id');
        const slug     = await AsyncStorage.getItem('tenant_slug');
        if (!token || !slug) return;
        await fetch(`https://${slug}.griffins.mk/api/v1/driver/location`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Accept': 'application/json',
            'Authorization': `Bearer ${token}`,
          },
          body: JSON.stringify({
            lat:      location.coords.latitude,
            lng:      location.coords.longitude,
            speed:    location.coords.speed,
            route_id: routeId ? parseInt(routeId) : null,
          }),
        });
      } catch (e) { console.error('Location send error:', e); }
    }
  }
});

export default function App() {
  const [screen, setScreen]       = useState<'login' | 'home'>('login');
  const [loading, setLoading]     = useState(false);
  const [driver, setDriver]       = useState<any>(null);
  const [tracking, setTracking]   = useState(false);
  const [route, setRoute]         = useState<any>(null);

  const [email, setEmail]         = useState('');
  const [password, setPassword]   = useState('');
  const [slug, setSlug]           = useState('in-posta');

  useEffect(() => {
    checkStoredAuth();
  }, []);

  async function checkStoredAuth() {
    try {
      const token = await SecureStore.getItemAsync('driver_token');
      const driverData = await AsyncStorage.getItem('driver_data');
      const savedSlug = await AsyncStorage.getItem('tenant_slug');
      if (token && driverData && savedSlug) {
        setDriver(JSON.parse(driverData));
        setSlug(savedSlug);
        setScreen('home');
        checkTrackingStatus();
      }
    } catch (e) { console.error(e); }
  }

  async function checkTrackingStatus() {
    const isTracking = await Location.hasStartedLocationUpdatesAsync(LOCATION_TASK).catch(() => false);
    setTracking(isTracking);
  }

  async function handleLogin() {
    if (!email || !password || !slug) {
      Alert.alert('Грешка', 'Пополни ги сите полиња');
      return;
    }
    setLoading(true);
    try {
      const res = await fetch(`https://${slug}.griffins.mk/api/v1/driver/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
        body: JSON.stringify({ email, password }),
      });
      const data = await res.json();
      if (res.ok && data.token) {
        await SecureStore.setItemAsync('driver_token', data.token);
        await AsyncStorage.setItem('driver_data', JSON.stringify(data.data));
        await AsyncStorage.setItem('tenant_slug', slug);
        setDriver(data.data);
        setScreen('home');
        startTracking();
      } else {
        Alert.alert('Грешка', data.message || 'Невалидни податоци');
      }
    } catch (e) {
      Alert.alert('Грешка', 'Нема конекција со серверот');
    } finally {
      setLoading(false);
    }
  }

  async function startTracking() {
    try {
      const { status: fg } = await Location.requestForegroundPermissionsAsync();
      if (fg !== 'granted') {
        Alert.alert('Потребна е дозвола за локација');
        return;
      }
      const { status: bg } = await Location.requestBackgroundPermissionsAsync();
      if (bg !== 'granted') {
        Alert.alert('Потребна е дозвола за локација во background');
        return;
      }
      const isRunning = await Location.hasStartedLocationUpdatesAsync(LOCATION_TASK).catch(() => false);
      if (!isRunning) {
        await Location.startLocationUpdatesAsync(LOCATION_TASK, {
          accuracy: Location.Accuracy.High,
          timeInterval: 30000,
          distanceInterval: 50,
          showsBackgroundLocationIndicator: true,
          foregroundService: {
            notificationTitle: 'Griffins Driver',
            notificationBody: 'GPS tracking е активен',
            notificationColor: '#4f46e5',
          },
        });
      }
      setTracking(true);
    } catch (e) {
      console.error('Start tracking error:', e);
    }
  }

  async function stopTracking() {
    try {
      const isRunning = await Location.hasStartedLocationUpdatesAsync(LOCATION_TASK).catch(() => false);
      if (isRunning) {
        await Location.stopLocationUpdatesAsync(LOCATION_TASK);
      }
      setTracking(false);
    } catch (e) { console.error(e); }
  }

  async function handleLogout() {
    Alert.alert('Одјава', 'Дали сакаш да се одјавиш?', [
      { text: 'Откажи', style: 'cancel' },
      {
        text: 'Одјави се', style: 'destructive',
        onPress: async () => {
          await stopTracking();
          await SecureStore.deleteItemAsync('driver_token');
          await AsyncStorage.removeItem('driver_data');
          await AsyncStorage.removeItem('tenant_slug');
          await AsyncStorage.removeItem('active_route_id');
          setDriver(null);
          setScreen('login');
        }
      }
    ]);
  }

  async function fetchActiveRoute() {
    try {
      const token = await SecureStore.getItemAsync('driver_token');
      const savedSlug = await AsyncStorage.getItem('tenant_slug');
      const res = await fetch(`https://${savedSlug}.griffins.mk/api/v1/driver/routes`, {
        headers: { 'Authorization': `Bearer ${token}`, 'Accept': 'application/json' },
      });
      const data = await res.json();
      const active = (data.data || []).find((r: any) => r.status === 'in_progress' || r.status === 'scheduled');
      setRoute(active || null);
      if (active) await AsyncStorage.setItem('active_route_id', String(active.id));
    } catch (e) { console.error(e); }
  }

  useEffect(() => {
    if (screen === 'home') fetchActiveRoute();
  }, [screen]);

  if (screen === 'login') {
    return (
      <SafeAreaView style={styles.container}>
        <StatusBar barStyle="light-content" backgroundColor="#1a1a2e" />
        <View style={styles.loginContainer}>
          <View style={styles.logoBox}>
            <Text style={styles.logoText}>🚛</Text>
            <Text style={styles.appName}>Griffins Driver</Text>
            <Text style={styles.appSubtitle}>Возачка апликација</Text>
          </View>

          <View style={styles.form}>
            <Text style={styles.label}>Tenant (slug)</Text>
            <TextInput
              style={styles.input}
              value={slug}
              onChangeText={setSlug}
              placeholder="in-posta"
              placeholderTextColor="#666"
              autoCapitalize="none"
            />
            <Text style={styles.label}>Email</Text>
            <TextInput
              style={styles.input}
              value={email}
              onChangeText={setEmail}
              placeholder="email@company.mk"
              placeholderTextColor="#666"
              keyboardType="email-address"
              autoCapitalize="none"
            />
            <Text style={styles.label}>Лозинка</Text>
            <TextInput
              style={styles.input}
              value={password}
              onChangeText={setPassword}
              placeholder="••••••••"
              placeholderTextColor="#666"
              secureTextEntry
            />
            <TouchableOpacity style={styles.loginBtn} onPress={handleLogin} disabled={loading}>
              {loading
                ? <ActivityIndicator color="#fff" />
                : <Text style={styles.loginBtnText}>Најави се</Text>
              }
            </TouchableOpacity>
          </View>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.container}>
      <StatusBar barStyle="light-content" backgroundColor="#1a1a2e" />
      <ScrollView contentContainerStyle={styles.homeContainer}>
        {/* Header */}
        <View style={styles.header}>
          <View>
            <Text style={styles.welcome}>Добредојде,</Text>
            <Text style={styles.driverName}>{driver?.name}</Text>
          </View>
          <TouchableOpacity onPress={handleLogout} style={styles.logoutBtn}>
            <Text style={styles.logoutText}>Одјава</Text>
          </TouchableOpacity>
        </View>

        {/* GPS Status */}
        <View style={[styles.card, tracking ? styles.cardActive : styles.cardInactive]}>
          <Text style={styles.cardIcon}>{tracking ? '📍' : '⭕'}</Text>
          <Text style={styles.cardTitle}>{tracking ? 'GPS Tracking активен' : 'GPS Tracking неактивен'}</Text>
          <Text style={styles.cardSubtitle}>
            {tracking ? 'Локацијата се испраќа автоматски' : 'Притисни за да активираш'}
          </Text>
          <TouchableOpacity
            style={[styles.trackBtn, tracking ? styles.trackBtnStop : styles.trackBtnStart]}
            onPress={tracking ? stopTracking : startTracking}>
            <Text style={styles.trackBtnText}>{tracking ? 'Запри Tracking' : 'Активирај Tracking'}</Text>
          </TouchableOpacity>
        </View>

        {/* Vehicle Info */}
        <View style={styles.card}>
          <Text style={styles.sectionTitle}>Возило</Text>
          <View style={styles.infoRow}>
            <Text style={styles.infoLabel}>Тип:</Text>
            <Text style={styles.infoValue}>{driver?.vehicle_type || '—'}</Text>
          </View>
          <View style={styles.infoRow}>
            <Text style={styles.infoLabel}>Регистарски:</Text>
            <Text style={styles.infoValue}>{driver?.vehicle_plate || '—'}</Text>
          </View>
        </View>

        {/* Active Route */}
        <View style={styles.card}>
          <Text style={styles.sectionTitle}>Активна рута</Text>
          {route ? (
            <>
              <Text style={styles.routeName}>{route.name}</Text>
              {route.stops?.map((stop: any, i: number) => (
                <View key={i} style={styles.stopRow}>
                  <Text style={styles.stopNum}>{i + 1}</Text>
                  <Text style={styles.stopName}>{stop.name}</Text>
                </View>
              ))}
              <View style={styles.kmRow}>
                <Text style={styles.kmLabel}>Почетна км: <Text style={styles.kmValue}>{route.km_start || '—'}</Text></Text>
                <Text style={styles.kmLabel}>Завршна км: <Text style={styles.kmValue}>{route.km_end || '—'}</Text></Text>
              </View>
            </>
          ) : (
            <Text style={styles.noRoute}>Нема активна рута</Text>
          )}
          <TouchableOpacity style={styles.refreshBtn} onPress={fetchActiveRoute}>
            <Text style={styles.refreshText}>🔄 Освежи</Text>
          </TouchableOpacity>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container:        { flex: 1, backgroundColor: '#1a1a2e' },
  loginContainer:   { flex: 1, justifyContent: 'center', padding: 24 },
  logoBox:          { alignItems: 'center', marginBottom: 40 },
  logoText:         { fontSize: 64, marginBottom: 8 },
  appName:          { fontSize: 28, fontWeight: 'bold', color: '#fff', letterSpacing: 1 },
  appSubtitle:      { fontSize: 14, color: '#888', marginTop: 4 },
  form:             { backgroundColor: '#16213e', borderRadius: 16, padding: 24 },
  label:            { color: '#aaa', fontSize: 13, marginBottom: 6, marginTop: 12 },
  input:            { backgroundColor: '#0f3460', color: '#fff', borderRadius: 10, padding: 14, fontSize: 15 },
  loginBtn:         { backgroundColor: '#4f46e5', borderRadius: 10, padding: 16, alignItems: 'center', marginTop: 24 },
  loginBtnText:     { color: '#fff', fontSize: 16, fontWeight: 'bold' },
  homeContainer:    { padding: 16, paddingBottom: 40 },
  header:           { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20 },
  welcome:          { color: '#888', fontSize: 14 },
  driverName:       { color: '#fff', fontSize: 22, fontWeight: 'bold' },
  logoutBtn:        { backgroundColor: '#dc2626', borderRadius: 8, paddingHorizontal: 14, paddingVertical: 8 },
  logoutText:       { color: '#fff', fontSize: 13, fontWeight: '600' },
  card:             { backgroundColor: '#16213e', borderRadius: 16, padding: 20, marginBottom: 16 },
  cardActive:       { borderWidth: 1, borderColor: '#16a34a' },
  cardInactive:     { borderWidth: 1, borderColor: '#374151' },
  cardIcon:         { fontSize: 36, textAlign: 'center', marginBottom: 8 },
  cardTitle:        { color: '#fff', fontSize: 18, fontWeight: 'bold', textAlign: 'center' },
  cardSubtitle:     { color: '#888', fontSize: 13, textAlign: 'center', marginTop: 4, marginBottom: 16 },
  trackBtn:         { borderRadius: 10, padding: 14, alignItems: 'center' },
  trackBtnStart:    { backgroundColor: '#16a34a' },
  trackBtnStop:     { backgroundColor: '#dc2626' },
  trackBtnText:     { color: '#fff', fontSize: 15, fontWeight: 'bold' },
  sectionTitle:     { color: '#fff', fontSize: 16, fontWeight: 'bold', marginBottom: 12 },
  infoRow:          { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 6, borderBottomWidth: 1, borderBottomColor: '#1e3a5f' },
  infoLabel:        { color: '#888', fontSize: 14 },
  infoValue:        { color: '#fff', fontSize: 14, fontWeight: '600' },
  routeName:        { color: '#4f46e5', fontSize: 15, fontWeight: 'bold', marginBottom: 10 },
  stopRow:          { flexDirection: 'row', alignItems: 'center', paddingVertical: 6, borderBottomWidth: 1, borderBottomColor: '#1e3a5f' },
  stopNum:          { color: '#4f46e5', fontWeight: 'bold', marginRight: 10, width: 20, textAlign: 'center' },
  stopName:         { color: '#fff', fontSize: 14 },
  kmRow:            { marginTop: 10, gap: 4 },
  kmLabel:          { color: '#888', fontSize: 13 },
  kmValue:          { color: '#fff', fontWeight: 'bold' },
  noRoute:          { color: '#888', fontSize: 14, textAlign: 'center', paddingVertical: 10 },
  refreshBtn:       { marginTop: 12, alignItems: 'center' },
  refreshText:      { color: '#4f46e5', fontSize: 14 },
});
