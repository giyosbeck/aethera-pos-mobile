import { CameraView, useCameraPermissions } from 'expo-camera';
import { useRef } from 'react';
import { StyleSheet } from 'react-native';

import { Button } from '@/components/atoms/button';
import { Box, Stack } from '@/components/primitives/box';
import { Text } from '@/components/primitives/text';

export type QrScannerProps = {
  onScan: (data: string) => void;
  deniedText: string;
  allowText: string;
};

/** Tier 2: a square camera view that reports the first QR it reads (then waits 2 s before reading again). */
export function QrScanner({ onScan, deniedText, allowText }: QrScannerProps) {
  const [permission, requestPermission] = useCameraPermissions();
  const lastScan = useRef(0);

  if (!permission) return null;
  if (!permission.granted) {
    return (
      <Stack gap="md" p="lg" radius="lg" bg="surface">
        <Text variant="body" tone="muted">
          {deniedText}
        </Text>
        {permission.canAskAgain ? <Button title={allowText} icon="qr" onPress={() => requestPermission()} /> : null}
      </Stack>
    );
  }
  return (
    <Box radius="lg" className="overflow-hidden" style={styles.square}>
      <CameraView
        style={StyleSheet.absoluteFill}
        facing="back"
        barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
        onBarcodeScanned={({ data }) => {
          const now = Date.now();
          if (now - lastScan.current < 2000) return;
          lastScan.current = now;
          onScan(data);
        }}
      />
    </Box>
  );
}

const styles = StyleSheet.create({ square: { aspectRatio: 1, width: '100%' } });
