import {
  addListener,
  type AdvancedProtectionChangeEvent,
  useAdvancedProtection,
} from '@ylove/expo-advanced-protection';
import * as ScreenCapture from 'expo-screen-capture';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';

const SCREEN_CAPTURE_KEY = 'advanced-protection-demo';
const MAX_LOG_ENTRIES = 50;

type LogEntry = AdvancedProtectionChangeEvent & { id: number };

/** What the screen-capture lock really is, as reported by expo-screen-capture. */
type LockState = 'off' | 'pending' | 'locked' | 'failed';

const COLORS = {
  background: '#0B0F14',
  card: '#151B23',
  border: '#263040',
  text: '#F2F5F8',
  muted: '#9AA7B5',
  on: '#10B981',
  onText: '#03140D',
  off: '#F59E0B',
  offText: '#1A1203',
  unavailable: '#64748B',
  preview: '#A78BFA',
  previewText: '#14092E',
};

function formatTime(timestamp: number | null): string {
  if (timestamp === null) return '—';
  return new Date(timestamp).toLocaleTimeString();
}

export default function App() {
  const protection = useAdvancedProtection();

  // [UI Preview Only] A demo override so the hardened UI can be previewed on devices without
  // Advanced Protection (Android 15 and older, iOS, emulators). It changes this screen only: the
  // library has no way to fake the real state.
  const [previewEnabled, setPreviewEnabled] = useState<boolean | null>(null);
  const isPreview = previewEnabled !== null;
  const shownEnabled = previewEnabled ?? protection.enabled;

  // Off by default: while it's locked, screen recordings and screenshots of this app go black.
  const [enforceCaptureLock, setEnforceCaptureLock] = useState(false);
  const wantCaptureLock = enforceCaptureLock && shownEnabled;

  // The row shows what expo-screen-capture reports, not what was asked for: a security control
  // that says "locked" when locking failed would be worse than none.
  const [lockState, setLockState] = useState<LockState>('off');
  useEffect(() => {
    if (!wantCaptureLock) {
      setLockState('off');
      return;
    }
    let active = true;
    setLockState('pending');
    ScreenCapture.preventScreenCaptureAsync(SCREEN_CAPTURE_KEY).then(
      () => active && setLockState('locked'),
      () => active && setLockState('failed')
    );
    return () => {
      active = false;
      ScreenCapture.allowScreenCaptureAsync(SCREEN_CAPTURE_KEY).catch(() => {});
    };
  }, [wantCaptureLock]);

  // Every onChange event exactly as delivered, including the one Android sends with the current
  // state when the first listener subscribes. The id counter is a ref so that Fast Refresh, which
  // re-runs effects but keeps state, can't reuse ids.
  const [log, setLog] = useState<LogEntry[]>([]);
  const nextId = useRef(0);
  useEffect(() => {
    const subscription = addListener((event) => {
      console.log(`[AdvancedProtection] onChange enabled=${event.enabled} at ${event.timestamp}`);
      const id = nextId.current++;
      setLog((entries) => [{ ...event, id }, ...entries].slice(0, MAX_LOG_ENTRIES));
    });
    return () => subscription.remove();
  }, []);

  // Demo only: CI's emulator test and the README's logcat steps read these lines. A real app
  // shouldn't log this value: it marks a user who believes they're a target (see THREAT_MODEL.md).
  useEffect(() => {
    const { refresh: _refresh, ...status } = protection;
    console.log(`[AdvancedProtection] status ${JSON.stringify(status)}`);
  }, [protection]);

  // "Unavailable" whenever Android didn't give a real answer (old Android, iOS, missing permission,
  // no native module): showing "off" there would claim something the app doesn't know.
  // A simulated state is labelled and coloured as such on the pill itself, so no screenshot or
  // video frame of it can pass for a real result.
  const pill = isPreview
    ? {
        label: `SIMULATED: ADVANCED PROTECTION ${shownEnabled ? 'ON' : 'OFF'}`,
        color: COLORS.preview,
        text: COLORS.previewText,
      }
    : protection.reason !== 'ok'
      ? { label: 'ADVANCED PROTECTION: UNAVAILABLE', color: COLORS.unavailable, text: COLORS.text }
      : protection.enabled
        ? { label: 'ADVANCED PROTECTION: ON', color: COLORS.on, text: COLORS.onText }
        : { label: 'ADVANCED PROTECTION: OFF / PAUSED', color: COLORS.off, text: COLORS.offText };

  // Between switching enforcement on and the effect above starting the lock, say "Locking…" rather
  // than the "off" text for one frame.
  const shownLockState: LockState = wantCaptureLock && lockState === 'off' ? 'pending' : lockState;

  const captureRow: Record<LockState, string> = {
    off: shownEnabled ? 'Would lock (enforcement is off below)' : 'Allowed',
    pending: 'Locking…',
    locked: 'LOCKED (expo-screen-capture)',
    failed: 'Lock FAILED: screen capture is still allowed',
  };

  return (
    <View style={styles.screen}>
      <StatusBar style="light" />
      <ScrollView contentContainerStyle={styles.content}>
        <Text style={styles.title}>Android Advanced Protection</Text>

        <View style={styles.card}>
          <View style={[styles.pill, { backgroundColor: pill.color }]}>
            <Text
              style={[styles.pillText, { color: pill.text }]}
              accessibilityRole="header"
              accessibilityLabel={isPreview ? `${pill.label}. Not a real result.` : pill.label}>
              {pill.label}
            </Text>
          </View>
          {isPreview && <Text style={styles.previewBadge}>[UI PREVIEW ONLY: SIMULATED STATE]</Text>}
          <Row
            label="API level"
            value={protection.apiLevel === null ? 'n/a' : String(protection.apiLevel)}
          />
          <Row label="Supported" value={protection.supported ? 'yes' : 'no'} />
          <Row label="Permission granted" value={protection.permissionGranted ? 'yes' : 'no'} />
          <Row label="Reason" value={protection.reason} />
          <Row
            label="Real state"
            value={protection.reason === 'ok' ? (protection.enabled ? 'on' : 'off') : 'unknown'}
          />
          <Row label="Last change" value={formatTime(protection.lastChangedAt)} />
          <Pressable
            style={({ pressed }) => [styles.button, pressed && styles.buttonPressed]}
            onPress={protection.refresh}
            accessibilityRole="button">
            <Text style={styles.buttonText}>Refresh status</Text>
          </Pressable>
        </View>

        <Text style={styles.sectionTitle}>Hardened app posture</Text>
        <View style={styles.card}>
          <Row
            label="Sensitive screen capture"
            value={captureRow[shownLockState]}
            highlight={shownLockState === 'locked'}
          />
          <Row
            label="Auth policy"
            value={shownEnabled ? 'Passkey / biometric required (SMS OTP disabled)' : 'Standard'}
            highlight={shownEnabled}
          />
          <Row
            label="Third-party WebViews"
            value={shownEnabled ? 'Disabled' : 'Enabled'}
            highlight={shownEnabled}
          />
          <Text style={styles.hint}>
            Auth and WebView rows show the policy an app would apply; this demo has no login or
            WebViews to change.
          </Text>
          <View style={styles.switchRow}>
            <Text style={styles.switchLabel}>
              Enforce the screen-capture lock{'\n'}
              <Text style={styles.hint}>Screen recordings go black while it is locked.</Text>
            </Text>
            <Switch value={enforceCaptureLock} onValueChange={setEnforceCaptureLock} />
          </View>
        </View>

        <Text style={styles.sectionTitle}>Live onChange events</Text>
        <View style={styles.card}>
          {log.length === 0 ? (
            <Text style={styles.hint}>
              {protection.reason === 'ok'
                ? 'Waiting for Android to report a change…'
                : `No events: Android can't be asked here (reason: ${protection.reason}).`}
            </Text>
          ) : (
            log.map((entry) => (
              <Text key={entry.id} style={styles.logLine}>
                {formatTime(entry.timestamp)} {entry.enabled ? 'ON' : 'OFF / PAUSED'}
              </Text>
            ))
          )}
        </View>

        <Text style={[styles.sectionTitle, { color: COLORS.preview }]}>
          Simulate AAPM toggle (preview)
        </Text>
        <View style={[styles.card, { borderColor: COLORS.preview }]}>
          <View style={styles.switchRow}>
            <Text style={styles.switchLabel}>
              [UI Preview Only]{'\n'}
              <Text style={styles.hint}>
                Changes this screen only, to preview the hardened UI. It does not change or fake
                what the library reports.
              </Text>
            </Text>
            <Switch
              value={isPreview}
              onValueChange={(on) => setPreviewEnabled(on ? !protection.enabled : null)}
            />
          </View>
          {isPreview && (
            <Pressable
              style={({ pressed }) => [styles.button, pressed && styles.buttonPressed]}
              onPress={() => setPreviewEnabled((value) => !value)}
              accessibilityRole="button">
              <Text style={styles.buttonText}>Flip simulated state</Text>
            </Pressable>
          )}
        </View>
      </ScrollView>
    </View>
  );
}

