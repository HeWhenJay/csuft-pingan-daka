import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.safecheckin.mobile',
  appName: '平安打卡',
  webDir: 'dist',
  ios: {
    contentInset: 'never',
  },
  plugins: {
    CapacitorHttp: {
      enabled: true,
    },
  },
};

export default config;