function Row({ label, value, highlight }: { label: string; value: string; highlight?: boolean }) {
  return (
    <View style={styles.row}>
      <Text style={styles.rowLabel}>{label}</Text>
      <Text style={[styles.rowValue, highlight ? { color: COLORS.on } : null]}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: COLORS.background },
  content: { padding: 20, paddingTop: 64, paddingBottom: 48, gap: 12 },
  title: { color: COLORS.text, fontSize: 26, fontWeight: '800' },
  sectionTitle: { color: COLORS.muted, fontSize: 14, fontWeight: '700', marginTop: 12 },
  card: {
    backgroundColor: COLORS.card,
    borderColor: COLORS.border,
    borderWidth: 1,
    borderRadius: 16,
    padding: 16,
    gap: 10,
  },
  pill: { borderRadius: 999, paddingVertical: 18, paddingHorizontal: 16, alignItems: 'center' },
  pillText: { fontSize: 18, fontWeight: '900', letterSpacing: 0.5, textAlign: 'center' },
  previewBadge: { color: COLORS.preview, fontWeight: '800', textAlign: 'center' },
  row: { flexDirection: 'row', justifyContent: 'space-between', gap: 12 },
  rowLabel: { color: COLORS.muted, fontSize: 15, flexShrink: 0 },
  rowValue: {
    color: COLORS.text,
    fontSize: 15,
    fontWeight: '600',
    flexShrink: 1,
    textAlign: 'right',
  },
  button: {
    marginTop: 6,
    backgroundColor: COLORS.border,
    borderRadius: 12,
    paddingVertical: 12,
    alignItems: 'center',
  },
  buttonPressed: { opacity: 0.7 },
  buttonText: { color: COLORS.text, fontSize: 16, fontWeight: '700' },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  switchLabel: { color: COLORS.text, fontSize: 15, fontWeight: '600', flexShrink: 1 },
  hint: { color: COLORS.muted, fontSize: 13, fontWeight: '400' },
  logLine: { color: COLORS.text, fontFamily: 'monospace', fontSize: 14 },
});
